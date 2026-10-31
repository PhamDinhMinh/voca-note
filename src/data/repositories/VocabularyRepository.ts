import type { SqlDatabase, SqlExecutor, SqlRow } from '../database/types';
import {
  DuplicateWordError,
  NewVocabularyInput,
  PartOfSpeech,
  SaveOptions,
  SimilarEntryError,
  Vocabulary,
  VocabularyChanges,
  VocabularyNotFoundError,
  VocabularyValidationError,
  VerificationStatus,
} from '../../domain/vocabulary/types';
import { isPartOfSpeech, parsePartOfSpeech } from '../../domain/vocabulary/partOfSpeech';
import {
  normalizeMeaning,
  normalizeWord,
  validateMeaning,
  validateWord,
} from '../../domain/vocabulary/validation';
import { uuidv4 } from '../../shared/utils/uuid';

export interface VocabularyRepository {
  list(): Promise<Vocabulary[]>;
  getById(id: string): Promise<Vocabulary | null>;
  /** Every saved meaning of `word`, oldest first. */
  findSenses(word: string): Promise<Vocabulary[]>;
  /**
   * Throws DuplicateWordError for an exact duplicate, and SimilarEntryError
   * (unless options.allowSimilar) when only the word class tells them apart
   * and one side has none.
   */
  add(input: NewVocabularyInput, options?: SaveOptions): Promise<Vocabulary>;
  /** Same duplicate rules as add(), checked against every other entry. */
  update(id: string, changes: VocabularyChanges, options?: SaveOptions): Promise<Vocabulary>;
  remove(id: string): Promise<void>;
}

const COLUMNS =
  'id, word, normalized_word, meaning, part_of_speech, phonetic, verification_status, created_at, updated_at';

