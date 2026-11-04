import type { SqlDatabase, SqlRow } from '../database/types';
import type { QuizAnswer, QuizMode, QuizResult } from '../../domain/quiz/types';
import { uuidv4 } from '../../shared/utils/uuid';

export interface QuizSessionSummary {
  id: string;
  mode: QuizMode;
  questionCount: number;
  correctCount: number;
  totalScore: number;
  startedAt: string;
  completedAt: string;
}

export interface QuizHistoryRepository {
  saveResult(result: QuizResult): Promise<void>;
  listRecent(limit?: number): Promise<QuizSessionSummary[]>;
  getResult(sessionId: string): Promise<QuizResult | null>;
  /**
   * Saved entries whose most recent answer was wrong or ran out of time, so
   * they leave the list once the player gets them right.
   */
  listMissedWordIds(): Promise<string[]>;
}

function mapSession(row: SqlRow): QuizSessionSummary {
  return {
    id: String(row.id),
    mode: String(row.mode) as QuizMode,
    questionCount: Number(row.question_count),
    correctCount: Number(row.correct_count),
    totalScore: Number(row.total_score),
    startedAt: String(row.started_at),
    completedAt: String(row.completed_at),
  };
}

function mapAnswer(row: SqlRow): QuizAnswer {
  const selected = row.selected_answer == null ? null : String(row.selected_answer);
  const isCorrect = Number(row.is_correct) === 1;
  return {
    questionId: String(row.id),
    wordId: row.word_id == null ? '' : String(row.word_id),
    questionType: String(row.question_type) as QuizAnswer['questionType'],
    prompt: String(row.prompt),
    // The tapped option position is a UI detail and is not persisted.
    selectedIndex: null,
    selectedAnswer: selected,
    correctAnswer: String(row.correct_answer),
    outcome: isCorrect ? 'correct' : selected == null ? 'timeout' : 'incorrect',
    responseTimeMs: Number(row.response_time_ms),
    points: Number(row.points),
    answeredAt: String(row.answered_at),
  };
}

export class SqliteQuizHistoryRepository implements QuizHistoryRepository {
  constructor(private readonly db: SqlDatabase) {}

  async saveResult(result: QuizResult): Promise<void> {
    await this.db.transaction(async tx => {
      await tx.execute(
        `INSERT INTO quiz_sessions
           (id, mode, question_count, correct_count, total_score, started_at, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          result.sessionId,
          result.mode,
          result.questionCount,
          result.correctCount,
          result.totalScore,
          result.startedAt,
          result.completedAt,
        ],
      );
      for (const [index, answer] of result.answers.entries()) {
        // The word may have been deleted mid-quiz; keep the snapshot either way.
        const { rows } = await tx.execute('SELECT 1 AS present FROM words WHERE id = ?', [
          answer.wordId,
        ]);
        await tx.execute(
          `INSERT INTO quiz_answers
             (id, session_id, word_id, question_index, question_type, prompt, selected_answer,
              correct_answer, is_correct, response_time_ms, points, answered_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            uuidv4(),
            result.sessionId,
            rows.length ? answer.wordId : null,
            index,
            answer.questionType,
            answer.prompt,
            answer.selectedAnswer,
            answer.correctAnswer,
            answer.outcome === 'correct' ? 1 : 0,
            Math.round(answer.responseTimeMs),
            answer.points,
            answer.answeredAt,
          ],
        );
      }
    });
  }

  async listRecent(limit = 5): Promise<QuizSessionSummary[]> {
    const { rows } = await this.db.execute(
      `SELECT id, mode, question_count, correct_count, total_score, started_at, completed_at
         FROM quiz_sessions ORDER BY completed_at DESC LIMIT ?`,
      [limit],
    );
    return rows.map(mapSession);
  }

  async listMissedWordIds(): Promise<string[]> {
    // Deleted words have word_id NULL; the join also skips any stale id.
    const { rows } = await this.db.execute(
      `SELECT a.word_id AS word_id
         FROM quiz_answers a
         JOIN words w ON w.id = a.word_id
        WHERE a.is_correct = 0
          AND NOT EXISTS (
            SELECT 1 FROM quiz_answers later
             WHERE later.word_id = a.word_id
               AND (later.answered_at > a.answered_at
                    OR (later.answered_at = a.answered_at AND later.id > a.id)))`,
    );
    return [...new Set(rows.map(r => String(r.word_id)))];
  }

  async getResult(sessionId: string): Promise<QuizResult | null> {
    const session = await this.db.execute(
      `SELECT id, mode, question_count, correct_count, total_score, started_at, completed_at
         FROM quiz_sessions WHERE id = ?`,
      [sessionId],
    );
    if (!session.rows.length) {
      return null;
    }
    const summary = mapSession(session.rows[0]);
    const answers = await this.db.execute(
      `SELECT id, word_id, question_type, prompt, selected_answer, correct_answer, is_correct,
              response_time_ms, points, answered_at
         FROM quiz_answers WHERE session_id = ? ORDER BY question_index ASC`,
      [sessionId],
    );
    return {
      sessionId: summary.id,
      mode: summary.mode,
      questionCount: summary.questionCount,
      correctCount: summary.correctCount,
      totalScore: summary.totalScore,
      startedAt: summary.startedAt,
      completedAt: summary.completedAt,
      answers: answers.rows.map(mapAnswer),
    };
  }
}
