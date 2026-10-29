import {
  advance,
  createQuizSession,
  elapsedMs,
  expireIfTimedOut,
  lastAnswer,
  pause,
  remainingMs,
  resume,
  submitAnswer,
  toResult,
} from '../../src/domain/quiz/quizSession';
import type { QuizQuestion } from '../../src/domain/quiz/types';

const LIMIT = 15_000;
const ISO = '2026-10-29T10:00:00.000Z';

const questions: QuizQuestion[] = [0, 1, 2].map(i => ({
  id: `q${i}`,
  wordId: `w${i}`,
  type: 'en_to_vi',
  prompt: `word${i}`,
  options: ['a', 'b', 'c', 'd'],
  correctIndex: i,
}));

function start(now = 1_000) {
  return createQuizSession({
    sessionId: 's1',
    mode: 'en_to_vi',
    questions,
    timeLimitMs: LIMIT,
    now,
    startedAtIso: ISO,
  });
}

describe('quiz session', () => {
  it('scores a correct answer by elapsed time', () => {
    const state = submitAnswer(start(1_000), 0, 1_000 + 3_000, ISO);
    expect(state.phase).toBe('feedback');
    expect(lastAnswer(state)).toMatchObject({
      outcome: 'correct',
      points: 900,
      responseTimeMs: 3_000,
      selectedAnswer: 'a',
      correctAnswer: 'a',
    });
    expect(state.totalScore).toBe(900);
  });

  it('gives zero points for an incorrect answer', () => {
    const state = submitAnswer(start(), 3, 2_000, ISO);
    expect(lastAnswer(state)).toMatchObject({ outcome: 'incorrect', points: 0 });
    expect(state.totalScore).toBe(0);
  });

  it('times out with zero points when the deadline passes', () => {
    const s = start(0);
    expect(expireIfTimedOut(s, LIMIT - 1, ISO)).toBe(s);
    const expired = expireIfTimedOut(s, LIMIT, ISO);
    expect(lastAnswer(expired)).toMatchObject({
      outcome: 'timeout',
      selectedAnswer: null,
      points: 0,
      responseTimeMs: LIMIT,
    });
  });

  it('rejects an answer that arrives after the deadline', () => {
    const state = submitAnswer(start(0), 0, LIMIT + 50, ISO);
    expect(lastAnswer(state)).toMatchObject({ outcome: 'timeout', points: 0, selectedIndex: null });
  });

  it('ignores a second tap on the same question', () => {
    const first = submitAnswer(start(0), 0, 1_000, ISO);
    const second = submitAnswer(first, 1, 1_100, ISO);
    expect(second).toBe(first);
    expect(second.answers).toHaveLength(1);
    expect(expireIfTimedOut(first, LIMIT * 2, ISO)).toBe(first);
  });

  it('ignores out-of-range option indexes', () => {
    const s = start();
    expect(submitAnswer(s, 7, 2_000, ISO)).toBe(s);
    expect(submitAnswer(s, -1, 2_000, ISO)).toBe(s);
  });

  it('advances through questions and finishes', () => {
    let s = start(0);
    let now = 0;
    for (let i = 0; i < questions.length; i++) {
      now += 1_000;
      s = submitAnswer(s, i, now, ISO);
      s = advance(s, now);
    }
    expect(s.phase).toBe('finished');
    const result = toResult(s, ISO);
    expect(result).toMatchObject({
      sessionId: 's1',
      questionCount: 3,
      correctCount: 3,
      totalScore: s.totalScore,
    });
    expect(result.answers.map(a => a.questionId)).toEqual(['q0', 'q1', 'q2']);
  });

  it('restarts the timer for each question', () => {
    let s = submitAnswer(start(0), 0, 5_000, ISO);
    s = advance(s, 6_000);
    expect(s.currentIndex).toBe(1);
    expect(remainingMs(s, 6_000)).toBe(LIMIT);
  });

  it('freezes the timer while paused (app in background)', () => {
    let s = start(0);
    s = pause(s, 4_000);
    expect(s.phase).toBe('paused');
    expect(elapsedMs(s, 60_000)).toBe(4_000);
    // Taps and timeouts are ignored while paused.
    expect(submitAnswer(s, 0, 60_000, ISO)).toBe(s);
    expect(expireIfTimedOut(s, 60_000, ISO)).toBe(s);
    s = resume(s, 60_000);
    expect(remainingMs(s, 61_000)).toBe(LIMIT - 5_000);
    s = submitAnswer(s, 0, 61_000, ISO);
    expect(lastAnswer(s)).toMatchObject({ outcome: 'correct', responseTimeMs: 5_000 });
  });

  it('refuses to start without questions', () => {
    expect(() =>
      createQuizSession({
        sessionId: 's',
        mode: 'mixed',
        questions: [],
        timeLimitMs: LIMIT,
        now: 0,
        startedAtIso: ISO,
      }),
    ).toThrow();
  });
});
