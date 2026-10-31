// V1.1 code, copied verbatim from commit 4c39bae except for import paths, so tests
// can run the shipped app's sync logic against today's server functions.
import type { SqlDatabase, SqlRow } from '../../../src/data/database/types';
import {
  DuplicateWordError,
  NewVocabularyInput,
  Vocabulary,
  VocabularyChanges,
  VocabularyNotFoundError,
  VocabularyValidationError,
  VerificationStatus,
} from './types';
import { normalizeWord, validateMeaning, validateWord } from './validation';
import { uuidv4 } from '../../../src/shared/utils/uuid';

export interface VocabularyRepository {
  list(): Promise<Vocabulary[]>;
  getById(id: string): Promise<Vocabulary | null>;
  findByWord(word: string): Promise<Vocabulary | null>;
  add(input: NewVocabularyInput): Promise<Vocabulary>;
  update(id: string, changes: VocabularyChanges): Promise<Vocabulary>;
  remove(id: string): Promise<void>;
}

const COLUMNS =
  'id, word, normalized_word, meaning, phonetic, verification_status, created_at, updated_at';

function mapRow(row: SqlRow): Vocabulary {
  return {
    id: String(row.id),
    word: String(row.word),
    normalizedWord: String(row.normalized_word),
    meaning: String(row.meaning),
    phonetic: row.phonetic == null ? null : String(row.phonetic),
    verificationStatus: String(row.verification_status) as VerificationStatus,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function requireValid(field: 'word' | 'meaning', input: string): string {
  const result = field === 'word' ? validateWord(input) : validateMeaning(input);
  if (!result.ok) {
    throw new VocabularyValidationError(field, result.error);
  }
  return result.value;
}

function isUniqueViolation(error: unknown): boolean {
  return /UNIQUE constraint failed/i.test(String((error as Error)?.message ?? error));
}

/**
 * Decides the status after an edit. Changing the word itself means the old
 * lookup no longer applies; changing only the meaning keeps "word found".
 */
export function statusAfterEdit(
  current: Vocabulary,
  wordChanged: boolean,
  meaningChanged: boolean,
): VerificationStatus {
  if (wordChanged) {
    return 'unverified';
  }
  if (meaningChanged && current.verificationStatus === 'dictionary_match') {
    return 'word_found';
  }
  return current.verificationStatus;
}

export class SqliteVocabularyRepository implements VocabularyRepository {
  constructor(
    private readonly db: SqlDatabase,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async list(): Promise<Vocabulary[]> {
    const { rows } = await this.db.execute(
      `SELECT ${COLUMNS} FROM words ORDER BY created_at DESC, word COLLATE NOCASE ASC`,
    );
    return rows.map(mapRow);
  }

  async getById(id: string): Promise<Vocabulary | null> {
    const { rows } = await this.db.execute(`SELECT ${COLUMNS} FROM words WHERE id = ?`, [id]);
    return rows.length ? mapRow(rows[0]) : null;
  }

  async findByWord(word: string): Promise<Vocabulary | null> {
    const { rows } = await this.db.execute(
      `SELECT ${COLUMNS} FROM words WHERE normalized_word = ?`,
      [normalizeWord(word)],
    );
    return rows.length ? mapRow(rows[0]) : null;
  }

  async add(input: NewVocabularyInput): Promise<Vocabulary> {
    const word = requireValid('word', input.word);
    const meaning = requireValid('meaning', input.meaning);
    const existing = await this.findByWord(word);
    if (existing) {
      throw new DuplicateWordError(word, existing.id);
    }
    const timestamp = this.now().toISOString();
    const entry: Vocabulary = {
      id: uuidv4(),
      word,
      normalizedWord: normalizeWord(word),
      meaning,
      phonetic: input.phonetic?.trim() || null,
      verificationStatus: input.verificationStatus,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    try {
      await this.db.execute(
        `INSERT INTO words (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          entry.id,
          entry.word,
          entry.normalizedWord,
          entry.meaning,
          entry.phonetic,
          entry.verificationStatus,
          entry.createdAt,
          entry.updatedAt,
        ],
      );
    } catch (error) {
      if (isUniqueViolation(error)) {
        const other = await this.findByWord(word);
        throw new DuplicateWordError(word, other?.id ?? '');
      }
      throw error;
    }
    return entry;
  }

  async update(id: string, changes: VocabularyChanges): Promise<Vocabulary> {
    const current = await this.getById(id);
    if (!current) {
      throw new VocabularyNotFoundError(id);
    }
    const word = changes.word !== undefined ? requireValid('word', changes.word) : current.word;
    const meaning =
      changes.meaning !== undefined ? requireValid('meaning', changes.meaning) : current.meaning;
    const normalizedWord = normalizeWord(word);
    const wordChanged = normalizedWord !== current.normalizedWord;
    const meaningChanged = meaning !== current.meaning;

    if (wordChanged) {
      const clash = await this.findByWord(word);
      if (clash && clash.id !== id) {
        throw new DuplicateWordError(word, clash.id);
      }
    }

    const updated: Vocabulary = {
      ...current,
      word,
      normalizedWord,
      meaning,
      // A pronunciation belongs to the old word once the word changes.
      phonetic: wordChanged ? null : current.phonetic,
      verificationStatus: statusAfterEdit(current, wordChanged, meaningChanged),
      updatedAt: this.now().toISOString(),
    };
    try {
      await this.db.execute(
        `UPDATE words SET word = ?, normalized_word = ?, meaning = ?, phonetic = ?,
           verification_status = ?, updated_at = ?, synced = 0 WHERE id = ?`,
        [
          updated.word,
          updated.normalizedWord,
          updated.meaning,
          updated.phonetic,
          updated.verificationStatus,
          updated.updatedAt,
          id,
        ],
      );
    } catch (error) {
      if (isUniqueViolation(error)) {
        const other = await this.findByWord(word);
        throw new DuplicateWordError(word, other?.id ?? '');
      }
      throw error;
    }
    return updated;
  }

  async remove(id: string): Promise<void> {
    await this.db.transaction(async tx => {
      const { rowsAffected } = await tx.execute('DELETE FROM words WHERE id = ?', [id]);
      if (rowsAffected > 0) {
        // Remembered until the cloud backup has deleted it too.
        await tx.execute('INSERT OR REPLACE INTO deleted_words (id, deleted_at) VALUES (?, ?)', [
          id,
          this.now().toISOString(),
        ]);
      }
    });
  }
}
