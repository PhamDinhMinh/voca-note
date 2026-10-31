import { cleanWord, normalizeWord, validateWord } from './validation';

/** Most words looked up and saved in one go. */
export const MAX_BULK_WORDS = 30;

// One word or phrase per line, or separated by commas or semicolons
// (including the full-width forms a Vietnamese keyboard may produce).
// Spaces stay inside phrases: "ice cream" is one entry.
const SEPARATORS = /[\n\r,;，；、]+/;

export interface BulkWordsParse {
  /** Valid, cleaned words in input order, each word once. */
  words: string[];
  /** Entries that are not valid English words, with the reason. */
  invalid: Array<{ text: string; error: string }>;
  /** Later repeats of a word already listed (as typed). */
  duplicates: string[];
  /** More than MAX_BULK_WORDS valid words were listed. */
  tooMany: boolean;
}

/**
 * Splits pasted or typed text into the English words to look up. Words are
 * cleaned with the same rules as a single entry and compared with the same
 * key, so "Run", " run " and "ｒｕｎ" count once.
 */
export function parseBulkWords(input: string, max = MAX_BULK_WORDS): BulkWordsParse {
  const result: BulkWordsParse = { words: [], invalid: [], duplicates: [], tooMany: false };
  const seen = new Set<string>();
  for (const piece of input.split(SEPARATORS)) {
    const text = cleanWord(piece);
    if (!text) {
      continue;
    }
    const validation = validateWord(text);
    if (!validation.ok) {
      result.invalid.push({ text, error: validation.error });
      continue;
    }
    const key = normalizeWord(validation.value);
    if (seen.has(key)) {
      result.duplicates.push(validation.value);
      continue;
    }
    seen.add(key);
    result.words.push(validation.value);
  }
  result.tooMany = result.words.length > max;
  return result;
}
