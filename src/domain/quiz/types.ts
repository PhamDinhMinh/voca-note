import type { PartOfSpeech } from '../vocabulary/partOfSpeech';

/**
 * Storage-agnostic quiz models. Nothing here knows about SQLite or React, so
 * the same shapes can later be produced by a multiplayer server.
 */

export type QuestionType = 'en_to_vi' | 'vi_to_en';
export type QuizMode = QuestionType | 'mixed';

/** Minimal vocabulary shape the quiz engine needs. */
export interface QuizVocabularyItem {
  id: string;
  word: string;
  meaning: string;
  partOfSpeech?: PartOfSpeech | null;
}

export interface QuizConfig {
  mode: QuizMode;
  /** Upper bound; fewer questions are generated when vocabulary is short. */
  questionCount: number;
  optionCount: number;
  timeLimitMs: number;
  /**
   * Ask only about these entries (ids of the items). Wrong answers still come
   * from every item, and every item still decides what counts as correct.
   * Unset asks about any item.
   */
  targetIds?: readonly string[];
}

export const DEFAULT_QUIZ_CONFIG: Omit<QuizConfig, 'mode'> = {
  questionCount: 10,
  optionCount: 4,
  timeLimitMs: 15_000,
};

/** Round lengths offered as one-tap choices; players can also type their own. */
export const QUESTION_COUNT_PRESETS = [10, 20] as const;
export const MIN_QUESTION_COUNT = 1;
export const MAX_QUESTION_COUNT = 100;

/**
 * Parses a typed round length. Returns null unless it is a whole number within
 * MIN_QUESTION_COUNT..MAX_QUESTION_COUNT.
 */
export function parseQuestionCount(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const value = Number(trimmed);
  return value >= MIN_QUESTION_COUNT && value <= MAX_QUESTION_COUNT ? value : null;
}

export interface QuizQuestion {
  id: string;
  wordId: string;
  type: QuestionType;
  /** English word (en_to_vi) or Vietnamese meaning (vi_to_en). */
  prompt: string;
  /** Word class of the target, shown with the prompt as context; null if unclassified. */
  partOfSpeech?: PartOfSpeech | null;
  options: string[];
  correctIndex: number;
}

export type AnswerOutcome = 'correct' | 'incorrect' | 'timeout';

export interface QuizAnswer {
  questionId: string;
  wordId: string;
  questionType: QuestionType;
  prompt: string;
  /** null when the timer ran out. */
  selectedIndex: number | null;
  selectedAnswer: string | null;
  correctAnswer: string;
  outcome: AnswerOutcome;
  responseTimeMs: number;
  points: number;
  answeredAt: string;
}

/** A finished quiz, ready to persist and display. Plain JSON-serialisable data. */
export interface QuizResult {
  sessionId: string;
  mode: QuizMode;
  questionCount: number;
  correctCount: number;
  totalScore: number;
  startedAt: string;
  completedAt: string;
  answers: QuizAnswer[];
}

export type QuizGenerationResult =
  | { ok: true; questions: QuizQuestion[] }
  | {
      ok: false;
      reason: 'insufficient_vocabulary';
      /** Words with distinct meanings currently available. */
      available: number;
      /** Words with distinct meanings needed to build a valid question. */
      required: number;
    };
