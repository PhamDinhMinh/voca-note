import {
  cleanWord,
  normalizeMeaning,
  normalizeWord,
  validateMeaning,
  validateWord,
} from '../../src/domain/vocabulary/validation';
import { filterVocabulary, foldForSearch } from '../../src/domain/vocabulary/search';
import type { Vocabulary } from '../../src/domain/vocabulary/types';

describe('word validation', () => {
  it('accepts and cleans a valid word', () => {
    expect(validateWord('  Resilient ')).toEqual({ ok: true, value: 'Resilient' });
  });

  it.each(['', '   ', '\n\t'])('rejects empty input %p', input => {
    expect(validateWord(input)).toEqual({ ok: false, error: 'Enter an English word.' });
  });

  it('accepts phrases, hyphens and apostrophes', () => {
    expect(validateWord('ice   cream').ok).toBe(true);
    expect(cleanWord('ice   cream')).toBe('ice cream');
    expect(validateWord('mother-in-law').ok).toBe(true);
    expect(validateWord('o’clock')).toEqual({ ok: true, value: "o'clock" });
  });

  it('rejects digits, symbols and over-long input', () => {
    expect(validateWord('hello1').ok).toBe(false);
    expect(validateWord('<script>').ok).toBe(false);
    expect(validateWord('a/b').ok).toBe(false);
    expect(validateWord('a'.repeat(65)).ok).toBe(false);
  });

  it('normalizes words for duplicate detection', () => {
    expect(normalizeWord('  HoUse ')).toBe('house');
    expect(normalizeWord('Ice  Cream')).toBe(normalizeWord('ice cream'));
  });
});

describe('meaning validation', () => {
  it('requires a meaning', () => {
    expect(validateMeaning('  ').ok).toBe(false);
  });

  it('keeps Vietnamese diacritics and collapses spaces', () => {
    expect(validateMeaning('  kiên   cường ')).toEqual({ ok: true, value: 'kiên cường' });
  });

  it('compares meanings case-insensitively but diacritic-sensitively', () => {
    expect(normalizeMeaning('Đẹp')).toBe(normalizeMeaning('đẹp'));
    expect(normalizeMeaning('bàn')).not.toBe(normalizeMeaning('bán'));
  });

  it('limits meaning length', () => {
    expect(validateMeaning('a'.repeat(201)).ok).toBe(false);
  });
});

describe('search', () => {
  const make = (word: string, meaning: string): Vocabulary => ({
    id: word,
    word,
    normalizedWord: word.toLowerCase(),
    meaning,
    phonetic: null,
    verificationStatus: 'unverified',
    createdAt: '',
    updatedAt: '',
  });
  const words = [make('house', 'ngôi nhà'), make('beautiful', 'đẹp'), make('run', 'chạy')];

  it('folds Vietnamese diacritics', () => {
    expect(foldForSearch('Đẹp')).toBe('dep');
  });

  it('matches English words and Vietnamese meanings without accents', () => {
    expect(filterVocabulary(words, 'HOU').map(w => w.word)).toEqual(['house']);
    expect(filterVocabulary(words, 'nha').map(w => w.word)).toEqual(['house']);
    expect(filterVocabulary(words, 'dep').map(w => w.word)).toEqual(['beautiful']);
  });

  it('returns everything for an empty query', () => {
    expect(filterVocabulary(words, '  ')).toHaveLength(3);
  });
});