function mapRow(row: SqlRow): Vocabulary {
  return {
    id: String(row.id),
    word: String(row.word),
    normalizedWord: String(row.normalized_word),
    meaning: String(row.meaning),
    partOfSpeech: parsePartOfSpeech(row.part_of_speech),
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

function requirePartOfSpeech(input: PartOfSpeech | null | undefined): PartOfSpeech | null {
  if (input == null) {
    return null;
  }
  if (!isPartOfSpeech(input)) {
    throw new VocabularyValidationError('partOfSpeech', 'Pick a word class from the list.');
  }
  return input;
}

export type Clash =
  | { kind: 'exact'; existing: Vocabulary }
  | { kind: 'unclassified' | 'classified'; existing: Vocabulary[] };

/**
 * Compares a new or edited entry with the saved entries that have the same
 * word and meaning. Unclassified (null) is treated as a word class of its own
 * for exact duplicates; different known word classes never clash.
 */
export function findClash(
  partOfSpeech: PartOfSpeech | null,
  sameMeaning: Vocabulary[],
): Clash | null {
  const exact = sameMeaning.find(e => e.partOfSpeech === partOfSpeech);
  if (exact) {
    return { kind: 'exact', existing: exact };
  }
  if (partOfSpeech !== null) {
    const unclassified = sameMeaning.filter(e => e.partOfSpeech === null);
    return unclassified.length ? { kind: 'unclassified', existing: unclassified } : null;
  }
  return sameMeaning.length ? { kind: 'classified', existing: sameMeaning } : null;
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

  async findSenses(word: string): Promise<Vocabulary[]> {
    const { rows } = await this.db.execute(
      `SELECT ${COLUMNS} FROM words WHERE normalized_word = ? ORDER BY created_at, id`,
      [normalizeWord(word)],
    );
    return rows.map(mapRow);
  }

  /** Throws if saving `entry` would duplicate another saved entry. */
  private async assertNoClash(
    tx: SqlExecutor,
    entry: Pick<Vocabulary, 'id' | 'word' | 'meaning' | 'partOfSpeech'>,
    options: SaveOptions,
  ): Promise<void> {
    const { rows } = await tx.execute(
      `SELECT ${COLUMNS} FROM words
        WHERE normalized_word = ? AND normalized_meaning = ? AND id <> ?
        ORDER BY created_at, id`,
      [normalizeWord(entry.word), normalizeMeaning(entry.meaning), entry.id],
    );
    const clash = findClash(entry.partOfSpeech, rows.map(mapRow));
    if (!clash) {
      return;
    }
    if (clash.kind === 'exact') {
      throw new DuplicateWordError(entry.word, clash.existing.id);
    }
    if (!options.allowSimilar) {
      throw new SimilarEntryError(clash.kind, clash.existing);
    }
  }

  async add(input: NewVocabularyInput, options: SaveOptions = {}): Promise<Vocabulary> {
    const word = requireValid('word', input.word);
    const meaning = requireValid('meaning', input.meaning);
    const timestamp = this.now().toISOString();
    const entry: Vocabulary = {
      id: uuidv4(),
      word,
      normalizedWord: normalizeWord(word),
      meaning,
      partOfSpeech: requirePartOfSpeech(input.partOfSpeech),
      phonetic: input.phonetic?.trim() || null,
      verificationStatus: input.verificationStatus,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    // Check and insert atomically: nothing can slip in between.
    await this.db.transaction(async tx => {
      await this.assertNoClash(tx, entry, options);
      await tx.execute(
        `INSERT INTO words (${COLUMNS}, normalized_meaning) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          entry.id,
          entry.word,
          entry.normalizedWord,
          entry.meaning,
          entry.partOfSpeech,
          entry.phonetic,
          entry.verificationStatus,
          entry.createdAt,
          entry.updatedAt,
          normalizeMeaning(entry.meaning),
        ],
      );
    });
    return entry;
  }

  async update(
    id: string,
    changes: VocabularyChanges,
    options: SaveOptions = {},
  ): Promise<Vocabulary> {
    return this.db.transaction(async tx => {
      const { rows } = await tx.execute(`SELECT ${COLUMNS} FROM words WHERE id = ?`, [id]);
      if (!rows.length) {
        throw new VocabularyNotFoundError(id);
      }
      const current = mapRow(rows[0]);
      const word = changes.word !== undefined ? requireValid('word', changes.word) : current.word;
      const meaning =
        changes.meaning !== undefined ? requireValid('meaning', changes.meaning) : current.meaning;
      const partOfSpeech =
        changes.partOfSpeech !== undefined
          ? requirePartOfSpeech(changes.partOfSpeech)
          : current.partOfSpeech;
      const normalizedWord = normalizeWord(word);
      const wordChanged = normalizedWord !== current.normalizedWord;
      const meaningChanged = meaning !== current.meaning;
      const keyChanged =
        wordChanged ||
        normalizeMeaning(meaning) !== normalizeMeaning(current.meaning) ||
        partOfSpeech !== current.partOfSpeech;

      const updated: Vocabulary = {
        ...current,
        word,
        normalizedWord,
        meaning,
        partOfSpeech,
        // A pronunciation belongs to the old word once the word changes.
        phonetic: wordChanged ? null : current.phonetic,
        verificationStatus: statusAfterEdit(current, wordChanged, meaningChanged),
        updatedAt: this.now().toISOString(),
      };
      if (keyChanged) {
        await this.assertNoClash(tx, updated, options);
      }
      await tx.execute(
        `UPDATE words SET word = ?, normalized_word = ?, meaning = ?, normalized_meaning = ?,
           part_of_speech = ?, phonetic = ?, verification_status = ?, updated_at = ?, synced = 0
         WHERE id = ?`,
        [
          updated.word,
          updated.normalizedWord,
          updated.meaning,
          normalizeMeaning(updated.meaning),
          updated.partOfSpeech,
          updated.phonetic,
          updated.verificationStatus,
          updated.updatedAt,
          id,
        ],
      );
      return updated;
    });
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
