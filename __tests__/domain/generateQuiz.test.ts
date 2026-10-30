import {
  countDistinctMeanings,
  generateQuiz,
  isUnambiguous,
  playableQuestionCount,
} from '../../src/domain/quiz/generateQuiz';
import { createSeededRandom } from '../../src/domain/quiz/random';
import {
  DEFAULT_QUIZ_CONFIG,
  parseQuestionCount,
  QuizMode,
  QuizVocabularyItem,
} from '../../src/domain/quiz/types';

const VOCAB: QuizVocabularyItem[] = [
  ['house', 'ngôi nhà'],
  ['beautiful', 'đẹp'],
  ['run', 'chạy'],
  ['ice cream', 'kem'],
  ['resilient', 'kiên cường'],
  ['window', 'cửa sổ'],
  ['river', 'dòng sông'],
  ['teacher', 'giáo viên'],
  ['apple', 'quả táo'],
  ['happy', 'vui vẻ'],
  ['quiet', 'yên tĩnh'],
  ['bridge', 'cây cầu'],
].map(([word, meaning], i) => ({ id: `w${i}`, word, meaning }));

const config = (mode: QuizMode = 'en_to_vi') => ({ ...DEFAULT_QUIZ_CONFIG, mode });

function build(items = VOCAB, mode: QuizMode = 'en_to_vi', seed = 42) {
  let n = 0;
  const result = generateQuiz(items, config(mode), createSeededRandom(seed), () => `q${n++}`);
  if (!result.ok) {
    throw new Error('expected a quiz');
  }
  return result.questions;
}

describe('generateQuiz', () => {
  it('generates ten questions with unique vocabulary', () => {
    const questions = build();
    expect(questions).toHaveLength(10);
    expect(new Set(questions.map(q => q.wordId)).size).toBe(10);
  });

  it('gives every question four distinct options with exactly one correct answer', () => {
    for (const mode of ['en_to_vi', 'vi_to_en', 'mixed'] as const) {
      for (const question of build(VOCAB, mode)) {
        expect(question.options).toHaveLength(4);
        expect(new Set(question.options).size).toBe(4);
        expect(isUnambiguous(question, VOCAB)).toBe(true);
      }
    }
  });

  it('uses the English word as prompt for en_to_vi and the meaning for vi_to_en', () => {
    const byId = new Map(VOCAB.map(v => [v.id, v]));
    for (const q of build(VOCAB, 'en_to_vi')) {
      expect(q.prompt).toBe(byId.get(q.wordId)!.word);
      expect(q.options[q.correctIndex]).toBe(byId.get(q.wordId)!.meaning);
    }
    for (const q of build(VOCAB, 'vi_to_en')) {
      expect(q.prompt).toBe(byId.get(q.wordId)!.meaning);
      expect(q.options[q.correctIndex]).toBe(byId.get(q.wordId)!.word);
    }
  });

  it('mixes both question types in mixed mode', () => {
    const types = build(VOCAB, 'mixed').map(q => q.type);
    expect(types.filter(t => t === 'en_to_vi')).toHaveLength(5);
    expect(types.filter(t => t === 'vi_to_en')).toHaveLength(5);
  });

  it('shuffles the position of the correct answer', () => {
    const positions = new Set<number>();
    for (let seed = 1; seed <= 20; seed++) {
      build(VOCAB, 'en_to_vi', seed).forEach(q => positions.add(q.correctIndex));
    }
    expect([...positions].sort()).toEqual([0, 1, 2, 3]);
  });

  it('never offers a synonym of the target as a distractor', () => {
    const items: QuizVocabularyItem[] = [
      { id: 'big', word: 'big', meaning: 'to lớn' },
      { id: 'large', word: 'large', meaning: 'To lớn' },
      { id: 'huge', word: 'huge', meaning: 'to  lớn' },
      { id: 'cat', word: 'cat', meaning: 'con mèo' },
      { id: 'dog', word: 'dog', meaning: 'con chó' },
      { id: 'sun', word: 'sun', meaning: 'mặt trời' },
    ];
    for (let seed = 1; seed <= 30; seed++) {
      for (const mode of ['en_to_vi', 'vi_to_en'] as const) {
        for (const q of build(items, mode, seed)) {
          expect(isUnambiguous(q, items)).toBe(true);
        }
      }
    }
  });

  it('caps the question count at the number of words', () => {
    expect(build(VOCAB.slice(0, 6))).toHaveLength(6);
    expect(playableQuestionCount(VOCAB.slice(0, 6), DEFAULT_QUIZ_CONFIG)).toBe(6);
  });

  it('reports insufficient vocabulary instead of building invalid questions', () => {
    const result = generateQuiz(VOCAB.slice(0, 3), config());
    expect(result).toEqual({
      ok: false,
      reason: 'insufficient_vocabulary',
      available: 3,
      required: 4,
    });
  });

  it('counts words sharing a meaning once when checking for enough vocabulary', () => {
    const items: QuizVocabularyItem[] = [
      { id: 'a', word: 'big', meaning: 'to' },
      { id: 'b', word: 'large', meaning: 'to' },
      { id: 'c', word: 'cat', meaning: 'mèo' },
      { id: 'd', word: 'dog', meaning: 'chó' },
    ];
    expect(countDistinctMeanings(items)).toBe(3);
    expect(generateQuiz(items, config()).ok).toBe(false);
  });

  it('ignores duplicate words and blank entries in its input', () => {
    const items = [
      ...VOCAB.slice(0, 4),
      { id: 'dup', word: ' HOUSE ', meaning: 'nhà' },
      { id: 'blank', word: 'blank', meaning: '   ' },
    ];
    const questions = build(items);
    expect(questions).toHaveLength(4);
    expect(questions.map(q => q.wordId)).not.toContain('dup');
    expect(questions.map(q => q.wordId)).not.toContain('blank');
  });

  it('is reproducible with the same seed', () => {
    expect(build(VOCAB, 'mixed', 7)).toEqual(build(VOCAB, 'mixed', 7));
  });
});

describe('isUnambiguous', () => {
  it('rejects a question where two options are correct', () => {
    const items: QuizVocabularyItem[] = [
      { id: 'big', word: 'big', meaning: 'to lớn' },
      { id: 'large', word: 'large', meaning: 'to lớn' },
      { id: 'cat', word: 'cat', meaning: 'con mèo' },
      { id: 'dog', word: 'dog', meaning: 'con chó' },
    ];
    expect(
      isUnambiguous(
        {
          id: 'q',
          wordId: 'big',
          type: 'vi_to_en',
          prompt: 'to lớn',
          options: ['big', 'large', 'cat', 'dog'],
          correctIndex: 0,
        },
        items,
      ),
    ).toBe(false);
  });

  it('rejects duplicate option text', () => {
    expect(
      isUnambiguous(
        {
          id: 'q',
          wordId: 'w0',
          type: 'en_to_vi',
          prompt: 'house',
          options: ['ngôi nhà', 'đẹp', 'đẹp', 'kem'],
          correctIndex: 0,
        },
        VOCAB,
      ),
    ).toBe(false);
  });
});

describe('parseQuestionCount', () => {
  it('accepts whole numbers from 1 to 100', () => {
    expect(parseQuestionCount('1')).toBe(1);
    expect(parseQuestionCount(' 25 ')).toBe(25);
    expect(parseQuestionCount('100')).toBe(100);
  });

  it('rejects empty, out-of-range and non-integer input', () => {
    for (const text of ['', '0', '101', '-5', '2.5', '1e2', 'ten']) {
      expect(parseQuestionCount(text)).toBeNull();
    }
  });
});
