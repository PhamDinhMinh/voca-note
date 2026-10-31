// V1.1 code, copied verbatim from commit 4c39bae except for import paths, so tests
// can run the shipped app's sync logic against today's server functions.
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
  phonetic: string | null;
  verificationStatus: VerificationStatus;
  createdAt: string;
  updatedAt: string;
}

export interface NewVocabularyInput {
  word: string;
  meaning: string;
  phonetic?: string | null;
  verificationStatus: VerificationStatus;
}

export interface VocabularyChanges {
  word?: string;
  meaning?: string;
}

export class DuplicateWordError extends Error {
  constructor(public readonly word: string, public readonly existingId: string) {
    super(`"${word}" is already in your library`);
    this.name = 'DuplicateWordError';
  }
}

export class VocabularyValidationError extends Error {
  constructor(public readonly field: 'word' | 'meaning', message: string) {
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
