import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import {
  advance,
  createQuizSession,
  expireIfTimedOut,
  pause,
  QuizSessionState,
  remainingMs,
  resume,
  submitAnswer,
  toResult,
} from '../../../domain/quiz/quizSession';
import type { QuizMode, QuizQuestion, QuizResult } from '../../../domain/quiz/types';
import { uuidv4 } from '../../../shared/utils/uuid';

/** How long answer feedback stays on screen before the next question. */
export const FEEDBACK_MS = 1600;
const TICK_MS = 100;

function isAway(appState: string | null | undefined): boolean {
  return appState === 'background' || appState === 'inactive';
}

/** Monotonic clock; immune to the user changing the device time mid-quiz. */
export function monotonicNow(): number {
  const perf = (globalThis as { performance?: { now?: () => number } }).performance;
  return perf?.now ? perf.now() : Date.now();
}

export interface UseQuizGameParams {
  mode: QuizMode;
  questions: QuizQuestion[];
  timeLimitMs: number;
  onFinished: (result: QuizResult) => void;
}

export function useQuizGame({ mode, questions, timeLimitMs, onFinished }: UseQuizGameParams) {
  const [state, setState] = useState<QuizSessionState>(() =>
    createQuizSession({
      sessionId: uuidv4(),
      mode,
      questions,
      timeLimitMs,
      now: monotonicNow(),
      startedAtIso: new Date().toISOString(),
    }),
  );
  const [now, setNow] = useState(monotonicNow);
  // Mirror of `state` for synchronous reads, so two taps in the same frame
  // both see the first answer and the second is ignored.
  const stateRef = useRef(state);
  const finishedRef = useRef(false);
  const onFinishedRef = useRef(onFinished);
  onFinishedRef.current = onFinished;

  const commit = useCallback((next: QuizSessionState) => {
    if (next !== stateRef.current) {
      stateRef.current = next;
      setState(next);
    }
  }, []);

  // Timer tick: refreshes the countdown and closes expired questions.
  useEffect(() => {
    if (state.phase !== 'question') {
      return;
    }
    const id = setInterval(() => {
      const t = monotonicNow();
      setNow(t);
      commit(expireIfTimedOut(stateRef.current, t, new Date().toISOString()));
    }, TICK_MS);
    return () => clearInterval(id);
  }, [state.phase, state.currentIndex, commit]);

  // After feedback, move on (or finish).
  useEffect(() => {
    if (state.phase !== 'feedback') {
      return;
    }
    const id = setTimeout(() => {
      const t = monotonicNow();
      setNow(t);
      const next = advance(stateRef.current, t);
      // If the app was left during feedback, open the next question paused.
      commit(isAway(AppState.currentState) ? pause(next, t) : next);
    }, FEEDBACK_MS);
    return () => clearTimeout(id);
  }, [state.phase, state.currentIndex, commit]);

  useEffect(() => {
    if (state.phase === 'finished' && !finishedRef.current) {
      finishedRef.current = true;
      onFinishedRef.current(toResult(state, new Date().toISOString()));
    }
  }, [state]);

  // Leaving the app freezes the timer; the player resumes explicitly.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', next => {
      if (isAway(next)) {
        commit(pause(stateRef.current, monotonicNow()));
      }
    });
    return () => subscription.remove();
  }, [commit]);

  const answer = useCallback(
    (optionIndex: number) => {
      const t = monotonicNow();
      setNow(t);
      commit(submitAnswer(stateRef.current, optionIndex, t, new Date().toISOString()));
    },
    [commit],
  );

  const pauseGame = useCallback(() => commit(pause(stateRef.current, monotonicNow())), [commit]);

  const resumeGame = useCallback(() => {
    const t = monotonicNow();
    setNow(t);
    commit(resume(stateRef.current, t));
  }, [commit]);

  return {
    state,
    remainingMs: remainingMs(state, now),
    answer,
    pause: pauseGame,
    resume: resumeGame,
  };
}
