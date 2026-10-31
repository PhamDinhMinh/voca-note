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
import { DuplicateWordError } from '../../src/domain/vocabulary/types';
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

function remoteWord(
  id: string,
  word: string,
  meaning: string,
  updatedAt: string,
  partOfSpeech: RemoteWord['part_of_speech'] = null,
): RemoteWord {
  return {
    id,
    word,
    normalized_word: word.toLowerCase(),
    meaning,
    part_of_speech: partOfSpeech,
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

  it('keeps a meaning re-added before the restore and drops the server\'s exact duplicate', async () => {
    // Same word, word class and meaning, written differently.
    server.words.set('old-id', remoteWord('old-id', 'house', 'Ngôi  nhà', '2026-10-01T00:00:00.000Z'));
    const mine = await words.add({ word: 'House', meaning: 'ngôi nhà', verificationStatus: 'unverified' });

    await engine.sync();
    expect((await words.list()).map(w => w.id)).toEqual([mine.id]);
    expect(server.words.has('old-id')).toBe(true);

    await engine.sync();
    expect([...server.words.keys()]).toEqual([mine.id]);
  });

  it('treats differently placed Vietnamese tone marks as the same meaning', async () => {
    server.words.set('old-id', remoteWord('old-id', 'peace', 'hoà bình', '2026-10-01T00:00:00.000Z'));
    const mine = await words.add({ word: 'peace', meaning: 'hòa bình', verificationStatus: 'unverified' });
    await engine.sync();
    expect((await words.list()).map(w => w.id)).toEqual([mine.id]);
    // The local entry keeps the spelling the user chose.
    expect((await words.getById(mine.id))?.meaning).toBe('hòa bình');
  });

  it('keeps every other meaning of a word re-added before the restore', async () => {
    server.words.set('old-id', remoteWord('old-id', 'house', 'nhà cũ', '2026-10-01T00:00:00.000Z'));
    const mine = await words.add({ word: 'House', meaning: 'ngôi nhà', verificationStatus: 'unverified' });

    await engine.sync();
    await engine.sync();
    expect((await words.list()).map(w => w.id).sort()).toEqual([mine.id, 'old-id'].sort());
    expect([...server.words.keys()].sort()).toEqual([mine.id, 'old-id'].sort());
  });

  it('never merges entries that differ only in word class', async () => {
    server.words.set('verb', remoteWord('verb', 'run', 'chạy', '2026-10-01T00:00:00.000Z', 'verb'));
    const unclassified = await words.add({ word: 'run', meaning: 'chạy', verificationStatus: 'unverified' });
    // The user confirmed a second, classified entry (see SimilarEntryError).
    const noun = await words.add(
      { word: 'run', meaning: 'chạy', partOfSpeech: 'noun', verificationStatus: 'unverified' },
      { allowSimilar: true },
    );

    await engine.sync();
    await engine.sync();
    const ids = [unclassified.id, noun.id, 'verb'].sort();
    expect((await words.list()).map(w => w.id).sort()).toEqual(ids);
    expect([...server.words.keys()].sort()).toEqual(ids);
  });

  it('keeps an exact duplicate that backed-up quiz history points at', async () => {
    server.words.set('old-id', remoteWord('old-id', 'house', 'ngôi nhà', '2026-10-01T00:00:00.000Z'));
    const session = quizResult('session-1', 'old-id');
    server.sessions.set('session-1', {
      id: session.sessionId,
      mode: session.mode,
      question_count: 1,
      correct_count: 1,
      total_score: 900,
      started_at: session.startedAt,
      completed_at: session.completedAt,
      answers: [
        {
          id: 'answer-1',
          word_id: 'old-id',
          question_index: 0,
          question_type: 'en_to_vi',
          prompt: 'house',
          selected_answer: 'ngôi nhà',
          correct_answer: 'ngôi nhà',
          is_correct: true,
          response_time_ms: 3_000,
          points: 900,
          answered_at: '2026-10-29T10:00:03.000Z',
        },
      ],
    });
    const mine = await words.add({ word: 'house', meaning: 'ngôi nhà', verificationStatus: 'unverified' });

    await engine.sync();
    await engine.sync();
    expect((await words.list()).map(w => w.id).sort()).toEqual([mine.id, 'old-id'].sort());
    expect(server.words.has('old-id')).toBe(true);
    expect(await history.getResult('session-1')).toMatchObject({
      answers: [{ wordId: 'old-id', prompt: 'house' }],
    });
  });

  it('restores several meanings and word classes of one word into a fresh install', async () => {
    const verb = await words.add({ word: 'run', meaning: 'chạy', partOfSpeech: 'verb', verificationStatus: 'unverified' });
    const noun = await words.add({ word: 'run', meaning: 'cuộc chạy', partOfSpeech: 'noun', verificationStatus: 'unverified' });
    const plain = await words.add({ word: 'run', meaning: 'điều hành', verificationStatus: 'unverified' });
    await engine.sync();
    expect(server.words.get(verb.id)?.part_of_speech).toBe('verb');
    expect(server.words.get(plain.id)?.part_of_speech).toBeNull();

    const reinstalled = await createMigratedTestDatabase();
    expect(await new SyncEngine(reinstalled, server).sync()).toMatchObject({ pulledWords: 3, pushedWords: 0 });
    const restored = new SqliteVocabularyRepository(reinstalled);
    const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);
    expect((await restored.findSenses('RUN')).sort(byId)).toEqual([verb, noun, plain].sort(byId));
    // Duplicate detection works on restored rows.
    await expect(
      restored.add({ word: 'run', meaning: 'Cuộc chạy', partOfSpeech: 'noun', verificationStatus: 'unverified' }),
    ).rejects.toBeInstanceOf(DuplicateWordError);
    reinstalled.close();
  });

  it('uploads a word class changed while offline once the server is reachable', async () => {
    const run = await words.add({ word: 'run', meaning: 'chạy', verificationStatus: 'unverified' });
    await engine.sync();
    await words.update(run.id, { partOfSpeech: 'verb' });
    server.failNext = true;
    await expect(engine.sync()).rejects.toThrow('offline');
    expect(await syncedFlags(db, 'words')).toEqual({ [run.id]: 0 });

    await engine.sync();
    expect(server.words.get(run.id)?.part_of_speech).toBe('verb');
    expect(await syncedFlags(db, 'words')).toEqual({ [run.id]: 1 });
  });

  it('applies a newer word class from the server, including clearing it', async () => {
    const run = await words.add({ word: 'run', meaning: 'chạy', partOfSpeech: 'verb', verificationStatus: 'unverified' });
    await engine.sync();
    server.words.set(run.id, remoteWord(run.id, 'run', 'chạy', '2999-01-01T00:00:00.000Z', null));
    await engine.pull();
    expect((await words.getById(run.id))?.partOfSpeech).toBeNull();
  });

  it('distrusts server keys and unknown word classes', async () => {
    server.words.set('w1', {
      ...remoteWord('w1', 'Run', 'Chạy', '2026-10-01T00:00:00.000Z'),
      normalized_word: 'something else',
      part_of_speech: 'verbish' as RemoteWord['part_of_speech'],
    });
    // A server from before word classes sends no part_of_speech at all.
    const legacy = remoteWord('w2', 'cat', 'con mèo', '2026-10-01T00:00:00.000Z');
    delete legacy.part_of_speech;
    server.words.set('w2', legacy);
    await engine.pull();

    expect(await words.getById('w1')).toMatchObject({ normalizedWord: 'run', partOfSpeech: null });
    expect(await words.getById('w2')).toMatchObject({ partOfSpeech: null });
    await expect(
      words.add({ word: 'run', meaning: 'chạy', verificationStatus: 'unverified' }),
    ).rejects.toBeInstanceOf(DuplicateWordError);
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
