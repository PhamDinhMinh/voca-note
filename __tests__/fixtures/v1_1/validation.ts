// V1.1 code, copied verbatim from commit 4c39bae except for import paths, so tests
// can run the shipped app's sync logic against today's server functions.
export const MAX_WORD_LENGTH = 64;
export const MAX_MEANING_LENGTH = 200;

// English headwords: Latin letters (incl. accented loanwords such as "café"),
// with inner spaces, hyphens, apostrophes and periods ("ice cream", "o'clock").
const WORD_PATTERN = /^[A-Za-zÀ-ɏ](?:[A-Za-zÀ-ɏ' .-]*[A-Za-zÀ-ɏ.])?$/;

/** Trims, unifies apostrophes and collapses inner whitespace. */
export function cleanWord(input: string): string {
  return input
    .normalize('NFC')
    .replace(/[‘’ʼ]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** Key used for duplicate detection: cleaned and lower-cased. */
export function normalizeWord(input: string): string {
  return cleanWord(input).toLowerCase();
}

export function cleanMeaning(input: string): string {
  return input.normalize('NFC').replace(/\s+/g, ' ').trim();
}

/** Comparison key for meanings: case-insensitive, diacritics preserved. */
export function normalizeMeaning(input: string): string {
  return cleanMeaning(input).toLowerCase();
}

export type ValidationResult = { ok: true; value: string } | { ok: false; error: string };

export function validateWord(input: string): ValidationResult {
  const value = cleanWord(input);
  if (value.length === 0) {
    return { ok: false, error: 'Enter an English word.' };
  }
  if (value.length > MAX_WORD_LENGTH) {
    return { ok: false, error: `Keep it under ${MAX_WORD_LENGTH} characters.` };
  }
  if (!WORD_PATTERN.test(value)) {
    return {
      ok: false,
      error: 'Use letters only (spaces, hyphens and apostrophes are fine).',
    };
  }
  return { ok: true, value };
}

export function validateMeaning(input: string): ValidationResult {
  const value = cleanMeaning(input);
  if (value.length === 0) {
    return { ok: false, error: 'Add a Vietnamese meaning.' };
  }
  if (value.length > MAX_MEANING_LENGTH) {
    return { ok: false, error: `Keep it under ${MAX_MEANING_LENGTH} characters.` };
  }
  return { ok: true, value };
}
