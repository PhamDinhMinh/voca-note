import { SqliteVocabularyRepository } from '../../src/data/repositories/VocabularyRepository';
import { SyncEngine } from '../../src/data/sync/SyncEngine';
import { SyncedVocabularyRepository } from '../../src/data/sync/syncedRepositories';
import type { RemoteWord, SyncApi } from '../../src/data/sync/types';
import type { SqlDatabase, SqlValue } from '../../src/data/database/types';
import {
  DuplicateWordError,
  MeaningBatchError,
  NewMeaningsInput,
  PartOfSpeech,
} from '../../src/domain/vocabulary/types';
import { createMigratedTestDatabase } from '../../src/test-utils/sqliteTestDatabase';

const meaning = (text: string, partOfSpeech: PartOfSpeech | null = null) => ({
  meaning: text,
  partOfSpeech,
  verificationStatus: 'dictionary_match' as const,
});

const RUN_BOOK: NewMeaningsInput[] = [
  { word: 'run', phonetic: '/rʌn/', meanings: [meaning('chạy', 'verb'), meaning('cuộc chạy', 'noun')] },
  { word: 'book', meanings: [meaning('quyển sách', 'noun'), meaning('đặt chỗ', 'verb')] },
  { word: 'apple', meanings: [meaning('quả táo', 'noun')] },
];

const rows = async (db: SqlDatabase) =>
  (await db.execute('SELECT word, meaning, part_of_speech AS pos FROM words ORDER BY word, meaning'))
    .rows;

describe('saving meanings of several words together', () => {
  let db: SqlDatabase;
  let repo: SqliteVocabularyRepository;

  beforeEach(async () => {
    db = await createMigratedTestDatabase();
    repo = new SqliteVocabularyRepository(db);
  });

  afterEach(() => db.close());

  it('saves every word and meaning, keeping each word’s pronunciation', async () => {
    const saved = await repo.addEntries(RUN_BOOK);
    expect(saved.added).toHaveLength(5);
    expect(saved.skipped).toEqual([]);
    expect(await rows(db)).toEqual([
      { word: 'apple', meaning: 'quả táo', pos: 'noun' },
      { word: 'book', meaning: 'quyển sách', pos: 'noun' },
      { word: 'book', meaning: 'đặt chỗ', pos: 'verb' },
      { word: 'run', meaning: 'chạy', pos: 'verb' },
      { word: 'run', meaning: 'cuộc chạy', pos: 'noun' },
    ]);
    expect((await repo.findSenses('run')).map(e => e.phonetic)).toEqual(['/rʌn/', '/rʌn/']);
    expect((await repo.findSenses('book')).map(e => e.phonetic)).toEqual([null, null]);
  });

  it('saves 30 words in one go', async () => {
    const groups = Array.from({ length: 30 }, (_, i) => ({
      word: `word${'abcdefghijklmnopqrstuvwxyz'[i % 26]}${'ab'[Math.floor(i / 26)]}`,
      meanings: [meaning(`nghĩa ${i}`), meaning(`nghĩa khác ${i}`, 'noun')],
    }));
    const saved = await repo.addEntries(groups);
    expect(saved.added).toHaveLength(60);
    expect(await repo.list()).toHaveLength(60);
  });

  it('saves nothing when a later word fails, and says which one', async () => {
    await repo.add({ word: 'book', meaning: 'quyển sách', partOfSpeech: 'noun', verificationStatus: 'unverified' });
    const error = await repo.addEntries(RUN_BOOK).catch(e => e);
    expect(error).toBeInstanceOf(MeaningBatchError);
    expect(error).toMatchObject({ group: 1, index: 0 });
    expect(error.cause).toBeInstanceOf(DuplicateWordError);
    expect(await rows(db)).toEqual([{ word: 'book', meaning: 'quyển sách', pos: 'noun' }]);
  });

  it('rolls everything back when the database fails half-way', async () => {
    let inserts = 0;
    const flaky: SqlDatabase = {
      ...db,
      execute: db.execute.bind(db),
      transaction: work =>
        db.transaction(tx =>
          work({
            execute: async (sql: string, params?: SqlValue[]) => {
              if (sql.startsWith('INSERT') && ++inserts === 4) {
                throw new Error('disk I/O error');
              }
              return tx.execute(sql, params);
            },
          }),
        ),
    };
    await expect(new SqliteVocabularyRepository(flaky).addEntries(RUN_BOOK)).rejects.toThrow(
      'disk I/O error',
    );
    expect(await rows(db)).toEqual([]);
  });

  it('skips meanings already saved when asked, and reports them', async () => {
    const existing = await repo.add({
      word: 'Run',
      meaning: 'Chạy',
      partOfSpeech: 'verb',
      verificationStatus: 'unverified',
    });
    const saved = await repo.addEntries(RUN_BOOK, { skipExisting: true });
    expect(saved.added).toHaveLength(4);
    expect(saved.skipped).toEqual([{ group: 0, index: 0, existing }]);
    expect(await repo.findSenses('run')).toHaveLength(2);
  });

  it('never duplicates when the same batch is saved twice, even at once', async () => {
    const [first, second] = await Promise.all([
      repo.addEntries(RUN_BOOK, { skipExisting: true }),
      repo.addEntries(RUN_BOOK, { skipExisting: true }),
    ]);
    expect(first.added.length + second.added.length).toBe(5);
    expect(first.skipped.length + second.skipped.length).toBe(5);
    expect(await repo.list()).toHaveLength(5);
    const third = await repo.addEntries(RUN_BOOK, { skipExisting: true });
    expect(third).toMatchObject({ added: [], skipped: expect.any(Array) });
    expect(await repo.list()).toHaveLength(5);
  });

  it('applies the unclassified rule per word, and still never overwrites silently', async () => {
    const old = await repo.add({ word: 'run', meaning: 'chạy', verificationStatus: 'unverified' });
    await expect(repo.addEntries(RUN_BOOK)).rejects.toMatchObject({
      name: 'MeaningBatchError',
      group: 0,
      index: 0,
      cause: { name: 'SimilarEntryError', kind: 'unclassified' },
    });
    expect(await repo.list()).toHaveLength(1);

    const [run, ...rest] = RUN_BOOK;
    const saved = await repo.addEntries([
      {
        ...run,
        meanings: [{ ...run.meanings[0], resolution: 'classify_existing' }, run.meanings[1]],
      },
      ...rest,
    ]);
    expect(saved.classified).toEqual([expect.objectContaining({ id: old.id, partOfSpeech: 'verb' })]);
    expect(saved.added).toHaveLength(4);
    expect(await repo.findSenses('run')).toHaveLength(2);
  });

  it('refuses invalid input before writing anything', async () => {
    await expect(
      repo.addEntries([RUN_BOOK[0], { word: 'book', meanings: [meaning('  ')] }]),
    ).rejects.toMatchObject({ name: 'MeaningBatchError', group: 1, index: 0 });
    await expect(
      repo.addEntries([RUN_BOOK[0], { word: 'abc123', meanings: [meaning('x')] }]),
    ).rejects.toMatchObject({ name: 'MeaningBatchError', group: 1, cause: { field: 'word' } });
    await expect(
      repo.addEntries([{ word: 'run', meanings: [meaning('chạy', 'verb'), meaning('Chạy')] }]),
    ).rejects.toMatchObject({ name: 'MeaningBatchError', group: 0, index: 1 });
    expect(await repo.list()).toEqual([]);
  });
});

