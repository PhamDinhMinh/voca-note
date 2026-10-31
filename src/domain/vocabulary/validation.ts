export const MAX_WORD_LENGTH = 64;
export const MAX_MEANING_LENGTH = 200;

// English headwords: Latin letters (incl. accented loanwords such as "café"),
// with inner spaces, hyphens, apostrophes and periods ("ice cream", "o'clock").
const WORD_PATTERN = /^[A-Za-zÀ-ɏ](?:[A-Za-zÀ-ɏ' .-]*[A-Za-zÀ-ɏ.])?$/;

// Invisible characters that sneak in through copy-paste: soft hyphen,
// zero-width spaces and joiners, direction marks and the byte-order mark.
const INVISIBLE = /[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g;

// Vietnamese tone marks after canonical decomposition: huyền, sắc, ngã, hỏi, nặng.
const TONE_MARKS = /[\u0300\u0301\u0303\u0309\u0323]/g;

// Runs of text between spaces and punctuation, i.e. one Vietnamese syllable.
const SYLLABLE = /[^\s!-/:-@[-`{-~\u2000-\u206F\u3000-\u303F]+/g;

/**
 * Trims, unifies apostrophes and collapses inner whitespace. Compatibility
 * normalization turns full-width or ligature letters ("ｒｕｎ", "ﬁx") into
 * plain ones, so they pass validation and match the usual spelling.
 */
export function cleanWord(input: string): string {
  return input
    .normalize('NFKC')
    .replace(INVISIBLE, '')
    .replace(/[‘’ʼ]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** Key used for duplicate detection: cleaned and lower-cased. */
export function normalizeWord(input: string): string {
  return cleanWord(input).toLowerCase();
}

export function cleanMeaning(input: string): string {
  return input.normalize('NFC').replace(INVISIBLE, '').replace(/\s+/g, ' ').trim();
}

/**
 * Moves each syllable's tone mark to the end of the syllable, so the old and
 * new placement styles ("hòa"/"hoà", "thủy"/"thuỷ", "hòe"/"hoè") give the same
 * key. A Vietnamese syllable carries one tone and where it is written never
 * changes the word, so this only removes a spelling convention.
 */
function canonicalTonePlacement(decomposed: string): string {
  return decomposed.replace(SYLLABLE, syllable => {
    const tones = syllable.match(TONE_MARKS);
    return tones ? syllable.replace(TONE_MARKS, '') + tones.join('') : syllable;
  });
}

/**
 * Comparison key for meanings: case-insensitive and blind to Unicode form and
 * tone-mark placement, but diacritic-sensitive ("bàn" and "bán" differ). Only
 * used for comparing; the meaning is stored as the user wrote it.
 */
export function normalizeMeaning(input: string): string {
  return canonicalTonePlacement(
    cleanMeaning(input).normalize('NFKC').toLowerCase().normalize('NFD'),
  );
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
