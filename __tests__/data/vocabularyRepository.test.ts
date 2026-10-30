import fs from 'fs';
import os from 'os';
import path from 'path';
import { SqliteVocabularyRepository } from '../../src/data/repositories/VocabularyRepository';
import {
  DuplicateWordError,
  VocabularyNotFoundError,
  VocabularyValidationError,
} from '../../src/domain/vocabulary/types';
import type { SqlDatabase } from '../../src/data/database/types';
import { createMigratedTestDatabase } from '../../src/test-utils/sqliteTestDatabase';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('SqliteVocabularyRepository', () => {
  let db: SqlDatabase;
  let repo: SqliteVocabularyRepository;
  let tick = 0;

  beforeEach(async () => {
    db = await createMigratedTestDatabase();
    tick = 0;
    repo = new SqliteVocabularyRepository(db, () => new Date(Date.UTC(2026, 9, 29, 0, 0, tick++)));
  });

  afterEach(() => db.close());

  it('adds a valid word with a UUID and timestamps', async () => {
    const saved = await repo.add({
      word: '  Resilient ',
      meaning: ' kiên cường ',
      phonetic: '/rɪˈzɪl.jənt/',
      verificationStatus: 'dictionary_match',
    });
    expect(saved).toMatchObject({
      word: 'Resilient',
      normalizedWord: 'resilient',
      meaning: 'kiên cường',
      phonetic: '/rɪˈzɪl.jənt/',
      verificationStatus: 'dictionary_match',
    });
    expect(saved.id).toMatch(UUID_V4);
    expect(await repo.getById(saved.id)).toEqual(saved);
  });

  it('rejects an empty word or meaning', async () => {
    await expect(
      repo.add({ word: '   ', meaning: 'x', verificationStatus: 'unverified' }),
    ).rejects.toBeInstanceOf(VocabularyValidationError);
    await expect(
      repo.add({ word: 'house', meaning: '  ', verificationStatus: 'unverified' }),
    ).rejects.toMatchObject({ field: 'meaning' });
    expect(await repo.list()).toEqual([]);
  });

  it('detects duplicates case- and whitespace-insensitively', async () => {
    const first = await repo.add({ word: 'Ice cream', meaning: 'kem', verificationStatus: 'unverified' });
    await expect(
      repo.add({ word: ' ICE   CREAM ', meaning: 'kem que', verificationStatus: 'unverified' }),
    ).rejects.toMatchObject({ name: 'DuplicateWordError', existingId: first.id });
    expect(await repo.list()).toHaveLength(1);
  });

  it('enforces uniqueness at the database level too', async () => {
    await repo.add({ word: 'house', meaning: 'nhà', verificationStatus: 'unverified' });
    await expect(
      db.execute(
        `INSERT INTO words (id, word, normalized_word, meaning, phonetic, verification_status, created_at, updated_at)
         VALUES ('x', 'House', 'house', 'nhà', NULL, 'unverified', 'now', 'now')`,
      ),
    ).rejects.toThrow(/UNIQUE/);
  });

  it('lists newest first and finds by word', async () => {
    await repo.add({ word: 'apple', meaning: 'quả táo', verificationStatus: 'unverified' });
    await repo.add({ word: 'bridge', meaning: 'cây cầu', verificationStatus: 'unverified' });
    expect((await repo.list()).map(w => w.word)).toEqual(['bridge', 'apple']);
    expect((await repo.findByWord('APPLE'))?.meaning).toBe('quả táo');
    expect(await repo.findByWord('missing')).toBeNull();
  });

  it('edits the meaning and downgrades a dictionary match to word_found', async () => {
    const saved = await repo.add({
      word: 'beautiful',
      meaning: 'đẹp',
      phonetic: '/ˈbjuː.tɪ.fəl/',
      verificationStatus: 'dictionary_match',
    });
    const updated = await repo.update(saved.id, { meaning: 'xinh đẹp' });
    expect(updated).toMatchObject({
      meaning: 'xinh đẹp',
      verificationStatus: 'word_found',
      phonetic: '/ˈbjuː.tɪ.fəl/',
      createdAt: saved.createdAt,
    });
    expect(updated.updatedAt > saved.updatedAt).toBe(true);
    expect(await repo.getById(saved.id)).toEqual(updated);
  });

  it('marks an entry unverified and drops its phonetic when the word changes', async () => {
    const saved = await repo.add({
      word: 'colour',
      meaning: 'màu sắc',
      phonetic: '/ˈkʌl.ə/',
      verificationStatus: 'dictionary_match',
    });
    const updated = await repo.update(saved.id, { word: 'color' });
    expect(updated).toMatchObject({
      word: 'color',
      normalizedWord: 'color',
      verificationStatus: 'unverified',
      phonetic: null,
    });
  });

  it('allows changing only the capitalisation of a word', async () => {
    const saved = await repo.add({ word: 'paris', meaning: 'Pa-ri', verificationStatus: 'word_found' });
    const updated = await repo.update(saved.id, { word: 'Paris' });
    expect(updated).toMatchObject({ word: 'Paris', verificationStatus: 'word_found' });
  });

  it('refuses to rename a word onto another existing word', async () => {
    await repo.add({ word: 'cat', meaning: 'con mèo', verificationStatus: 'unverified' });
    const dog = await repo.add({ word: 'dog', meaning: 'con chó', verificationStatus: 'unverified' });
    await expect(repo.update(dog.id, { word: 'Cat' })).rejects.toBeInstanceOf(DuplicateWordError);
  });

  it('rejects invalid edits and unknown ids', async () => {
    const saved = await repo.add({ word: 'cat', meaning: 'con mèo', verificationStatus: 'unverified' });
    await expect(repo.update(saved.id, { meaning: ' ' })).rejects.toBeInstanceOf(
      VocabularyValidationError,
    );
    await expect(repo.update('nope', { meaning: 'x' })).rejects.toBeInstanceOf(
      VocabularyNotFoundError,
    );
  });

  it('deletes a word', async () => {
    const saved = await repo.add({ word: 'cat', meaning: 'con mèo', verificationStatus: 'unverified' });
    await repo.remove(saved.id);
    expect(await repo.getById(saved.id)).toBeNull();
    expect(await repo.list()).toEqual([]);
  });

  it('remembers deletions for the cloud backup, but not of unknown ids', async () => {
    const saved = await repo.add({ word: 'cat', meaning: 'con mèo', verificationStatus: 'unverified' });
    await repo.remove(saved.id);
    await repo.remove('missing');
    const { rows } = await db.execute('SELECT id FROM deleted_words');
    expect(rows).toEqual([{ id: saved.id }]);
  });

  it('treats SQL-looking input as plain data', async () => {
    const saved = await repo.add({
      word: "o'clock",
      meaning: "giờ'); DROP TABLE words; --",
      verificationStatus: 'unverified',
    });
    expect((await repo.getById(saved.id))?.meaning).toBe("giờ'); DROP TABLE words; --");
    expect(await repo.list()).toHaveLength(1);
  });
});

describe('persistence across app restarts', () => {
  it('keeps saved words after the database is closed and reopened', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vocanote-'));
    const file = path.join(dir, 'vocanote.sqlite');
    try {
      const first = await createMigratedTestDatabase(file);
      const saved = await new SqliteVocabularyRepository(first).add({
        word: 'river',
        meaning: 'dòng sông',
        verificationStatus: 'unverified',
      });
      first.close();

      const reopened = await createMigratedTestDatabase(file);
      const words = await new SqliteVocabularyRepository(reopened).list();
      reopened.close();
      expect(words).toEqual([saved]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
