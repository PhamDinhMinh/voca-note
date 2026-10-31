// V1.1 code, copied verbatim from commit 4c39bae except for import paths, so tests
// can run the shipped app's sync logic against today's server functions.
import type { VerificationStatus } from './types';
import type { QuestionType, QuizMode } from '../../../src/domain/quiz/types';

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

/** The signed-in account's backup on the server. */
export interface SyncApi {
  pushWords(words: RemoteWord[]): Promise<void>;
  deleteWords(ids: string[]): Promise<void>;
  pushQuizSessions(sessions: RemoteQuizSession[]): Promise<void>;
  pull(): Promise<RemoteSnapshot>;
}

export type RedeemResult =
  | { status: 'restored'; words: number; sessions: number }
  | { status: 'invalid_code' }
  | { status: 'rate_limited' };

/** Recovery codes link a backup to a new install. */
export interface RecoveryApi {
  /** Issues a new code for the signed-in account, replacing the old one. */
  createRecoveryCode(): Promise<string>;
  /** Moves the backup that owns `code` into the signed-in account. */
  redeemRecoveryCode(code: string): Promise<RedeemResult>;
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

/**
 * The recovery code was used on another install, which now owns this backup.
 * This install can no longer read or write it.
 */
export class AccountTransferredError extends SyncRequestError {
  constructor() {
    super('Backup moved to another install', 400);
    this.name = 'AccountTransferredError';
  }
}
