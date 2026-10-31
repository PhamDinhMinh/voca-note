import {
  cleanMeaning,
  cleanWord,
  normalizeMeaning,
  normalizeWord,
  validateMeaning,
  validateWord,
} from '../../src/domain/vocabulary/validation';
import { filterVocabulary, foldForSearch } from '../../src/domain/vocabulary/search';
import {
  fromDictionaryPartOfSpeech,
  parsePartOfSpeech,
  partOfSpeechLabel,
  PARTS_OF_SPEECH,
} from '../../src/domain/vocabulary/partOfSpeech';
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
    expect(normalizeWord('café'.normalize('NFD'))).toBe(normalizeWord('Café'));
    expect(normalizeWord('ice\u00A0cream')).toBe('ice cream');
  });

  it('turns full-width letters and ligatures into plain ones and drops invisible characters', () => {
    expect(validateWord('ｒｕｎ')).toEqual({ ok: true, value: 'run' });
    expect(cleanWord('ﬁx')).toBe('fix');
    expect(validateWord('ho\u200Buse\uFEFF')).toEqual({ ok: true, value: 'house' });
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
    expect(normalizeMeaning('ban')).not.toBe(normalizeMeaning('bàn'));
    expect(normalizeMeaning('dep')).not.toBe(normalizeMeaning('đẹp'));
  });

  it.each([
    ['hòa', 'hoà'],
    ['hòa bình', 'HOÀ BÌNH'],
    ['thủy', 'thuỷ'],
    ['hòe', 'hoè'],
    ['khỏe mạnh', 'khoẻ mạnh'],
    ['lũy', 'luỹ'],
    ['tùy, thuộc', 'tuỳ, thuộc'],
  ])('treats tone placement %p and %p as the same meaning', (a, b) => {
    expect(normalizeMeaning(a)).toBe(normalizeMeaning(b));
  });

  it('ignores Unicode form, width, invisible characters and spacing in meanings', () => {
    const key = normalizeMeaning('ngôi nhà');
    expect(normalizeMeaning('ngôi nhà'.normalize('NFD'))).toBe(key);
    expect(normalizeMeaning('  ngôi\t\n nhà ')).toBe(key);
    expect(normalizeMeaning('ngôi\u200B nhà')).toBe(key);
    expect(normalizeMeaning('ｎｇôi nhà')).toBe(key);
  });

  it('cleans a meaning without changing how the user wrote it', () => {
    expect(validateMeaning(' hoà  bình ')).toEqual({ ok: true, value: 'hoà bình' });
    expect(validateMeaning('hòa bình')).toEqual({ ok: true, value: 'hòa bình' });
    expect(cleanMeaning('nhà'.normalize('NFD'))).toBe('nhà');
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
    partOfSpeech: null,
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

describe('part of speech', () => {
  it('lists the ten word classes', () => {
    expect(PARTS_OF_SPEECH).toEqual([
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
    ]);
  });

  it('accepts only known word classes', () => {
    expect(parsePartOfSpeech('verb')).toBe('verb');
    expect(parsePartOfSpeech('Verb')).toBeNull();
    expect(parsePartOfSpeech(null)).toBeNull();
    expect(parsePartOfSpeech(7)).toBeNull();
  });

  it('labels unclassified entries', () => {
    expect(partOfSpeechLabel(null)).toBe('Chưa phân loại');
    expect(partOfSpeechLabel('noun')).toBe('noun');
  });

  it.each([
    ['noun', 'noun'],
    ['Phrasal verb', 'verb'],
    ['proper noun', 'noun'],
    ['idiom', 'phrase'],
    ['determiner', 'other'],
    ['symbol', null],
    [null, null],
  ])('maps the dictionary’s %p to %p', (input, expected) => {
    expect(fromDictionaryPartOfSpeech(input)).toBe(expected);
  });
});
