import type { VerificationStatus } from '../../domain/vocabulary/types';
import type { QuestionType, QuizMode } from '../../domain/quiz/types';

/**
 * Wire shapes for the cloud backup. Field names and timestamp formats match
 * the local SQLite columns and the Supabase functions in
 * supabase/migrations, so rows pass through without remapping.
 */
export interface RemoteWord {
  id: string;
  word: string;
  normalized_word: string;
  meaning: string;
  phonetic: string | null;
  verification_status: VerificationStatus;
  created_at: string;
  updated_at: string;
}

export interface RemoteQuizAnswer {
  id: string;
  word_id: string | null;
  question_index: number;
  question_type: QuestionType;
  prompt: string;
  selected_answer: string | null;
  correct_answer: string;
  is_correct: boolean;
  response_time_ms: number;
  points: number;
  answered_at: string;
}

export interface RemoteQuizSession {
  id: string;
  mode: QuizMode;
  question_count: number;
  correct_count: number;
  total_score: number;
  started_at: string;
  completed_at: string;
  answers: RemoteQuizAnswer[];
}

export interface RemoteSnapshot {
  words: RemoteWord[];
  sessions: RemoteQuizSession[];
}

/** One device's backup on the server. Implementations are bound to a device ID. */
export interface SyncApi {
  pushWords(words: RemoteWord[]): Promise<void>;
  deleteWords(ids: string[]): Promise<void>;
  pushQuizSessions(sessions: RemoteQuizSession[]): Promise<void>;
  pull(): Promise<RemoteSnapshot>;
}

export class SyncRequestError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'SyncRequestError';
  }
}
