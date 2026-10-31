import type { SqlDatabase, SqlExecutor, SqlRow } from '../database/types';
import type { VerificationStatus } from '../../domain/vocabulary/types';
import { parsePartOfSpeech } from '../../domain/vocabulary/partOfSpeech';
import { normalizeMeaning, normalizeWord } from '../../domain/vocabulary/validation';
import type { QuestionType, QuizMode } from '../../domain/quiz/types';
import type { RemoteQuizSession, RemoteSnapshot, RemoteWord, SyncApi } from './types';

/** Rows per request, so a long-offline device never sends one huge body. */
const BATCH_SIZE = 200;

const WORD_COLUMNS =
  'id, word, normalized_word, meaning, part_of_speech, phonetic, verification_status, created_at, updated_at';
const SESSION_COLUMNS =
  'id, mode, question_count, correct_count, total_score, started_at, completed_at';
const ANSWER_COLUMNS = `id, word_id, question_index, question_type, prompt, selected_answer,
  correct_answer, is_correct, response_time_ms, points, answered_at`;

function chunk<T>(items: T[]): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += BATCH_SIZE) {
    chunks.push(items.slice(i, i + BATCH_SIZE));
  }
  return chunks;
}

function placeholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(', ');
}

function toRemoteWord(row: SqlRow): RemoteWord {
  return {
    id: String(row.id),
    word: String(row.word),
    normalized_word: String(row.normalized_word),
    meaning: String(row.meaning),
    part_of_speech: parsePartOfSpeech(row.part_of_speech),
    phonetic: row.phonetic == null ? null : String(row.phonetic),
    verification_status: String(row.verification_status) as VerificationStatus,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export interface SyncReport {
  pushedWords: number;
  deletedWords: number;
  pushedSessions: number;
  /** Words added or updated locally from the server. */
  pulledWords: number;
  pulledSessions: number;
}

/**
 * Keeps the local SQLite notebook and its cloud backup in step.
 *
 * The device stays the source of truth: local edits are pushed and win over
 * older server copies; the server fills in whatever the device lacks, which
 * is how a reinstalled app gets its words and quiz history back.
 */
export class SyncEngine {
  constructor(
    private readonly db: SqlDatabase,
    private readonly api: SyncApi,
  ) {}

  /** Rows and deletions the server has not confirmed yet. */
  async pendingChangeCount(): Promise<number> {
    const { rows } = await this.db.execute(
      `SELECT (SELECT COUNT(*) FROM words WHERE synced = 0)
            + (SELECT COUNT(*) FROM quiz_sessions WHERE synced = 0)
            + (SELECT COUNT(*) FROM deleted_words) AS pending`,
    );
    return Number(rows[0]?.pending ?? 0);
  }

  /**
   * Forgets what was uploaded, for when the backup account changes: every
   * row goes up again and deletions meant for the old account are dropped.
   */
  async resetSyncState(): Promise<void> {
    await this.db.transaction(async tx => {
      await tx.execute('UPDATE words SET synced = 0');
      await tx.execute('UPDATE quiz_sessions SET synced = 0');
      await tx.execute('DELETE FROM deleted_words');
    });
  }

  /** Uploads local changes, then merges the server copy back in. */
  async sync(): Promise<SyncReport> {
    const pushed = await this.push();
    const pulled = await this.pull();
    return { ...pushed, ...pulled };
  }

  async push(): Promise<Pick<SyncReport, 'pushedWords' | 'deletedWords' | 'pushedSessions'>> {
    return {
      deletedWords: await this.pushDeletions(),
      pushedWords: await this.pushWords(),
      pushedSessions: await this.pushSessions(),
    };
  }

  async pull(): Promise<Pick<SyncReport, 'pulledWords' | 'pulledSessions'>> {
    const snapshot = await this.api.pull();
    return this.db.transaction(async tx => ({
      pulledWords: await this.mergeWords(tx, snapshot),
      pulledSessions: await this.mergeSessions(tx, snapshot),
    }));
  }

  private async pushDeletions(): Promise<number> {
    const { rows } = await this.db.execute('SELECT id FROM deleted_words');
    const ids = rows.map(r => String(r.id));
    for (const batch of chunk(ids)) {
      await this.api.deleteWords(batch);
      await this.db.execute(
        `DELETE FROM deleted_words WHERE id IN (${placeholders(batch.length)})`,
        batch,
      );
    }
    return ids.length;
  }

  private async pushWords(): Promise<number> {
    const { rows } = await this.db.execute(`SELECT ${WORD_COLUMNS} FROM words WHERE synced = 0`);
    const words = rows.map(toRemoteWord);
    for (const batch of chunk(words)) {
      await this.api.pushWords(batch);
      // A word edited while the request was in flight keeps its newer
      // updated_at, stays unsynced and goes up next time.
      for (const word of batch) {
        await this.db.execute('UPDATE words SET synced = 1 WHERE id = ? AND updated_at = ?', [
          word.id,
          word.updated_at,
        ]);
      }
    }
    return words.length;
  }

  private async pushSessions(): Promise<number> {
    const { rows } = await this.db.execute(
      `SELECT ${SESSION_COLUMNS} FROM quiz_sessions WHERE synced = 0`,
    );
    const sessions: RemoteQuizSession[] = [];
    for (const row of rows) {
      const answers = await this.db.execute(
        `SELECT ${ANSWER_COLUMNS} FROM quiz_answers WHERE session_id = ? ORDER BY question_index`,
        [String(row.id)],
      );
      sessions.push({
        id: String(row.id),
        mode: String(row.mode) as QuizMode,
        question_count: Number(row.question_count),
        correct_count: Number(row.correct_count),
        total_score: Number(row.total_score),
        started_at: String(row.started_at),
        completed_at: String(row.completed_at),
        answers: answers.rows.map(a => ({
          id: String(a.id),
          word_id: a.word_id == null ? null : String(a.word_id),
          question_index: Number(a.question_index),
          question_type: String(a.question_type) as QuestionType,
          prompt: String(a.prompt),
          selected_answer: a.selected_answer == null ? null : String(a.selected_answer),
          correct_answer: String(a.correct_answer),
          is_correct: Number(a.is_correct) === 1,
          response_time_ms: Number(a.response_time_ms),
          points: Number(a.points),
          answered_at: String(a.answered_at),
        })),
      });
    }
    for (const batch of chunk(sessions)) {
      await this.api.pushQuizSessions(batch);
      await this.db.execute(
        `UPDATE quiz_sessions SET synced = 1 WHERE id IN (${placeholders(batch.length)})`,
        batch.map(s => s.id),
      );
    }
    return sessions.length;
  }

  private async mergeWords(tx: SqlExecutor, snapshot: RemoteSnapshot): Promise<number> {
    const local = new Map<string, { updatedAt: string; synced: boolean }>();
    for (const row of (await tx.execute('SELECT id, updated_at, synced FROM words')).rows) {
      local.set(String(row.id), {
        updatedAt: String(row.updated_at),
        synced: Number(row.synced) === 1,
      });
    }
    const pendingDeletes = new Set(
      (await tx.execute('SELECT id FROM deleted_words')).rows.map(r => String(r.id)),
    );
    // Words the backed-up quiz history points at; those are never dropped.
    const inHistory = new Set(
      snapshot.sessions.flatMap(s => s.answers.map(a => a.word_id).filter(id => id != null)),
    );
    const remoteIds = new Set<string>();
    let changed = 0;

    for (const remote of snapshot.words) {
      remoteIds.add(remote.id);
      if (pendingDeletes.has(remote.id)) {
        continue;
      }
      // Keys are recomputed here rather than trusted, so they always match
      // this version's normalization.
      const partOfSpeech = parsePartOfSpeech(remote.part_of_speech);
      const normalizedWord = normalizeWord(remote.word);
      const normalizedMeaning = normalizeMeaning(remote.meaning);
      const values = [
        remote.word,
        normalizedWord,
        remote.meaning,
        normalizedMeaning,
        partOfSpeech,
        remote.phonetic,
        remote.verification_status,
        remote.created_at,
        remote.updated_at,
      ];
      const mine = local.get(remote.id);
      if (mine) {
        // Unsynced local edits win; they are pushed on the next sync.
        if (mine.synced && remote.updated_at > mine.updatedAt) {
          await tx.execute(
            `UPDATE words SET word = ?, normalized_word = ?, meaning = ?, normalized_meaning = ?,
               part_of_speech = ?, phonetic = ?, verification_status = ?, created_at = ?,
               updated_at = ?, synced = 1
             WHERE id = ?`,
            [...values, remote.id],
          );
          changed++;
        }
        continue;
      }
      if (!inHistory.has(remote.id)) {
        const twins = await tx.execute(
          `SELECT id FROM words
            WHERE normalized_word = ? AND normalized_meaning = ? AND part_of_speech IS ?`,
          [normalizedWord, normalizedMeaning, partOfSpeech],
        );
        if (twins.rows.some(r => local.has(String(r.id)))) {
          // The same entry (word, word class and meaning) was added again
          // locally before the restore finished, and no quiz history needs the
          // server's copy: keep the local entry and drop that copy. Anything
          // that differs, even only in word class, is kept as its own entry.
          await tx.execute('INSERT OR REPLACE INTO deleted_words (id, deleted_at) VALUES (?, ?)', [
            remote.id,
            new Date().toISOString(),
          ]);
          continue;
        }
      }
      await tx.execute(
        `INSERT INTO words (id, word, normalized_word, meaning, normalized_meaning, part_of_speech,
           phonetic, verification_status, created_at, updated_at, synced)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [remote.id, ...values],
      );
      changed++;
    }

    // Uploaded words the server no longer has (e.g. its data was reset) go up again.
    for (const [id, mine] of local) {
      if (mine.synced && !remoteIds.has(id)) {
        await tx.execute('UPDATE words SET synced = 0 WHERE id = ?', [id]);
      }
    }
    return changed;
  }

  private async mergeSessions(tx: SqlExecutor, snapshot: RemoteSnapshot): Promise<number> {
    const local = new Map<string, boolean>();
    for (const row of (await tx.execute('SELECT id, synced FROM quiz_sessions')).rows) {
      local.set(String(row.id), Number(row.synced) === 1);
    }
    const wordIds = new Set(
      (await tx.execute('SELECT id FROM words')).rows.map(r => String(r.id)),
    );
    const remoteIds = new Set<string>();
    let added = 0;

    for (const session of snapshot.sessions) {
      remoteIds.add(session.id);
      if (local.has(session.id)) {
        continue;
      }
      await tx.execute(
        `INSERT INTO quiz_sessions (${SESSION_COLUMNS}, synced) VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
        [
          session.id,
          session.mode,
          session.question_count,
          session.correct_count,
          session.total_score,
          session.started_at,
          session.completed_at,
        ],
      );
      for (const answer of session.answers) {
        await tx.execute(
          `INSERT OR IGNORE INTO quiz_answers (${ANSWER_COLUMNS}, session_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            answer.id,
            // History outlives deleted words, as it does locally.
            answer.word_id && wordIds.has(answer.word_id) ? answer.word_id : null,
            answer.question_index,
            answer.question_type,
            answer.prompt,
            answer.selected_answer,
            answer.correct_answer,
            answer.is_correct ? 1 : 0,
            answer.response_time_ms,
            answer.points,
            answer.answered_at,
            session.id,
          ],
        );
      }
      added++;
    }

    for (const [id, synced] of local) {
      if (synced && !remoteIds.has(id)) {
        await tx.execute('UPDATE quiz_sessions SET synced = 0 WHERE id = ?', [id]);
      }
    }
    return added;
  }
}
