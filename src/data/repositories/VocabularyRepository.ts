import type { SqlDatabase, SqlExecutor, SqlRow } from '../database/types';
import {
  BulkSaveOptions,
  DuplicateWordError,
  MeaningBatchError,
  NewMeaningsInput,
  NewVocabularyInput,
  PartOfSpeech,
  SaveOptions,
  SavedMeanings,
  SimilarEntryError,
  Vocabulary,
  VocabularyChanges,
  VocabularyNotFoundError,
  VocabularyValidationError,
  VerificationStatus,
} from '../../domain/vocabulary/types';
import { isPartOfSpeech, parsePartOfSpeech } from '../../domain/vocabulary/partOfSpeech';
import { Clash, findClash, isRepeatOf } from '../../domain/vocabulary/duplicates';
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
  /**
   * How each of several meanings of `word` compares with the saved entries
   * and with the meanings listed before it ('repeated'). Writes nothing.
   */
  checkMeanings(
    word: string,
    meanings: Array<{ meaning: string; partOfSpeech: PartOfSpeech | null }>,
  ): Promise<MeaningCheck[]>;
  /**
   * Saves several meanings of one word atomically: if any of them fails
   * (MeaningBatchError), none is saved.
   */
  addMeanings(input: NewMeaningsInput): Promise<SavedMeanings>;
  /**
   * Saves meanings of several words in one transaction, with the rules of
   * addMeanings for each word. Any failure (MeaningBatchError, with the
   * word's index as `group`) saves nothing.
   */
  addEntries(groups: NewMeaningsInput[], options?: BulkSaveOptions): Promise<SavedMeanings>;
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

export type { Clash } from '../../domain/vocabulary/duplicates';
export { findClash } from '../../domain/vocabulary/duplicates';

export type MeaningCheck = Clash | { kind: 'repeated'; of: number } | null;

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

  private async sameMeaning(
    tx: SqlExecutor,
    entry: Pick<Vocabulary, 'id' | 'word' | 'meaning'>,
  ): Promise<Vocabulary[]> {
    const { rows } = await tx.execute(
      `SELECT ${COLUMNS} FROM words
        WHERE normalized_word = ? AND normalized_meaning = ? AND id <> ?
        ORDER BY created_at, id`,
      [normalizeWord(entry.word), normalizeMeaning(entry.meaning), entry.id],
    );
    return rows.map(mapRow);
  }

  /** Throws if saving `entry` would duplicate another saved entry. */
  private async assertNoClash(
    tx: SqlExecutor,
    entry: Pick<Vocabulary, 'id' | 'word' | 'meaning' | 'partOfSpeech'>,
    options: SaveOptions,
  ): Promise<void> {
    const clash = findClash(entry.partOfSpeech, await this.sameMeaning(tx, entry));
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

  private async insert(tx: SqlExecutor, entry: Vocabulary): Promise<void> {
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
  }

  private newEntry(
    word: string,
    meaning: string,
    partOfSpeech: PartOfSpeech | null,
    phonetic: string | null | undefined,
    verificationStatus: VerificationStatus,
    timestamp: string,
  ): Vocabulary {
    return {
      id: uuidv4(),
      word,
      normalizedWord: normalizeWord(word),
      meaning,
      partOfSpeech,
      phonetic: phonetic?.trim() || null,
      verificationStatus,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
  }

  async add(input: NewVocabularyInput, options: SaveOptions = {}): Promise<Vocabulary> {
    const entry = this.newEntry(
      requireValid('word', input.word),
      requireValid('meaning', input.meaning),
      requirePartOfSpeech(input.partOfSpeech),
      input.phonetic,
      input.verificationStatus,
      this.now().toISOString(),
    );
    // Check and insert atomically: nothing can slip in between.
    await this.db.transaction(async tx => {
      await this.assertNoClash(tx, entry, options);
      await this.insert(tx, entry);
    });
    return entry;
  }

  async checkMeanings(
    word: string,
    meanings: Array<{ meaning: string; partOfSpeech: PartOfSpeech | null }>,
  ): Promise<MeaningCheck[]> {
    const senses = await this.findSenses(word);
    return meanings.map((m, i) => {
      const earlier = meanings.slice(0, i).findIndex(other => isRepeatOf(m, other));
      if (earlier >= 0) {
        return { kind: 'repeated', of: earlier };
      }
      const key = normalizeMeaning(m.meaning);
      return findClash(
        m.partOfSpeech,
        senses.filter(s => normalizeMeaning(s.meaning) === key),
      );
    });
  }

  async addMeanings(input: NewMeaningsInput): Promise<SavedMeanings> {
    // A bad word or no meaning at all is about the whole form, not one meaning.
    requireValid('word', input.word);
    if (input.meanings.length === 0) {
      throw new VocabularyValidationError('meaning', 'Add a Vietnamese meaning.');
    }
    return this.addEntries([input]);
  }

  async addEntries(
    groups: NewMeaningsInput[],
    options: BulkSaveOptions = {},
  ): Promise<SavedMeanings> {
    const timestamp = this.now().toISOString();
    // Everything is validated before the transaction starts.
    const prepared = groups.map((input, group) => {
      const fail = (index: number, cause: MeaningBatchError['cause']) =>
        new MeaningBatchError(index, cause, group);
      let word: string;
      try {
        word = requireValid('word', input.word);
      } catch (error) {
        throw error instanceof VocabularyValidationError ? fail(0, error) : error;
      }
      if (input.meanings.length === 0) {
        throw fail(0, new VocabularyValidationError('meaning', 'Add a Vietnamese meaning.'));
      }
      const entries = input.meanings.map((m, index) => {
        try {
          return this.newEntry(
            word,
            requireValid('meaning', m.meaning),
            requirePartOfSpeech(m.partOfSpeech),
            input.phonetic,
            m.verificationStatus,
            timestamp,
          );
        } catch (error) {
          throw error instanceof VocabularyValidationError ? fail(index, error) : error;
        }
      });
      entries.forEach((entry, index) => {
        const earlier = entries.slice(0, index).findIndex(other => isRepeatOf(entry, other));
        if (earlier >= 0) {
          throw fail(index, new DuplicateWordError(word, entries[earlier].id));
        }
      });
      return { word, entries, meanings: input.meanings, fail };
    });

    const result: SavedMeanings = { added: [], classified: [], skipped: [] };
    // One transaction: a failure anywhere leaves the notebook as it was.
    await this.db.transaction(async tx => {
      for (const [group, { word, entries, meanings, fail }] of prepared.entries()) {
        for (const [index, entry] of entries.entries()) {
          const { resolution } = meanings[index];
          const clash = findClash(entry.partOfSpeech, await this.sameMeaning(tx, entry));
          if (clash?.kind === 'exact') {
            if (options.skipExisting) {
              result.skipped.push({ group, index, existing: clash.existing });
              continue;
            }
            throw fail(index, new DuplicateWordError(word, clash.existing.id));
          }
          if (clash && clash.kind === 'unclassified' && resolution === 'classify_existing') {
            const [existing] = clash.existing;
            const classified = { ...existing, partOfSpeech: entry.partOfSpeech, updatedAt: timestamp };
            await tx.execute(
              'UPDATE words SET part_of_speech = ?, updated_at = ?, synced = 0 WHERE id = ?',
              [classified.partOfSpeech, classified.updatedAt, existing.id],
            );
            result.classified.push(classified);
            continue;
          }
          if (clash && resolution !== 'separate') {
            throw fail(index, new SimilarEntryError(clash.kind, clash.existing));
          }
          await this.insert(tx, entry);
          result.added.push(entry);
        }
      }
    });
    return result;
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
