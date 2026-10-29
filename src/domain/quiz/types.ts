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
}

export interface QuizConfig {
  mode: QuizMode;
  /** Upper bound; fewer questions are generated when vocabulary is short. */
  questionCount: number;
  optionCount: number;
  timeLimitMs: number;
}

export const DEFAULT_QUIZ_CONFIG: Omit<QuizConfig, 'mode'> = {
  questionCount: 10,
  optionCount: 4,
  timeLimitMs: 15_000,
};

export interface QuizQuestion {
  id: string;
  wordId: string;
  type: QuestionType;
  /** English word (en_to_vi) or Vietnamese meaning (vi_to_en). */
  prompt: string;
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
