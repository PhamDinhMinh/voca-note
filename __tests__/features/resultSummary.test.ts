import {
  formatSessionDate,
  summarize,
  wordPair,
} from '../../src/features/results/resultSummary';
import type { QuizAnswer, QuizResult } from '../../src/domain/quiz/types';

const base: QuizAnswer = {
  questionId: 'q',
  wordId: 'w',
  questionType: 'en_to_vi',
  prompt: 'house',
  selectedIndex: 0,
  selectedAnswer: 'ngôi nhà',
  correctAnswer: 'ngôi nhà',
  outcome: 'correct',
  responseTimeMs: 1000,
  points: 967,
  answeredAt: '',
};

function resultWith(outcomes: QuizAnswer['outcome'][]): QuizResult {
  return {
    sessionId: 's',
    mode: 'en_to_vi',
    questionCount: outcomes.length,
    correctCount: outcomes.filter(o => o === 'correct').length,
    totalScore: 0,
    startedAt: '',
    completedAt: '',
    answers: outcomes.map((outcome, i) => ({ ...base, questionId: `q${i}`, outcome })),
  };
}

describe('summarize', () => {
  it('counts timeouts as incorrect and lists them for review', () => {
    const summary = summarize(resultWith(['correct', 'incorrect', 'timeout', 'correct']));
    expect(summary).toMatchObject({ correct: 2, incorrect: 2, accuracy: 50 });
    expect(summary.missed.map(a => a.questionId)).toEqual(['q1', 'q2']);
  });

  it('celebrates a perfect round', () => {
    expect(summarize(resultWith(['correct', 'correct'])).headline).toBe('Perfect round!');
  });
});

describe('wordPair', () => {
  it('recovers word and meaning for both directions', () => {
    expect(wordPair(base)).toEqual({ word: 'house', meaning: 'ngôi nhà' });
    expect(
      wordPair({ ...base, questionType: 'vi_to_en', prompt: 'chạy', correctAnswer: 'run' }),
    ).toEqual({ word: 'run', meaning: 'chạy' });
  });
});

describe('formatSessionDate', () => {
  it('formats local date and time', () => {
    const iso = new Date(2026, 9, 29, 9, 5).toISOString();
    expect(formatSessionDate(iso)).toBe('29 Oct, 09:05');
    expect(formatSessionDate('not a date')).toBe('');
  });
});
