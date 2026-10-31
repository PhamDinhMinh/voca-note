/**
 * Word classes a saved entry can be tagged with. Entries saved before word
 * classes existed, or left unclassified by the user, store null.
 */
export const PARTS_OF_SPEECH = [
  'noun',
  'verb',
  'adjective',
  'adverb',
  'pronoun',
  'preposition',
  'conjunction',
  'interjection',
  'phrase',
  'other',
] as const;

export type PartOfSpeech = (typeof PARTS_OF_SPEECH)[number];

/** Shown wherever an entry has no word class. */
export const UNCLASSIFIED_LABEL = 'Chưa phân loại';

export function isPartOfSpeech(value: unknown): value is PartOfSpeech {
  return typeof value === 'string' && (PARTS_OF_SPEECH as readonly string[]).includes(value);
}

/** Accepts only known word classes; anything else (old rows, bad input) is null. */
export function parsePartOfSpeech(value: unknown): PartOfSpeech | null {
  return isPartOfSpeech(value) ? value : null;
}

export function partOfSpeechLabel(value: PartOfSpeech | null): string {
  return value ?? UNCLASSIFIED_LABEL;
}

const DICTIONARY_ALIASES: Record<string, PartOfSpeech> = {
  noun: 'noun',
  'proper noun': 'noun',
  verb: 'verb',
  'phrasal verb': 'verb',
  'auxiliary verb': 'verb',
  'modal verb': 'verb',
  adjective: 'adjective',
  adverb: 'adverb',
  pronoun: 'pronoun',
  preposition: 'preposition',
  conjunction: 'conjunction',
  interjection: 'interjection',
  phrase: 'phrase',
  idiom: 'phrase',
  proverb: 'phrase',
  'prepositional phrase': 'phrase',
  determiner: 'other',
  article: 'other',
  numeral: 'other',
  number: 'other',
  particle: 'other',
  prefix: 'other',
  suffix: 'other',
  abbreviation: 'other',
};

/**
 * Maps the dictionary's free-text part of speech (Wiktionary headings such as
 * "noun" or "phrasal verb") to a word class. Unknown or missing values give
 * null so the user decides.
 */
export function fromDictionaryPartOfSpeech(value: string | null | undefined): PartOfSpeech | null {
  if (!value) {
    return null;
  }
  return DICTIONARY_ALIASES[value.trim().toLowerCase()] ?? null;
}
