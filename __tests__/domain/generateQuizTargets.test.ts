import {
  generateQuiz,
  isUnambiguous,
  playableQuestionCount,
} from '../../src/domain/quiz/generateQuiz';
import { createSeededRandom } from '../../src/domain/quiz/random';
import { DEFAULT_QUIZ_CONFIG, QuizMode, QuizVocabularyItem } from '../../src/domain/quiz/types';

const VOCAB: QuizVocabularyItem[] = [
  ['house', 'ngôi nhà'],
  ['beautiful', 'đẹp'],
  ['run', 'chạy'],
  ['ice cream', 'kem'],
  ['resilient', 'kiên cường'],
  ['window', 'cửa sổ'],
  ['river', 'dòng sông'],
  ['teacher', 'giáo viên'],
].map(([word, meaning], i) => ({ id: `w${i}`, word, meaning }));

function build(
  items: QuizVocabularyItem[],
  targetIds: string[] | undefined,
  { mode = 'mixed' as QuizMode, questionCount = 10, seed = 7 } = {},
) {
  return generateQuiz(
    items,
    { ...DEFAULT_QUIZ_CONFIG, mode, questionCount, targetIds },
    createSeededRandom(seed),
  );
}

describe('quiz limited to chosen words', () => {
  it('asks only about the chosen entries, across many seeds and modes', () => {
    const chosen = ['w1', 'w4', 'w6'];
    for (const mode of ['en_to_vi', 'vi_to_en', 'mixed'] as QuizMode[]) {
      for (let seed = 1; seed <= 40; seed++) {
        const result = build(VOCAB, chosen, { mode, seed });
        if (!result.ok) {
          throw new Error('expected a quiz');
        }
        expect(result.questions.map(q => q.wordId).sort()).toEqual(chosen);
        for (const q of result.questions) {
          expect(isUnambiguous(q, VOCAB)).toBe(true);
        }
      }
    }
  });

  it('takes wrong answers from the whole library, so one chosen word is enough', () => {
    const result = build(VOCAB, ['w2'], { mode: 'en_to_vi' });
    if (!result.ok) {
      throw new Error('expected a quiz');
    }
    expect(result.questions).toHaveLength(1);
    expect(result.questions[0].prompt).toBe('run');
    expect(result.questions[0].options).toHaveLength(4);
  });

  it('caps the round at the chosen words when more questions are asked for', () => {
    expect(
      playableQuestionCount(VOCAB, { ...DEFAULT_QUIZ_CONFIG, questionCount: 20, targetIds: ['w0', 'w3'] }),
    ).toBe(2);
    const result = build(VOCAB, ['w0', 'w3'], { questionCount: 20 });
    expect(result.ok && result.questions).toHaveLength(2);
  });

  it('asks a repeated or twice-saved choice once', () => {
    const twin = { id: 'twin', word: 'House', meaning: 'Ngôi nhà' };
    const items = [...VOCAB, twin];
    const result = build(items, ['w0', 'w0', 'twin']);
    if (!result.ok) {
      throw new Error('expected a quiz');
    }
    expect(result.questions).toHaveLength(1);
    // The id the player picked is the one recorded.
    expect(['w0', 'twin']).toContain(result.questions[0].wordId);
    expect(build(items, ['twin'])).toMatchObject({ ok: true, questions: [{ wordId: 'twin' }] });
  });

  it('builds nothing when no chosen entry exists', () => {
    expect(build(VOCAB, [])).toMatchObject({ ok: false, reason: 'insufficient_vocabulary' });
    expect(build(VOCAB, ['gone'])).toMatchObject({ ok: false });
    expect(playableQuestionCount(VOCAB, { ...DEFAULT_QUIZ_CONFIG, targetIds: [] })).toBe(0);
  });

  it('cannot play when the whole library is too small, even for chosen words', () => {
    expect(build(VOCAB.slice(0, 3), ['w0'])).toMatchObject({ ok: false, required: 4 });
  });

  it('never offers an unchosen meaning of a chosen word as a wrong answer', () => {
    // "run" has two meanings; only one is chosen. The other must not appear
    // as a distractor, or the question would have two right answers.
    const items = [...VOCAB, { id: 'run2', word: 'run', meaning: 'điều hành' }];
    for (let seed = 1; seed <= 60; seed++) {
      const result = build(items, ['w2'], { mode: 'en_to_vi', seed });
      if (!result.ok) {
        throw new Error('expected a quiz');
      }
      const [q] = result.questions;
      expect(q.options).not.toContain('điều hành');
      expect(isUnambiguous(q, items)).toBe(true);
    }
  });

  it('never offers another word with the chosen meaning in Vietnamese → English', () => {
    const items = [...VOCAB, { id: 'home', word: 'home', meaning: 'ngôi nhà' }];
    for (let seed = 1; seed <= 60; seed++) {
      const result = build(items, ['w0'], { mode: 'vi_to_en', seed });
      if (!result.ok) {
        throw new Error('expected a quiz');
      }
      expect(result.questions[0].options).not.toContain('home');
      expect(isUnambiguous(result.questions[0], items)).toBe(true);
    }
  });

  it('leaves quizzes without chosen words as they were', () => {
    const a = build(VOCAB, undefined, { seed: 3 });
    const b = generateQuiz(VOCAB, { ...DEFAULT_QUIZ_CONFIG, mode: 'mixed' }, createSeededRandom(3));
    expect(a.ok && a.questions.map(q => [q.wordId, q.type, q.options])).toEqual(
      b.ok && b.questions.map(q => [q.wordId, q.type, q.options]),
    );
    expect(a.ok && a.questions).toHaveLength(VOCAB.length);
  });
});
