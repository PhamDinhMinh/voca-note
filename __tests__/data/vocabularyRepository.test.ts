import fs from 'fs';
import os from 'os';
import path from 'path';
import { SqliteVocabularyRepository } from '../../src/data/repositories/VocabularyRepository';
import {
  DuplicateWordError,
  MeaningBatchError,
  PartOfSpeech,
  SimilarEntryError,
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
      partOfSpeech: null,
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

  const add = (word: string, meaning: string, partOfSpeech: PartOfSpeech | null = null) =>
    repo.add({ word, meaning, partOfSpeech, verificationStatus: 'unverified' });

  it('allows several meanings and word classes for one word', async () => {
    await add('run', 'chạy', 'verb');
    await add('Run', 'cuộc chạy', 'noun');
    await add('run', 'điều hành');
    expect((await repo.findSenses(' RUN ')).map(w => [w.meaning, w.partOfSpeech])).toEqual([
      ['chạy', 'verb'],
      ['cuộc chạy', 'noun'],
      ['điều hành', null],
    ]);
  });

  it('allows the same word and meaning under different known word classes', async () => {
    await add('light', 'nhẹ', 'adjective');
    await expect(add('light', 'nhẹ', 'adverb')).resolves.toMatchObject({ partOfSpeech: 'adverb' });
    expect(await repo.list()).toHaveLength(2);
  });

  it.each([
    ['case and spacing', ' ICE   CREAM ', 'Kem  que'],
    ['decomposed Unicode', 'ice cream', 'kem que'.normalize('NFD')],
    ['invisible characters', 'ice\u200B cream', 'kem\uFEFF que'],
    ['full-width letters', 'ｉｃｅ cream', 'kem que'],
  ])('rejects an exact duplicate written with different %s', async (_, word, meaning) => {
    const first = await add('Ice cream', 'kem que', 'noun');
    await expect(add(word, meaning, 'noun')).rejects.toMatchObject({
      name: 'DuplicateWordError',
      existingId: first.id,
    });
    expect(await repo.list()).toHaveLength(1);
  });

  it('treats old and new Vietnamese tone placement as the same meaning', async () => {
    await add('peace', 'hòa bình', 'noun');
    await expect(add('peace', 'hoà bình', 'noun')).rejects.toBeInstanceOf(DuplicateWordError);
    await add('water', 'thủy');
    await expect(add('water', 'thuỷ')).rejects.toBeInstanceOf(DuplicateWordError);
    // Only the comparison ignores placement; the saved text is what the user wrote.
    expect((await repo.findSenses('peace'))[0].meaning).toBe('hòa bình');
    // Different tones are different meanings.
    await expect(add('peace', 'hoa bình', 'noun')).resolves.toBeTruthy();
  });

  it('treats two unclassified entries with the same meaning as duplicates', async () => {
    await add('house', 'ngôi nhà');
    await expect(add('HOUSE', 'Ngôi nhà')).rejects.toBeInstanceOf(DuplicateWordError);
  });

  it('suggests classifying an unclassified entry instead of silently adding a second one', async () => {
    const old = await add('run', 'chạy');
    const error = await add('run', 'chạy', 'verb').catch(e => e);
    expect(error).toBeInstanceOf(SimilarEntryError);
    expect(error).toMatchObject({ kind: 'unclassified', existing: [old] });
    expect(await repo.list()).toHaveLength(1);

    // Accepting the suggestion classifies the saved entry.
    await repo.update(old.id, { partOfSpeech: 'verb' });
    expect(await repo.findSenses('run')).toEqual([
      expect.objectContaining({ id: old.id, partOfSpeech: 'verb' }),
    ]);
  });

  it('saves a separate classified entry when the user confirms', async () => {
    await add('run', 'chạy');
    await repo.add(
      { word: 'run', meaning: 'chạy', partOfSpeech: 'verb', verificationStatus: 'unverified' },
      { allowSimilar: true },
    );
    expect(await repo.list()).toHaveLength(2);
    // Still never twice with the same word class.
    await expect(
      repo.add(
        { word: 'run', meaning: 'chạy', partOfSpeech: 'verb', verificationStatus: 'unverified' },
        { allowSimilar: true },
      ),
    ).rejects.toBeInstanceOf(DuplicateWordError);
  });

  it('asks before adding an unclassified copy of a classified entry', async () => {
    const verb = await add('run', 'chạy', 'verb');
    const noun = await add('run', 'chạy', 'noun');
    await expect(add('run', 'chạy')).rejects.toMatchObject({
      name: 'SimilarEntryError',
      kind: 'classified',
      existing: [verb, noun],
    });
  });

  it('rejects an unknown word class, in the repository and in the database', async () => {
    await expect(add('run', 'chạy', 'verbish' as PartOfSpeech)).rejects.toMatchObject({
      name: 'VocabularyValidationError',
      field: 'partOfSpeech',
    });
    await expect(
      db.execute(
        `INSERT INTO words (id, word, normalized_word, meaning, part_of_speech, verification_status, created_at, updated_at)
         VALUES ('x', 'run', 'run', 'chạy', 'verbish', 'unverified', 'now', 'now')`,
      ),
    ).rejects.toThrow(/CHECK/);
  });

  describe('several meanings at once', () => {
    const meaning = (text: string, partOfSpeech: PartOfSpeech | null = null) => ({
      meaning: text,
      partOfSpeech,
      verificationStatus: 'dictionary_match' as const,
    });

    it('saves every meaning in one go, sharing the word and pronunciation', async () => {
      const saved = await repo.addMeanings({
        word: ' Run ',
        phonetic: '/rʌn/',
        meanings: [meaning('chạy', 'verb'), meaning('cuộc chạy', 'noun'), meaning('điều hành')],
      });
      expect(saved.classified).toEqual([]);
      expect(saved.added.map(e => [e.word, e.meaning, e.partOfSpeech, e.phonetic])).toEqual([
        ['Run', 'chạy', 'verb', '/rʌn/'],
        ['Run', 'cuộc chạy', 'noun', '/rʌn/'],
        ['Run', 'điều hành', null, '/rʌn/'],
      ]);
      expect(await repo.findSenses('run')).toHaveLength(3);
    });

    it('saves nothing when one meaning is already saved', async () => {
      await add('run', 'chạy', 'verb');
      const error = await repo
        .addMeanings({
          word: 'run',
          meanings: [meaning('cuộc chạy', 'noun'), meaning('Chạy', 'verb'), meaning('điều hành')],
        })
        .catch(e => e);
      expect(error).toBeInstanceOf(MeaningBatchError);
      expect(error).toMatchObject({ index: 1 });
      expect(error.cause).toBeInstanceOf(DuplicateWordError);
      expect((await repo.findSenses('run')).map(e => e.meaning)).toEqual(['chạy']);
    });

    it('saves nothing when the database fails half-way', async () => {
      await add('cat', 'con mèo');
      const execute = db.execute.bind(db);
      let inserts = 0;
      const failing = {
        ...db,
        execute: execute,
        transaction: <T,>(work: (tx: typeof db) => Promise<T>) =>
          db.transaction(tx =>
            work({
              ...db,
              execute: async (sql: string, params?: Array<string | number | null>) => {
                if (sql.startsWith('INSERT') && ++inserts === 2) {
                  throw new Error('disk I/O error');
                }
                return tx.execute(sql, params);
              },
            }),
          ),
      };
      const flaky = new SqliteVocabularyRepository(failing);
      await expect(
        flaky.addMeanings({ word: 'run', meanings: [meaning('chạy'), meaning('cuộc chạy')] }),
      ).rejects.toThrow('disk I/O error');
      expect((await repo.list()).map(e => e.word)).toEqual(['cat']);
    });

    it('refuses a meaning listed twice, or an invalid one, before writing anything', async () => {
      await expect(
        repo.addMeanings({ word: 'run', meanings: [meaning('chạy', 'verb'), meaning('chạy')] }),
      ).rejects.toMatchObject({ name: 'MeaningBatchError', index: 1 });
      await expect(
        repo.addMeanings({ word: 'run', meanings: [meaning('chạy'), meaning('   ')] }),
      ).rejects.toMatchObject({ name: 'MeaningBatchError', index: 1 });
      await expect(repo.addMeanings({ word: 'run', meanings: [] })).rejects.toBeInstanceOf(
        VocabularyValidationError,
      );
      expect(await repo.list()).toEqual([]);
    });

    it('asks, then classifies the saved entry or saves separately as the user chose', async () => {
      const old = await add('run', 'chạy');
      await expect(
        repo.addMeanings({ word: 'run', meanings: [meaning('cuộc chạy', 'noun'), meaning('chạy', 'verb')] }),
      ).rejects.toMatchObject({ name: 'MeaningBatchError', index: 1 });
      expect(await repo.list()).toHaveLength(1);

      const saved = await repo.addMeanings({
        word: 'run',
        meanings: [
          meaning('cuộc chạy', 'noun'),
          { ...meaning('chạy', 'verb'), resolution: 'classify_existing' },
        ],
      });
      expect(saved.added.map(e => e.meaning)).toEqual(['cuộc chạy']);
      expect(saved.classified).toEqual([expect.objectContaining({ id: old.id, partOfSpeech: 'verb' })]);
      expect(await repo.getById(old.id)).toMatchObject({ partOfSpeech: 'verb', meaning: 'chạy' });
      expect((await db.execute('SELECT synced FROM words WHERE id = ?', [old.id])).rows).toEqual([
        { synced: 0 },
      ]);

      await repo.addMeanings({
        word: 'run',
        meanings: [{ ...meaning('cuộc chạy'), resolution: 'separate' }],
      });
      expect(await repo.findSenses('run')).toHaveLength(3);
    });

    it('reports how each meaning compares, without writing', async () => {
      await add('run', 'chạy');
      await add('run', 'cuộc chạy', 'noun');
      const checks = await repo.checkMeanings('RUN', [
        { meaning: 'Cuộc  chạy', partOfSpeech: 'noun' },
        { meaning: 'chạy', partOfSpeech: 'verb' },
        { meaning: 'điều hành', partOfSpeech: 'verb' },
        { meaning: 'điều hành', partOfSpeech: 'noun' },
        // Listed twice, once unclassified: a repeat of the earlier one.
        { meaning: 'Điều hành', partOfSpeech: null },
      ]);
      expect(checks.map(c => c?.kind ?? null)).toEqual([
        'exact',
        'unclassified',
        null,
        null,
        'repeated',
      ]);
      expect(checks[4]).toEqual({ kind: 'repeated', of: 2 });
      expect(
        (await repo.checkMeanings('run', [{ meaning: 'cuộc chạy', partOfSpeech: null }]))[0],
      ).toMatchObject({ kind: 'classified' });
      expect(await repo.list()).toHaveLength(2);
    });
  });

  it('lists newest first and finds every meaning of a word', async () => {
    await add('apple', 'quả táo');
    await add('bridge', 'cây cầu');
    expect((await repo.list()).map(w => w.word)).toEqual(['bridge', 'apple']);
    expect((await repo.findSenses('APPLE')).map(w => w.meaning)).toEqual(['quả táo']);
    expect(await repo.findSenses('missing')).toEqual([]);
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

  it('refuses an edit that duplicates another entry, but not one of its own', async () => {
    await add('cat', 'con mèo', 'noun');
    const dog = await add('dog', 'con chó', 'noun');
    // Another meaning of "cat" is fine...
    await expect(repo.update(dog.id, { word: 'Cat' })).resolves.toMatchObject({ word: 'Cat' });
    // ...the same one is not, whichever field makes it equal.
    await expect(repo.update(dog.id, { meaning: 'Con  mèo' })).rejects.toBeInstanceOf(
      DuplicateWordError,
    );
    const verb = await add('cat', 'con mèo', 'verb');
    await expect(repo.update(verb.id, { partOfSpeech: 'noun' })).rejects.toBeInstanceOf(
      DuplicateWordError,
    );
    expect((await repo.getById(verb.id))?.partOfSpeech).toBe('verb');
  });

  it('asks before an edit makes an entry a near-duplicate', async () => {
    await add('run', 'chạy');
    const other = await add('run', 'điều hành', 'verb');
    await expect(repo.update(other.id, { meaning: 'chạy' })).rejects.toMatchObject({
      name: 'SimilarEntryError',
      kind: 'unclassified',
    });
    await expect(
      repo.update(other.id, { meaning: 'chạy' }, { allowSimilar: true }),
    ).resolves.toMatchObject({ meaning: 'chạy', partOfSpeech: 'verb' });
  });

  it('changes only the word class, keeping status and pronunciation, and queues a backup', async () => {
    const saved = await repo.add({
      word: 'run',
      meaning: 'chạy',
      phonetic: '/rʌn/',
      verificationStatus: 'dictionary_match',
    });
    await db.execute('UPDATE words SET synced = 1');
    const updated = await repo.update(saved.id, { partOfSpeech: 'verb' });
    expect(updated).toMatchObject({
      partOfSpeech: 'verb',
      verificationStatus: 'dictionary_match',
      phonetic: '/rʌn/',
    });
    expect((await db.execute('SELECT synced FROM words')).rows).toEqual([{ synced: 0 }]);
    await expect(repo.update(saved.id, { partOfSpeech: null })).resolves.toMatchObject({
      partOfSpeech: null,
    });
  });

  it('keeps identical entries brought back by a restore editable', async () => {
    // A restore keeps both copies when quiz history points at each of them.
    for (const id of ['a', 'b']) {
      await db.execute(
        `INSERT INTO words (id, word, normalized_word, meaning, normalized_meaning, verification_status, created_at, updated_at)
         VALUES (?, 'house', 'house', 'ngôi nhà', 'ngôi nhà', 'unverified', 'now', 'now')`,
        [id],
      );
    }
    await expect(repo.update('a', { meaning: 'Ngôi nhà' })).resolves.toMatchObject({
      meaning: 'Ngôi nhà',
    });
    await expect(repo.update('b', { meaning: 'căn nhà' })).resolves.toBeTruthy();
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
