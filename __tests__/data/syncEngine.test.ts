import { SqliteQuizHistoryRepository } from '../../src/data/repositories/QuizHistoryRepository';
import { SqliteVocabularyRepository } from '../../src/data/repositories/VocabularyRepository';
import { SyncEngine } from '../../src/data/sync/SyncEngine';
import type {
  RemoteQuizSession,
  RemoteSnapshot,
  RemoteWord,
  SyncApi,
} from '../../src/data/sync/types';
import type { SqlDatabase } from '../../src/data/database/types';
import type { QuizResult } from '../../src/domain/quiz/types';
import { createMigratedTestDatabase } from '../../src/test-utils/sqliteTestDatabase';

/** In-memory stand-in for one device's rows behind the sync_* functions. */
class FakeServer implements SyncApi {
  words = new Map<string, RemoteWord>();
  sessions = new Map<string, RemoteQuizSession>();
  calls: string[] = [];
  failNext = false;
  /** Runs inside pushWords, after the request "reached" the server. */
  duringPush?: () => Promise<void>;

  private check(call: string) {
    this.calls.push(call);
    if (this.failNext) {
      this.failNext = false;
      throw new Error('offline');
    }
  }

  async pushWords(words: RemoteWord[]) {
    this.check('pushWords');
    for (const word of words) {
      const current = this.words.get(word.id);
      if (!current || current.updated_at <= word.updated_at) {
        this.words.set(word.id, { ...word });
      }
    }
    await this.duringPush?.();
  }

  async deleteWords(ids: string[]) {
    this.check('deleteWords');
    ids.forEach(id => this.words.delete(id));
  }

  async pushQuizSessions(sessions: RemoteQuizSession[]) {
    this.check('pushQuizSessions');
    sessions.forEach(s => this.sessions.has(s.id) || this.sessions.set(s.id, structuredClone(s)));
  }

  async pull(): Promise<RemoteSnapshot> {
    this.check('pull');
    return {
      words: [...this.words.values()].map(w => ({ ...w })),
      sessions: [...this.sessions.values()].map(s => structuredClone(s)),
    };
  }
}

function remoteWord(id: string, word: string, meaning: string, updatedAt: string): RemoteWord {
  return {
    id,
    word,
    normalized_word: word.toLowerCase(),
    meaning,
    phonetic: null,
    verification_status: 'unverified',
    created_at: '2026-10-01T00:00:00.000Z',
    updated_at: updatedAt,
  };
}

function quizResult(sessionId: string, wordId: string): QuizResult {
  return {
    sessionId,
    mode: 'en_to_vi',
    questionCount: 1,
    correctCount: 1,
    totalScore: 900,
    startedAt: '2026-10-29T10:00:00.000Z',
    completedAt: '2026-10-29T10:00:10.000Z',
    answers: [
      {
        questionId: 'q1',
        wordId,
        questionType: 'en_to_vi',
        prompt: 'house',
        selectedIndex: 0,
        selectedAnswer: 'ngôi nhà',
        correctAnswer: 'ngôi nhà',
        outcome: 'correct',
        responseTimeMs: 3_000,
        points: 900,
        answeredAt: '2026-10-29T10:00:03.000Z',
      },
    ],
  };
}

async function syncedFlags(db: SqlDatabase, table: 'words' | 'quiz_sessions') {
  const { rows } = await db.execute(`SELECT id, synced FROM ${table}`);
  return Object.fromEntries(rows.map(r => [String(r.id), Number(r.synced)]));
}

