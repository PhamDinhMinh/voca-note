import type { PartOfSpeech } from './partOfSpeech';
import type { Vocabulary } from './types';
import { normalizeMeaning } from './validation';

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

/** findClash against every saved meaning of the word. */
export function clashWithSenses(
  meaning: string,
  partOfSpeech: PartOfSpeech | null,
  senses: Vocabulary[],
): Clash | null {
  const key = normalizeMeaning(meaning);
  return findClash(
    partOfSpeech,
    senses.filter(s => normalizeMeaning(s.meaning) === key),
  );
}

/**
 * Two meanings listed together that would duplicate each other: the same
 * meaning with the same word class, or with one of them unclassified.
 */
export function isRepeatOf(
  a: { meaning: string; partOfSpeech: PartOfSpeech | null },
  b: { meaning: string; partOfSpeech: PartOfSpeech | null },
): boolean {
  return (
    normalizeMeaning(a.meaning) === normalizeMeaning(b.meaning) &&
    (a.partOfSpeech === b.partOfSpeech || a.partOfSpeech === null || b.partOfSpeech === null)
  );
}