describe('bulk saves and the cloud backup', () => {
  it('stay on the device while offline and go up, once, when back online', async () => {
    const db = await createMigratedTestDatabase();
    const uploaded: RemoteWord[] = [];
    let online = false;
    const api: SyncApi = {
      pushWords: async words => {
        if (!online) {
          throw new Error('offline');
        }
        uploaded.push(...words);
      },
      deleteWords: async () => undefined,
      pushQuizSessions: async () => undefined,
      pull: async () => ({ words: uploaded, sessions: [] }),
    };
    const engine = new SyncEngine(db, api);
    const backupRequests: number[] = [];
    const repo = new SyncedVocabularyRepository(new SqliteVocabularyRepository(db), () =>
      backupRequests.push(1),
    );

    await repo.addEntries(RUN_BOOK);
    // One backup request for the whole batch, through the usual sync path.
    expect(backupRequests).toHaveLength(1);
    expect(await engine.pendingChangeCount()).toBe(5);
    await expect(engine.sync()).rejects.toThrow('offline');
    expect(await engine.pendingChangeCount()).toBe(5);

    online = true;
    await engine.sync();
    expect(await engine.pendingChangeCount()).toBe(0);
    expect(uploaded.map(w => `${w.word} · ${w.part_of_speech} · ${w.meaning}`).sort()).toEqual([
      'apple · noun · quả táo',
      'book · noun · quyển sách',
      'book · verb · đặt chỗ',
      'run · noun · cuộc chạy',
      'run · verb · chạy',
    ]);
    db.close();
  });
});