describe('SyncEngine', () => {
  let db: SqlDatabase;
  let server: FakeServer;
  let engine: SyncEngine;
  let words: SqliteVocabularyRepository;
  let history: SqliteQuizHistoryRepository;

  beforeEach(async () => {
    db = await createMigratedTestDatabase();
    server = new FakeServer();
    engine = new SyncEngine(db, server);
    words = new SqliteVocabularyRepository(db);
    history = new SqliteQuizHistoryRepository(db);
  });

  afterEach(() => db.close());

  it('uploads new words once and marks them synced', async () => {
    const house = await words.add({ word: 'house', meaning: 'ngôi nhà', verificationStatus: 'unverified' });
    expect(await engine.sync()).toMatchObject({ pushedWords: 1, pulledWords: 0 });
    expect(server.words.get(house.id)).toMatchObject({ word: 'house', meaning: 'ngôi nhà' });
    expect(await syncedFlags(db, 'words')).toEqual({ [house.id]: 1 });

    expect(await engine.sync()).toMatchObject({ pushedWords: 0 });
  });

  it('uploads edits', async () => {
    const house = await words.add({ word: 'house', meaning: 'nhà', verificationStatus: 'unverified' });
    await engine.sync();
    await words.update(house.id, { meaning: 'ngôi nhà' });
    expect(await syncedFlags(db, 'words')).toEqual({ [house.id]: 0 });
    await engine.sync();
    expect(server.words.get(house.id)?.meaning).toBe('ngôi nhà');
  });

  it('keeps a word edited during the upload marked for the next sync', async () => {
    let clock = Date.parse('2026-10-30T00:00:00.000Z');
    words = new SqliteVocabularyRepository(db, () => new Date((clock += 1000)));
    const house = await words.add({ word: 'house', meaning: 'nhà', verificationStatus: 'unverified' });
    server.duringPush = async () => {
      server.duringPush = undefined;
      await words.update(house.id, { meaning: 'ngôi nhà' });
    };
    await engine.push();
    expect(await syncedFlags(db, 'words')).toEqual({ [house.id]: 0 });
    await engine.push();
    expect(server.words.get(house.id)?.meaning).toBe('ngôi nhà');
  });

  it('deletes removed words on the server', async () => {
    const house = await words.add({ word: 'house', meaning: 'ngôi nhà', verificationStatus: 'unverified' });
    await engine.sync();
    await words.remove(house.id);
    expect(await engine.sync()).toMatchObject({ deletedWords: 1, pulledWords: 0 });
    expect(server.words.has(house.id)).toBe(false);
    expect((await db.execute('SELECT id FROM deleted_words')).rows).toEqual([]);
    expect(await words.list()).toEqual([]);
  });

  it('keeps changes pending when the server is unreachable', async () => {
    const house = await words.add({ word: 'house', meaning: 'ngôi nhà', verificationStatus: 'unverified' });
    await words.remove((await words.add({ word: 'run', meaning: 'chạy', verificationStatus: 'unverified' })).id);
    server.failNext = true;
    await expect(engine.sync()).rejects.toThrow('offline');
    expect((await db.execute('SELECT id FROM deleted_words')).rows).toHaveLength(1);
    expect(await syncedFlags(db, 'words')).toEqual({ [house.id]: 0 });

    await engine.sync();
    expect([...server.words.keys()]).toEqual([house.id]);
  });

  it('uploads finished quizzes with their answers', async () => {
    const house = await words.add({ word: 'house', meaning: 'ngôi nhà', verificationStatus: 'unverified' });
    await history.saveResult(quizResult('session-1', house.id));
    expect(await engine.sync()).toMatchObject({ pushedSessions: 1 });
    expect(server.sessions.get('session-1')).toMatchObject({
      mode: 'en_to_vi',
      total_score: 900,
      answers: [{ word_id: house.id, is_correct: true, question_index: 0, points: 900 }],
    });
    expect(await syncedFlags(db, 'quiz_sessions')).toEqual({ 'session-1': 1 });
  });

  it('restores words and quiz history into a fresh install', async () => {
    // First install builds up a backup...
    const house = await words.add({ word: 'house', meaning: 'ngôi nhà', verificationStatus: 'unverified' });
    const run = await words.add({ word: 'run', meaning: 'chạy', verificationStatus: 'unverified' });
    await history.saveResult(quizResult('session-1', house.id));
    await engine.sync();
    // ...and a word that was later deleted still appears in old history.
    server.sessions.get('session-1')!.answers[0].word_id = 'gone-word';

    const reinstalled = await createMigratedTestDatabase();
    const restored = new SyncEngine(reinstalled, server);
    expect(await restored.isLocalEmpty()).toBe(true);
    expect(await restored.sync()).toMatchObject({ pulledWords: 2, pulledSessions: 1, pushedWords: 0 });

    const restoredWords = await new SqliteVocabularyRepository(reinstalled).list();
    expect(restoredWords.map(w => w.id).sort()).toEqual([house.id, run.id].sort());
    expect(restoredWords.find(w => w.id === house.id)).toEqual(house);
    const result = await new SqliteQuizHistoryRepository(reinstalled).getResult('session-1');
    expect(result).toMatchObject({ totalScore: 900, answers: [{ prompt: 'house', wordId: '' }] });

    // Restored rows are already backed up, so nothing goes back up.
    expect(await restored.sync()).toMatchObject({ pushedWords: 0, pushedSessions: 0, pulledWords: 0 });
    reinstalled.close();
  });

  it('applies newer server copies but never overwrites unsynced local edits', async () => {
    const house = await words.add({ word: 'house', meaning: 'nhà', verificationStatus: 'unverified' });
    const run = await words.add({ word: 'run', meaning: 'chạy', verificationStatus: 'unverified' });
    await engine.sync();
    const later = '2999-01-01T00:00:00.000Z';
    server.words.set(house.id, remoteWord(house.id, 'house', 'căn nhà', later));
    server.words.set(run.id, remoteWord(run.id, 'run', 'chạy bộ', later));
    await words.update(run.id, { meaning: 'chạy nhanh' });

    await engine.pull();
    expect((await words.getById(house.id))?.meaning).toBe('căn nhà');
    expect((await words.getById(run.id))?.meaning).toBe('chạy nhanh');
  });

  it('keeps a word re-added before the restore and drops the server duplicate', async () => {
    server.words.set('old-id', remoteWord('old-id', 'house', 'nhà cũ', '2026-10-01T00:00:00.000Z'));
    const mine = await words.add({ word: 'House', meaning: 'ngôi nhà', verificationStatus: 'unverified' });

    await engine.sync();
    expect((await words.list()).map(w => w.id)).toEqual([mine.id]);
    expect(server.words.has('old-id')).toBe(true);

    await engine.sync();
    expect([...server.words.keys()]).toEqual([mine.id]);
  });

  it('re-uploads synced rows the server has lost', async () => {
    const house = await words.add({ word: 'house', meaning: 'ngôi nhà', verificationStatus: 'unverified' });
    await history.saveResult(quizResult('session-1', house.id));
    await engine.sync();
    server.words.clear();
    server.sessions.clear();

    await engine.sync();
    expect(await syncedFlags(db, 'words')).toEqual({ [house.id]: 0 });
    await engine.sync();
    expect(server.words.has(house.id)).toBe(true);
    expect(server.sessions.has('session-1')).toBe(true);
  });
});
