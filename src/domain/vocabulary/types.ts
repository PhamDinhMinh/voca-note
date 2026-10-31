import type { PartOfSpeech } from './partOfSpeech';

export type { PartOfSpeech } from './partOfSpeech';

/**
 * How much the dictionary backs up a saved entry. The dictionary never
 * guarantees that a Vietnamese meaning is accurate; this only records where
 * the meaning came from.
 *
 * - dictionary_match: the word was found and the user picked one of its
 *   suggested Vietnamese translations unchanged.
 * - word_found: the word was found, but the meaning was typed or edited by
 *   the user.
 * - unverified: saved without a successful dictionary lookup (offline, not
 *   found, or edited afterwards).
 */
export type VerificationStatus = 'dictionary_match' | 'word_found' | 'unverified';

export interface Vocabulary {
  id: string;
  word: string;
  normalizedWord: string;
  meaning: string;
  /** null when unclassified. */
  partOfSpeech: PartOfSpeech | null;
  phonetic: string | null;
  verificationStatus: VerificationStatus;
  createdAt: string;
  updatedAt: string;
}

export interface NewVocabularyInput {
  word: string;
  meaning: string;
  partOfSpeech?: PartOfSpeech | null;
  phonetic?: string | null;
  verificationStatus: VerificationStatus;
}

export interface VocabularyChanges {
  word?: string;
  meaning?: string;
  /** null clears the word class; undefined keeps it. */
  partOfSpeech?: PartOfSpeech | null;
}

/** One of several meanings saved together for the same word. */
export interface NewMeaning {
  meaning: string;
  partOfSpeech?: PartOfSpeech | null;
  verificationStatus: VerificationStatus;
  /**
   * What to do when only a missing word class tells this meaning apart from
   * a saved one (see SimilarEntryError): give the saved, unclassified entry
   * this word class, or save a separate entry. Unset raises the error.
   */
  resolution?: 'classify_existing' | 'separate';
}

export interface NewMeaningsInput {
  word: string;
  phonetic?: string | null;
  meanings: NewMeaning[];
}

export interface SavedMeanings {
  /** New entries, in input order. */
  added: Vocabulary[];
  /** Saved entries that were given a word class instead of being added again. */
  classified: Vocabulary[];
  /**
   * Meanings left out because the word already has them (same meaning and
   * word class); only with BulkSaveOptions.skipExisting.
   */
  skipped: Array<{ group: number; index: number; existing: Vocabulary }>;
}

export interface BulkSaveOptions {
  /** Leave out exact duplicates of saved entries instead of failing the whole save. */
  skipExisting?: boolean;
}

export interface SaveOptions {
  /** Save even though a SimilarEntryError would be raised (the user confirmed). */
  allowSimilar?: boolean;
}

/**
 * The same word with the same meaning and the same word class (unclassified
 * counts as a class of its own) is already saved. Never saved twice.
 */
export class DuplicateWordError extends Error {
  constructor(public readonly word: string, public readonly existingId: string) {
    super(`"${word}" with this meaning is already in your library`);
    this.name = 'DuplicateWordError';
  }
}

/**
 * The same word and meaning are saved, but exactly one side has no word class:
 *
 * - unclassified: the saved entry has none; classifying it is probably what
 *   the user wants instead of a second entry.
 * - classified: the new entry has none, while the saved one(s) do.
 *
 * Raised unless SaveOptions.allowSimilar is set, so nothing near-duplicate is
 * created without the user's say.
 */
export class SimilarEntryError extends Error {
  constructor(
    public readonly kind: 'unclassified' | 'classified',
    public readonly existing: Vocabulary[],
  ) {
    super(`"${existing[0]?.word}" with this meaning is already in your library`);
    this.name = 'SimilarEntryError';
  }
}

/**
 * Saving several meanings failed because of the one at `index` (of the word
 * at `group` when several words are saved together); `cause` says why.
 * Nothing of the batch was saved.
 */
export class MeaningBatchError extends Error {
  constructor(
    public readonly index: number,
    public readonly cause: DuplicateWordError | SimilarEntryError | VocabularyValidationError,
    public readonly group = 0,
  ) {
    super(cause.message);
    this.name = 'MeaningBatchError';
  }
}

export class VocabularyValidationError extends Error {
  constructor(public readonly field: 'word' | 'meaning' | 'partOfSpeech', message: string) {
    super(message);
    this.name = 'VocabularyValidationError';
  }
}

export class VocabularyNotFoundError extends Error {
  constructor(public readonly id: string) {
    super('This word no longer exists');
    this.name = 'VocabularyNotFoundError';
  }
}
