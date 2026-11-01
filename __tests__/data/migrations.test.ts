import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  getSchemaVersion,
  LATEST_SCHEMA_VERSION,
  Migration,
  MIGRATIONS,
  runMigrations,
} from '../../src/data/database/migrations';
import { createBetterSqliteDatabase } from '../../src/test-utils/sqliteTestDatabase';
import { SqliteVocabularyRepository } from '../../src/data/repositories/VocabularyRepository';
import { SqliteQuizHistoryRepository } from '../../src/data/repositories/QuizHistoryRepository';
import { DuplicateWordError } from '../../src/domain/vocabulary/types';
import { normalizeMeaning } from '../../src/domain/vocabulary/validation';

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
      'imports',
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

describe('upgrading a V1.1 notebook (schema 3) to multiple meanings (schema 4)', () => {
  /** A schema-3 database as V1.1 left it: words, quiz history, sync state. */
  async function v3Notebook() {
    const db = createBetterSqliteDatabase();
    await runMigrations(db, MIGRATIONS.slice(0, 3));
    const insertWord = `INSERT INTO words (id, word, normalized_word, meaning, phonetic,
        verification_status, created_at, updated_at, synced) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`;
    await db.execute(insertWord, ['w1', 'House', 'house', 'Ngôi Nhà', '/haʊs/', 'dictionary_match', '2026-10-01T00:00:00.000Z', '2026-10-02T00:00:00.000Z', 1]);
    await db.execute(insertWord, ['w2', 'peace', 'peace', 'hoà bình', null, 'unverified', '2026-10-03T00:00:00.000Z', '2026-10-03T00:00:00.000Z', 0]);
    await db.execute(insertWord, ['w3', 'run', 'run', 'chạy'.normalize('NFD'), null, 'word_found', '2026-10-04T00:00:00.000Z', '2026-10-04T00:00:00.000Z', 1]);
    await db.execute(
      `INSERT INTO quiz_sessions (id, mode, question_count, correct_count, total_score, started_at, completed_at, synced)
       VALUES ('s1', 'en_to_vi', 1, 1, 900, '2026-10-05T00:00:00.000Z', '2026-10-05T00:01:00.000Z', 1)`,
    );
    await db.execute(
      `INSERT INTO quiz_answers (id, session_id, word_id, question_index, question_type, prompt,
         selected_answer, correct_answer, is_correct, response_time_ms, points, answered_at)
       VALUES ('a1', 's1', 'w1', 0, 'en_to_vi', 'House', 'Ngôi Nhà', 'Ngôi Nhà', 1, 3000, 900, '2026-10-05T00:00:10.000Z')`,
    );
    await db.execute("INSERT INTO deleted_words (id, deleted_at) VALUES ('gone', '2026-10-06T00:00:00.000Z')");
    await db.execute("INSERT INTO sync_meta (key, value) VALUES ('owner', 'user-1')");
    return db;
  }

  const snapshot = async (db: ReturnType<typeof createBetterSqliteDatabase>) => ({
    words: (await db.execute(
      `SELECT id, word, meaning, phonetic, verification_status, created_at, updated_at, synced
         FROM words ORDER BY id`,
    )).rows,
    sessions: (await db.execute('SELECT * FROM quiz_sessions')).rows,
    answers: (await db.execute('SELECT * FROM quiz_answers')).rows,
    deleted: (await db.execute('SELECT * FROM deleted_words')).rows,
    meta: (await db.execute('SELECT * FROM sync_meta')).rows,
  });

  it('keeps every row and value, leaving old words unclassified', async () => {
    const db = await v3Notebook();
    expect(await getSchemaVersion(db)).toBe(3);
    const before = await snapshot(db);

    expect(await runMigrations(db)).toBe(LATEST_SCHEMA_VERSION);
    expect(await snapshot(db)).toEqual(before);
    const { rows } = await db.execute('SELECT part_of_speech FROM words');
    expect(rows).toEqual([{ part_of_speech: null }, { part_of_speech: null }, { part_of_speech: null }]);
    db.close();
  });

  it('fills in the comparison keys with the app’s own normalization', async () => {
    const db = await v3Notebook();
    await runMigrations(db);
    const { rows } = await db.execute(
      'SELECT id, normalized_word, normalized_meaning FROM words ORDER BY id',
    );
    expect(rows).toEqual([
      { id: 'w1', normalized_word: 'house', normalized_meaning: normalizeMeaning('ngôi nhà') },
      { id: 'w2', normalized_word: 'peace', normalized_meaning: normalizeMeaning('hòa bình') },
      { id: 'w3', normalized_word: 'run', normalized_meaning: normalizeMeaning('chạy') },
    ]);
    db.close();
  });

  it('lets old words take more meanings while still catching duplicates of them', async () => {
    const db = await v3Notebook();
    await runMigrations(db);
    const repo = new SqliteVocabularyRepository(db);
    await expect(
      repo.add({ word: 'house', meaning: 'nhà ở', partOfSpeech: 'noun', verificationStatus: 'unverified' }),
    ).resolves.toBeTruthy();
    await expect(
      repo.add({ word: 'HOUSE', meaning: 'ngôi nhà', verificationStatus: 'unverified' }),
    ).rejects.toBeInstanceOf(DuplicateWordError);
    await expect(
      repo.add({ word: 'peace', meaning: 'hòa bình', verificationStatus: 'unverified' }),
    ).rejects.toBeInstanceOf(DuplicateWordError);
    await expect(
      repo.add({ word: 'run', meaning: 'chạy', partOfSpeech: 'verb', verificationStatus: 'unverified' }),
    ).rejects.toMatchObject({ name: 'SimilarEntryError', kind: 'unclassified' });
    expect(await repo.getById('w1')).toMatchObject({ partOfSpeech: null, phonetic: '/haʊs/' });
    db.close();
  });

  it('keeps quiz history readable and linked to its words', async () => {
    const db = await v3Notebook();
    await runMigrations(db);
    expect(await new SqliteQuizHistoryRepository(db).getResult('s1')).toMatchObject({
      totalScore: 900,
      answers: [{ wordId: 'w1', prompt: 'House', correctAnswer: 'Ngôi Nhà' }],
    });
    db.close();
  });

  it('rolls back completely if the upgrade fails half-way', async () => {
    const db = await v3Notebook();
    const before = await snapshot(db);
    const failing: Migration = {
      ...MIGRATIONS[3],
      up: async tx => {
        await MIGRATIONS[3].up!(tx);
        throw new Error('disk full');
      },
    };
    await expect(runMigrations(db, [...MIGRATIONS.slice(0, 3), failing])).rejects.toThrow('disk full');
    expect(await getSchemaVersion(db)).toBe(3);
    expect(await snapshot(db)).toEqual(before);
    const columns = (await db.execute('PRAGMA table_info(words)')).rows.map(c => c.name);
    expect(columns).not.toContain('part_of_speech');
    // The next launch retries and succeeds.
    expect(await runMigrations(db)).toBe(LATEST_SCHEMA_VERSION);
    expect(await snapshot(db)).toEqual(before);
    db.close();
  });

  it('survives a database closed and reopened from disk', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vocanote-v4-'));
    const file = path.join(dir, 'vocanote.sqlite');
    try {
      const v3 = createBetterSqliteDatabase(file);
      await runMigrations(v3, MIGRATIONS.slice(0, 3));
      await v3.execute(
        `INSERT INTO words (id, word, normalized_word, meaning, phonetic, verification_status, created_at, updated_at)
         VALUES ('w1', 'cat', 'cat', 'con mèo', NULL, 'unverified', 'a', 'a')`,
      );
      v3.close();

      const upgraded = createBetterSqliteDatabase(file);
      expect(await runMigrations(upgraded)).toBe(LATEST_SCHEMA_VERSION);
      expect(await new SqliteVocabularyRepository(upgraded).list()).toEqual([
        expect.objectContaining({ id: 'w1', word: 'cat', meaning: 'con mèo', partOfSpeech: null }),
      ]);
      upgraded.close();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
