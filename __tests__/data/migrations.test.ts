import {
  getSchemaVersion,
  LATEST_SCHEMA_VERSION,
  Migration,
  MIGRATIONS,
  runMigrations,
} from '../../src/data/database/migrations';
import { createBetterSqliteDatabase } from '../../src/test-utils/sqliteTestDatabase';

async function tableNames(db: ReturnType<typeof createBetterSqliteDatabase>) {
  const { rows } = await db.execute(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
  );
  return rows.map(r => r.name);
}

describe('runMigrations', () => {
  it('creates the schema on a fresh database', async () => {
    const db = createBetterSqliteDatabase();
    expect(await getSchemaVersion(db)).toBe(0);
    expect(await runMigrations(db)).toBe(LATEST_SCHEMA_VERSION);
    expect(await tableNames(db)).toEqual([
      'deleted_words',
      'quiz_answers',
      'quiz_sessions',
      'sync_meta',
      'words',
    ]);
    const { rows } = await db.execute("SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%'");
    expect(rows.map(r => r.name)).toEqual(
      expect.arrayContaining(['idx_words_normalized_word', 'idx_quiz_answers_session_id']),
    );
    db.close();
  });

  it('is idempotent', async () => {
    const db = createBetterSqliteDatabase();
    await runMigrations(db);
    await runMigrations(db);
    expect(await getSchemaVersion(db)).toBe(LATEST_SCHEMA_VERSION);
    db.close();
  });

  it('applies only pending migrations and keeps existing data', async () => {
    const db = createBetterSqliteDatabase();
    await runMigrations(db);
    await db.execute(
      `INSERT INTO words (id, word, normalized_word, meaning, phonetic, verification_status, created_at, updated_at)
       VALUES ('1', 'cat', 'cat', 'con mèo', NULL, 'unverified', 'a', 'a')`,
    );
    const next: Migration = {
      version: LATEST_SCHEMA_VERSION + 1,
      statements: ['CREATE TABLE extra (id TEXT PRIMARY KEY)'],
    };
    expect(await runMigrations(db, [...MIGRATIONS, next])).toBe(LATEST_SCHEMA_VERSION + 1);
    expect(await tableNames(db)).toContain('extra');
    const { rows } = await db.execute('SELECT word FROM words');
    expect(rows).toEqual([{ word: 'cat' }]);
    db.close();
  });

  it('marks notebooks from before cloud backup as not yet uploaded', async () => {
    const db = createBetterSqliteDatabase();
    await runMigrations(db, MIGRATIONS.slice(0, 1));
    await db.execute(
      `INSERT INTO words (id, word, normalized_word, meaning, phonetic, verification_status, created_at, updated_at)
       VALUES ('1', 'cat', 'cat', 'con mèo', NULL, 'unverified', 'a', 'a')`,
    );
    expect(await runMigrations(db)).toBe(LATEST_SCHEMA_VERSION);
    const { rows } = await db.execute('SELECT word, synced FROM words');
    expect(rows).toEqual([{ word: 'cat', synced: 0 }]);
    db.close();
  });

  it('rolls back a failing migration without bumping the version', async () => {
    const db = createBetterSqliteDatabase();
    await runMigrations(db);
    const broken: Migration = {
      version: LATEST_SCHEMA_VERSION + 1,
      statements: ['CREATE TABLE half_done (id TEXT)', 'THIS IS NOT SQL'],
    };
    await expect(runMigrations(db, [...MIGRATIONS, broken])).rejects.toThrow();
    expect(await getSchemaVersion(db)).toBe(LATEST_SCHEMA_VERSION);
    expect(await tableNames(db)).not.toContain('half_done');
    db.close();
  });

  it('enables foreign keys', async () => {
    const db = createBetterSqliteDatabase();
    await runMigrations(db);
    await expect(
      db.execute(
        `INSERT INTO quiz_answers (id, session_id, word_id, question_index, question_type, prompt,
          selected_answer, correct_answer, is_correct, response_time_ms, points, answered_at)
         VALUES ('a', 'missing-session', NULL, 0, 'en_to_vi', 'p', NULL, 'c', 0, 0, 0, 'now')`,
      ),
    ).rejects.toThrow(/FOREIGN KEY/);
    db.close();
  });
});
