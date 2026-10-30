import type { SqlDatabase } from './types';

export interface Migration {
  version: number;
  statements: string[];
}

/**
 * Ordered schema migrations. Never edit a shipped migration; append a new one.
 *
 * Quiz history keeps a snapshot of each question (prompt and answers), so it
 * stays readable after a word is edited or deleted. Deleting a word only
 * clears quiz_answers.word_id (ON DELETE SET NULL).
 */
export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    statements: [
      `CREATE TABLE words (
        id TEXT PRIMARY KEY NOT NULL,
        word TEXT NOT NULL,
        normalized_word TEXT NOT NULL,
        meaning TEXT NOT NULL,
        phonetic TEXT,
        verification_status TEXT NOT NULL
          CHECK (verification_status IN ('dictionary_match', 'word_found', 'unverified')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      'CREATE UNIQUE INDEX idx_words_normalized_word ON words (normalized_word)',
      'CREATE INDEX idx_words_created_at ON words (created_at)',
      `CREATE TABLE quiz_sessions (
        id TEXT PRIMARY KEY NOT NULL,
        mode TEXT NOT NULL CHECK (mode IN ('en_to_vi', 'vi_to_en', 'mixed')),
        question_count INTEGER NOT NULL,
        correct_count INTEGER NOT NULL,
        total_score INTEGER NOT NULL,
        started_at TEXT NOT NULL,
        completed_at TEXT NOT NULL
      )`,
      'CREATE INDEX idx_quiz_sessions_completed_at ON quiz_sessions (completed_at)',
      `CREATE TABLE quiz_answers (
        id TEXT PRIMARY KEY NOT NULL,
        session_id TEXT NOT NULL REFERENCES quiz_sessions (id) ON DELETE CASCADE,
        word_id TEXT REFERENCES words (id) ON DELETE SET NULL,
        question_index INTEGER NOT NULL,
        question_type TEXT NOT NULL CHECK (question_type IN ('en_to_vi', 'vi_to_en')),
        prompt TEXT NOT NULL,
        selected_answer TEXT,
        correct_answer TEXT NOT NULL,
        is_correct INTEGER NOT NULL CHECK (is_correct IN (0, 1)),
        response_time_ms INTEGER NOT NULL,
        points INTEGER NOT NULL,
        answered_at TEXT NOT NULL
      )`,
      'CREATE INDEX idx_quiz_answers_session_id ON quiz_answers (session_id)',
      'CREATE INDEX idx_quiz_answers_word_id ON quiz_answers (word_id)',
    ],
  },
  {
    // Cloud backup: `synced = 0` marks rows not yet uploaded (everything that
    // existed before this migration included); deleted_words remembers
    // deletions until the server has applied them.
    version: 2,
    statements: [
      'ALTER TABLE words ADD COLUMN synced INTEGER NOT NULL DEFAULT 0',
      'ALTER TABLE quiz_sessions ADD COLUMN synced INTEGER NOT NULL DEFAULT 0',
      `CREATE TABLE deleted_words (
        id TEXT PRIMARY KEY NOT NULL,
        deleted_at TEXT NOT NULL
      )`,
    ],
  },
  {
    // Cloud backup state: the anonymous Supabase session, which account the
    // synced flags refer to, the recovery code and the last successful sync.
    version: 3,
    statements: [
      `CREATE TABLE sync_meta (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL
      )`,
    ],
  },
];

export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

export async function getSchemaVersion(db: SqlDatabase): Promise<number> {
  const { rows } = await db.execute('PRAGMA user_version');
  return Number(rows[0]?.user_version ?? 0);
}

/** Applies pending migrations, each in its own transaction. Idempotent. */
export async function runMigrations(
  db: SqlDatabase,
  migrations: Migration[] = MIGRATIONS,
): Promise<number> {
  await db.execute('PRAGMA foreign_keys = ON');
  let current = await getSchemaVersion(db);
  for (const migration of migrations) {
    if (migration.version <= current) {
      continue;
    }
    await db.transaction(async tx => {
      for (const statement of migration.statements) {
        await tx.execute(statement);
      }
      // PRAGMA values cannot be bound; version is a trusted integer.
      await tx.execute(`PRAGMA user_version = ${Math.trunc(migration.version)}`);
    });
    current = migration.version;
  }
  return current;
}
