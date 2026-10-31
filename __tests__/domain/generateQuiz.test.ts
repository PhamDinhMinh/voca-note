import {
  countDistinctMeanings,
  generateQuiz,
  isUnambiguous,
  playableQuestionCount,
} from '../../src/domain/quiz/generateQuiz';
import { createSeededRandom } from '../../src/domain/quiz/random';
import { normalizeMeaning } from '../../src/domain/vocabulary/validation';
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

  it('ignores repeats of the same word and meaning, and blank entries, in its input', () => {
    const items = [
      ...VOCAB.slice(0, 4),
      { id: 'dup', word: ' HOUSE ', meaning: 'Ngôi  nhà' },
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

describe('generateQuiz with several meanings per word', () => {
  const item = (
    id: string,
    word: string,
    meaning: string,
    partOfSpeech: QuizVocabularyItem['partOfSpeech'] = null,
  ): QuizVocabularyItem => ({ id, word, meaning, partOfSpeech });

  const SENSES: QuizVocabularyItem[] = [
    item('run-v', 'run', 'chạy', 'verb'),
    item('run-n', 'run', 'cuộc chạy', 'noun'),
    item('run-m', 'run', 'điều hành', 'verb'),
    item('sprint-n', 'sprint', 'chạy nước rút', 'noun'),
    item('sprint-v', 'sprint', 'chạy', 'verb'),
    item('light-a', 'light', 'nhẹ', 'adjective'),
    item('light-n', 'light', 'ánh sáng', 'noun'),
    item('lamp', 'lamp', 'ánh sáng'),
    item('peace', 'peace', 'hòa bình', 'noun'),
    item('harmony', 'harmony', 'hoà bình', 'noun'),
    item('cat', 'cat', 'con mèo', 'noun'),
    item('dog', 'dog', 'con chó', 'noun'),
    item('sun', 'sun', 'mặt trời', 'noun'),
    item('quickly', 'quickly', 'nhanh chóng', 'adverb'),
  ];
  const byId = new Map(SENSES.map(i => [i.id, i]));
  const meaningsOf = (word: string) =>
    SENSES.filter(i => i.word === word).map(i => normalizeMeaning(i.meaning));
  const wordsMeaning = (meaning: string) =>
    SENSES.filter(i => normalizeMeaning(i.meaning) === normalizeMeaning(meaning)).map(i => i.word);

  it('asks about every meaning of a word', () => {
    const asked = new Set<string>();
    for (let seed = 1; seed <= 10; seed++) {
      build(SENSES, 'mixed', seed).forEach(q => asked.add(q.wordId));
    }
    expect(asked).toEqual(new Set(SENSES.map(i => i.id)));
  });

  it('EN→VI: never offers another meaning of the prompted word', () => {
    for (let seed = 1; seed <= 60; seed++) {
      for (const q of build(SENSES, 'en_to_vi', seed)) {
        const ownMeanings = meaningsOf(byId.get(q.wordId)!.word);
        const valid = q.options.filter(o => ownMeanings.includes(normalizeMeaning(o)));
        expect(valid).toEqual([q.options[q.correctIndex]]);
        expect(isUnambiguous(q, SENSES)).toBe(true);
      }
    }
  });

  it('VI→EN: never offers a word that has the prompted meaning in any of its senses', () => {
    for (let seed = 1; seed <= 60; seed++) {
      for (const q of build(SENSES, 'vi_to_en', seed)) {
        // "chạy" is a meaning of both run and sprint; "hòa bình"/"hoà bình" of peace and harmony.
        const correctWords = wordsMeaning(q.prompt);
        const valid = q.options.filter(o => correctWords.includes(o));
        expect(valid).toEqual([q.options[q.correctIndex]]);
        expect(isUnambiguous(q, SENSES)).toBe(true);
      }
    }
  });

  it('treats meanings that differ only in tone placement as the same answer', () => {
    for (let seed = 1; seed <= 60; seed++) {
      for (const q of build(SENSES, 'en_to_vi', seed)) {
        const keys = q.options.map(o => normalizeMeaning(o));
        expect(new Set(keys).size).toBe(4);
      }
    }
  });

  it('gives the word class of the target as context', () => {
    for (const q of build(SENSES, 'mixed', 3)) {
      expect(q.partOfSpeech).toBe(byId.get(q.wordId)!.partOfSpeech);
    }
  });

  it('only plays a word the ways its meanings allow', () => {
    // Four meanings of one word plus two others: no question can get three
    // wrong answers except "cat" and "dog" in EN→VI.
    const items = [
      item('r1', 'run', 'chạy'),
      item('r2', 'run', 'cuộc chạy'),
      item('r3', 'run', 'điều hành'),
      item('r4', 'run', 'vận hành'),
      item('cat', 'cat', 'con mèo'),
      item('dog', 'dog', 'con chó'),
    ];
    const count = (mode: QuizMode) =>
      playableQuestionCount(items, { ...DEFAULT_QUIZ_CONFIG, mode, questionCount: Infinity });
    expect(count('en_to_vi')).toBe(2);
    expect(count('vi_to_en')).toBe(0);
    expect(count('mixed')).toBe(2);
    expect(generateQuiz(items, config('vi_to_en')).ok).toBe(false);
    for (let seed = 1; seed <= 20; seed++) {
      const questions = build(items, 'mixed', seed);
      expect(questions.map(q => [q.wordId, q.type]).sort()).toEqual([
        ['cat', 'en_to_vi'],
        ['dog', 'en_to_vi'],
      ]);
      questions.forEach(q => expect(isUnambiguous(q, items)).toBe(true));
    }
  });

  it('builds only unambiguous questions from randomly overlapping vocabularies', () => {
    const words = ['run', 'light', 'set', 'bank', 'fair', 'match', 'play', 'spring'];
    const meanings = ['chạy', 'nhẹ', 'đặt', 'ngân hàng', 'bờ sông', 'hội chợ', 'công bằng',
      'que diêm', 'trận đấu', 'chơi', 'mùa xuân', 'lò xo', 'hòa bình', 'hoà bình', 'Chạy'];
    let asked = 0;
    for (let seed = 1; seed <= 150; seed++) {
      const random = createSeededRandom(seed);
      const items: QuizVocabularyItem[] = Array.from({ length: 6 + (seed % 10) }, (_, i) =>
        item(
          `i${i}`,
          words[Math.floor(random() * words.length)],
          meanings[Math.floor(random() * meanings.length)],
        ),
      );
      for (const mode of ['en_to_vi', 'vi_to_en', 'mixed'] as const) {
        const result = generateQuiz(items, config(mode), createSeededRandom(seed));
        if (!result.ok) {
          expect(playableQuestionCount(items, { ...DEFAULT_QUIZ_CONFIG, mode })).toBe(0);
          continue;
        }
        expect(result.questions.length).toBe(playableQuestionCount(items, { ...DEFAULT_QUIZ_CONFIG, mode }));
        asked += result.questions.length;
        for (const q of result.questions) {
          expect(q.options).toHaveLength(4);
          expect(isUnambiguous(q, items)).toBe(true);
          if (mode !== 'mixed') {
            expect(q.type).toBe(mode);
          }
        }
      }
    }
    // The vocabularies are hard but not hopeless: plenty of questions were checked.
    expect(asked).toBeGreaterThan(500);
  });
});

describe('isUnambiguous with several meanings per word', () => {
  it('rejects an EN→VI question offering two meanings of the prompted word', () => {
    const items: QuizVocabularyItem[] = [
      { id: 'r1', word: 'run', meaning: 'chạy' },
      { id: 'r2', word: 'run', meaning: 'điều hành' },
      { id: 'cat', word: 'cat', meaning: 'con mèo' },
      { id: 'dog', word: 'dog', meaning: 'con chó' },
    ];
    expect(
      isUnambiguous(
        {
          id: 'q',
          wordId: 'r1',
          type: 'en_to_vi',
          prompt: 'run',
          options: ['chạy', 'điều hành', 'con mèo', 'con chó'],
          correctIndex: 0,
        },
        items,
      ),
    ).toBe(false);
  });

  it('rejects a VI→EN question offering a word that has the meaning in another sense', () => {
    const items: QuizVocabularyItem[] = [
      { id: 'run', word: 'run', meaning: 'chạy' },
      { id: 's1', word: 'sprint', meaning: 'chạy nước rút' },
      { id: 's2', word: 'sprint', meaning: 'chạy' },
      { id: 'cat', word: 'cat', meaning: 'con mèo' },
      { id: 'dog', word: 'dog', meaning: 'con chó' },
    ];
    expect(
      isUnambiguous(
        {
          id: 'q',
          wordId: 'run',
          type: 'vi_to_en',
          prompt: 'chạy',
          options: ['run', 'sprint', 'cat', 'dog'],
          correctIndex: 0,
        },
        items,
      ),
    ).toBe(false);
  });
});
