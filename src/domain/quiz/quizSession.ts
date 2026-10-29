import type { QuizAnswer, QuizMode, QuizQuestion, QuizResult } from './types';
import { calculatePoints } from '../scoring/scoring';

/**
 * Pure quiz state machine. Every transition receives `now` (a monotonic
 * millisecond clock reading), so timing is derived from elapsed time rather
 * than from counting interval ticks.
 *
 *   question --submit/timeout--> feedback --advance--> question | finished
 *   question --pause--> paused --resume--> question (elapsed time preserved)
 */
export type QuizPhase = 'question' | 'feedback' | 'paused' | 'finished';

export interface QuizSessionState {
  sessionId: string;
  mode: QuizMode;
  timeLimitMs: number;
  questions: QuizQuestion[];
  currentIndex: number;
  phase: QuizPhase;
  /** Clock reading when the current question's timer (re)started. */
  questionStartedAt: number;
  /** Time already spent on the current question before a pause. */
  elapsedBeforePause: number;
  answers: QuizAnswer[];
  totalScore: number;
  startedAtIso: string;
}

export interface CreateSessionParams {
  sessionId: string;
  mode: QuizMode;
  questions: QuizQuestion[];
  timeLimitMs: number;
  now: number;
  startedAtIso: string;
}

export function createQuizSession(params: CreateSessionParams): QuizSessionState {
  if (params.questions.length === 0) {
    throw new Error('A quiz needs at least one question');
  }
  return {
    sessionId: params.sessionId,
    mode: params.mode,
    timeLimitMs: params.timeLimitMs,
    questions: params.questions,
    currentIndex: 0,
    phase: 'question',
    questionStartedAt: params.now,
    elapsedBeforePause: 0,
    answers: [],
    totalScore: 0,
    startedAtIso: params.startedAtIso,
  };
}

export function currentQuestion(state: QuizSessionState): QuizQuestion {
  return state.questions[state.currentIndex];
}

/** Time spent on the current question, frozen while paused. */
export function elapsedMs(state: QuizSessionState, now: number): number {
  if (state.phase === 'paused') {
    return state.elapsedBeforePause;
  }
  return Math.max(0, state.elapsedBeforePause + (now - state.questionStartedAt));
}

export function remainingMs(state: QuizSessionState, now: number): number {
  return Math.max(0, state.timeLimitMs - elapsedMs(state, now));
}

/** The answer recorded for the current question, once it has been answered. */
export function lastAnswer(state: QuizSessionState): QuizAnswer | undefined {
  const answer = state.answers[state.answers.length - 1];
  return answer && answer.questionId === currentQuestion(state).id ? answer : undefined;
}

function record(
  state: QuizSessionState,
  selectedIndex: number | null,
  now: number,
  answeredAtIso: string,
): QuizSessionState {
  const question = currentQuestion(state);
  const elapsed = Math.min(elapsedMs(state, now), state.timeLimitMs);
  const expired = elapsedMs(state, now) >= state.timeLimitMs;
  // Answers arriving at or after the deadline are rejected as timeouts.
  const effectiveIndex = expired ? null : selectedIndex;
  const isCorrect = effectiveIndex !== null && effectiveIndex === question.correctIndex;
  const points = calculatePoints(isCorrect, elapsed, state.timeLimitMs);
  const answer: QuizAnswer = {
    questionId: question.id,
    wordId: question.wordId,
    questionType: question.type,
    prompt: question.prompt,
    selectedIndex: effectiveIndex,
    selectedAnswer: effectiveIndex === null ? null : question.options[effectiveIndex],
    correctAnswer: question.options[question.correctIndex],
    outcome: effectiveIndex === null ? 'timeout' : isCorrect ? 'correct' : 'incorrect',
    responseTimeMs: Math.round(elapsed),
    points,
    answeredAt: answeredAtIso,
  };
  return {
    ...state,
    phase: 'feedback',
    elapsedBeforePause: 0,
    answers: [...state.answers, answer],
    totalScore: state.totalScore + points,
  };
}

/**
 * Records the player's choice. Ignored unless a question is open, which
 * makes repeated taps (double submission) harmless.
 */
export function submitAnswer(
  state: QuizSessionState,
  optionIndex: number,
  now: number,
  answeredAtIso: string,
): QuizSessionState {
  if (state.phase !== 'question' || lastAnswer(state)) {
    return state;
  }
  const question = currentQuestion(state);
  if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= question.options.length) {
    return state;
  }
  return record(state, optionIndex, now, answeredAtIso);
}

/** Closes the question with no answer once its time is up. */
export function expireIfTimedOut(
  state: QuizSessionState,
  now: number,
  answeredAtIso: string,
): QuizSessionState {
  if (state.phase !== 'question' || remainingMs(state, now) > 0) {
    return state;
  }
  return record(state, null, now, answeredAtIso);
}

/** Moves from feedback to the next question, or finishes the quiz. */
export function advance(state: QuizSessionState, now: number): QuizSessionState {
  if (state.phase !== 'feedback') {
    return state;
  }
  if (state.currentIndex >= state.questions.length - 1) {
    return { ...state, phase: 'finished' };
  }
  return {
    ...state,
    currentIndex: state.currentIndex + 1,
    phase: 'question',
    questionStartedAt: now,
    elapsedBeforePause: 0,
  };
}

/** Freezes the timer, e.g. when the app moves to the background. */
export function pause(state: QuizSessionState, now: number): QuizSessionState {
  if (state.phase !== 'question') {
    return state;
  }
  return { ...state, phase: 'paused', elapsedBeforePause: elapsedMs(state, now) };
}

/** Restarts the timer from where it was frozen. */
export function resume(state: QuizSessionState, now: number): QuizSessionState {
  if (state.phase !== 'paused') {
    return state;
  }
  return { ...state, phase: 'question', questionStartedAt: now };
}

export function toResult(state: QuizSessionState, completedAtIso: string): QuizResult {
  return {
    sessionId: state.sessionId,
    mode: state.mode,
    questionCount: state.answers.length,
    correctCount: state.answers.filter(a => a.outcome === 'correct').length,
    totalScore: state.totalScore,
    startedAt: state.startedAtIso,
    completedAt: completedAtIso,
    answers: state.answers,
  };
}
