/**
 * V1.1 apps and current apps sharing one backup.
 *
 * The V1.1 side runs the shipped code (fixtures/v1_1, copied from commit
 * 4c39bae) on a V1.1 schema. The server stands in for the Supabase
 * functions of migration 20261031120000: sync_push_words leaves
 * part_of_speech alone, sync_pull hides words that have several rows, and
 * the _v2 functions carry everything.
 */
import { MIGRATIONS, runMigrations } from '../../src/data/database/migrations';
import { SqliteQuizHistoryRepository } from '../../src/data/repositories/QuizHistoryRepository';
import { SqliteVocabularyRepository } from '../../src/data/repositories/VocabularyRepository';
import { SyncEngine } from '../../src/data/sync/SyncEngine';
import type { RemoteQuizSession, RemoteWord, SyncApi } from '../../src/data/sync/types';
import type { SqlDatabase } from '../../src/data/database/types';
import type { PartOfSpeech } from '../../src/domain/vocabulary/types';
import {
  createBetterSqliteDatabase,
  createMigratedTestDatabase,
} from '../../src/test-utils/sqliteTestDatabase';
import { SyncEngine as V11SyncEngine } from '../fixtures/v1_1/SyncEngine';
import { SqliteVocabularyRepository as V11VocabularyRepository } from '../fixtures/v1_1/VocabularyRepository';

type ServerWord = RemoteWord & { part_of_speech: PartOfSpeech | null };

class CompatServer {
  words = new Map<string, ServerWord>();
  sessions = new Map<string, RemoteQuizSession>();
  deleted: string[] = [];
  /** false models sync_pull as it was before the migration, for comparison. */
  hideSeveralMeaningsFromV1 = true;

  private upsert(word: RemoteWord, keepPartOfSpeech: boolean) {
    const current = this.words.get(word.id);
    // where w.updated_at <= excluded.updated_at
    if (current && current.updated_at > word.updated_at) {
      return;
    }
    this.words.set(word.id, {
      ...word,
      part_of_speech: keepPartOfSpeech
        ? current?.part_of_speech ?? null
        : word.part_of_speech ?? null,
    });
  }

  private snapshot(words: ServerWord[]) {
    return {
      words: words.map(w => ({ ...w })),
      sessions: [...this.sessions.values()].map(s => structuredClone(s)),
    };
  }

  private common() {
    return {
      deleteWords: async (ids: string[]) => {
        for (const id of ids) {
          if (this.words.delete(id)) {
            this.deleted.push(id);
          }
        }
      },
      pushQuizSessions: async (sessions: RemoteQuizSession[]) => {
        sessions.forEach(s => this.sessions.has(s.id) || this.sessions.set(s.id, structuredClone(s)));
      },
    };
  }

  /** sync_push_words, sync_pull: what a V1.1 app calls. */
  v1() {
    return {
      ...this.common(),
      pushWords: async (words: RemoteWord[]) => words.forEach(w => this.upsert(w, true)),
      pull: async () => {
        const all = [...this.words.values()];
        const rowsOf = (w: ServerWord) => all.filter(o => o.normalized_word === w.normalized_word).length;
        return this.snapshot(
          this.hideSeveralMeaningsFromV1 ? all.filter(w => rowsOf(w) === 1) : all,
        );
      },
    };
  }

  /** sync_push_words_v2, sync_pull_v2: what the current app calls. */
  v2(): SyncApi {
    return {
      ...this.common(),
      pushWords: async words => words.forEach(w => this.upsert(w, false)),
      pull: async () => this.snapshot([...this.words.values()]),
    };
  }
}

let tick = 0;
const clock = () => new Date(Date.UTC(2026, 10, 1, 0, 0, 0, tick++));
const dbs: SqlDatabase[] = [];

async function currentInstall(server: CompatServer) {
  const db = await createMigratedTestDatabase();
  dbs.push(db);
  return {
    db,
    words: new SqliteVocabularyRepository(db, clock),
    history: new SqliteQuizHistoryRepository(db),
    engine: new SyncEngine(db, server.v2()),
  };
}

async function v11Install(server: CompatServer) {
  const db = createBetterSqliteDatabase();
  dbs.push(db);
  // V1.1 shipped schema version 3.
  await runMigrations(db, MIGRATIONS.slice(0, 3));
  return {
    db,
    words: new V11VocabularyRepository(db, clock),
    engine: new V11SyncEngine(db, server.v1()),
  };
}

const add = (
  words: SqliteVocabularyRepository,
  word: string,
  meaning: string,
  partOfSpeech: PartOfSpeech | null = null,
) => words.add({ word, meaning, partOfSpeech, verificationStatus: 'unverified' });

const describeWords = (words: Array<{ word: string; meaning: string; partOfSpeech?: unknown }>) =>
  words.map(w => `${w.word} · ${w.meaning}`).sort();

/** A backup built by the current app: two meanings of "run", plus quiz history. */
async function currentBackup(server: CompatServer) {
  const app = await currentInstall(server);
  const runVerb = await add(app.words, 'run', 'chạy', 'verb');
  const runNoun = await add(app.words, 'run', 'cuộc chạy', 'noun');
  const house = await add(app.words, 'house', 'ngôi nhà', 'noun');
  const cat = await add(app.words, 'cat', 'con mèo', 'noun');
  await app.history.saveResult({
    sessionId: 'session-1',
    mode: 'en_to_vi',
    questionCount: 1,
    correctCount: 1,
    totalScore: 900,
    startedAt: '2026-11-01T01:00:00.000Z',
    completedAt: '2026-11-01T01:00:10.000Z',
    answers: [
      {
        questionId: 'answer-1',
        wordId: runNoun.id,
        questionType: 'en_to_vi',
        prompt: 'run',
        selectedIndex: 0,
        selectedAnswer: 'cuộc chạy',
        correctAnswer: 'cuộc chạy',
        outcome: 'correct',
        responseTimeMs: 3000,
        points: 900,
        answeredAt: '2026-11-01T01:00:03.000Z',
      },
    ],
  });
  await app.engine.sync();
  return { app, runVerb, runNoun, house, cat };
}

/** What CloudBackup.restore does on V1.1: upload local words, then merge the backup in. */
async function v11Restore(server: CompatServer) {
  const old = await v11Install(server);
  await old.words.add({ word: 'run', meaning: 'chạy bộ', verificationStatus: 'unverified' });
  await old.words.add({ word: 'Cat', meaning: 'con mèo', verificationStatus: 'unverified' });
  await old.engine.sync();
  await old.engine.sync();
  return old;
}

afterAll(() => dbs.forEach(db => db.close()));

describe('a V1.1 app and the current app on one backup', () => {
  it('V1.1 restoring a backup with several meanings deletes none of them', async () => {
    const server = new CompatServer();
    const { runVerb, runNoun, house, cat } = await currentBackup(server);
    const old = await v11Restore(server);

    expect(server.deleted).toEqual([]);
    for (const entry of [runVerb, runNoun, house, cat]) {
      expect(server.words.get(entry.id)).toMatchObject({
        meaning: entry.meaning,
        part_of_speech: entry.partOfSpeech,
      });
    }
    // V1.1 shows what it can (one meaning per word) and keeps its own words.
    expect(describeWords(await old.words.list())).toEqual([
      'Cat · con mèo',
      'house · ngôi nhà',
      'run · chạy bộ',
    ]);
  });

  it('is what keeps them: the old sync_pull would have let V1.1 delete them', async () => {
    const server = new CompatServer();
    server.hideSeveralMeaningsFromV1 = false;
    const { runVerb, runNoun } = await currentBackup(server);
    await v11Restore(server);
    expect(server.deleted).toEqual(expect.arrayContaining([runVerb.id, runNoun.id]));
  });

  it('the current app then gets everything back, with word classes and quiz history', async () => {
    const server = new CompatServer();
    const { runVerb, runNoun, house, cat } = await currentBackup(server);
    await v11Restore(server);

    const again = await currentInstall(server);
    await again.engine.sync();
    const words = await again.words.list();
    expect(describeWords(words)).toEqual([
      'Cat · con mèo',
      'cat · con mèo',
      'house · ngôi nhà',
      'run · chạy',
      'run · chạy bộ',
      'run · cuộc chạy',
    ]);
    for (const entry of [runVerb, runNoun, house, cat]) {
      expect((await again.words.getById(entry.id))?.partOfSpeech).toBe(entry.partOfSpeech);
    }
    // Words from V1.1 arrive unclassified.
    expect(words.filter(w => w.partOfSpeech === null).map(w => w.meaning).sort()).toEqual([
      'chạy bộ',
      'con mèo',
    ]);
    expect(await again.history.getResult('session-1')).toMatchObject({
      answers: [{ wordId: runNoun.id, correctAnswer: 'cuộc chạy' }],
    });
  });

  it('V1.1 edits keep the word class and never overwrite a newer edit', async () => {
    const server = new CompatServer();
    const { app, house } = await currentBackup(server);
    const old = await v11Install(server);
    await old.engine.sync();
    await old.words.update(house.id, { meaning: 'căn nhà' });
    await old.engine.sync();
    expect(server.words.get(house.id)).toMatchObject({ meaning: 'căn nhà', part_of_speech: 'noun' });

    // The current app classifies it differently later...
    await app.engine.sync();
    await app.words.update(house.id, { partOfSpeech: 'verb' });
    await app.engine.sync();
    // ...and V1.1 uploading its older copy again (e.g. after an account change) changes nothing.
    await old.engine.resetSyncState();
    await old.engine.sync();
    expect(server.words.get(house.id)).toMatchObject({ meaning: 'căn nhà', part_of_speech: 'verb' });
    expect(server.deleted).toEqual([]);
  });

  it('a word V1.1 backed up keeps the meanings the current app adds to it', async () => {
    const server = new CompatServer();
    const old = await v11Install(server);
    const light = await old.words.add({ word: 'light', meaning: 'nhẹ', verificationStatus: 'unverified' });
    await old.engine.sync();

    const app = await currentInstall(server);
    await app.engine.sync();
    await app.words.update(light.id, { partOfSpeech: 'adjective' });
    const lamp = await add(app.words, 'light', 'ánh sáng', 'noun');
    await app.engine.sync();

    // Back on V1.1: "light" now has two rows, so V1.1 no longer sees it and
    // keeps re-uploading its own copy, which is older and changes nothing.
    await old.engine.resetSyncState();
    for (let i = 0; i < 3; i++) {
      await old.engine.sync();
    }
    expect(server.deleted).toEqual([]);
    expect(server.words.get(light.id)).toMatchObject({ meaning: 'nhẹ', part_of_speech: 'adjective' });
    expect(server.words.get(lamp.id)).toMatchObject({ meaning: 'ánh sáng', part_of_speech: 'noun' });
    // V1.1 still shows its own copy.
    expect(describeWords(await old.words.list())).toEqual(['light · nhẹ']);

    const again = await currentInstall(server);
    await again.engine.sync();
    expect((await again.words.findSenses('light')).map(w => `${w.partOfSpeech} · ${w.meaning}`).sort()).toEqual([
      'adjective · nhẹ',
      'noun · ánh sáng',
    ]);
  });

  it('a word deleted on V1.1 goes, and only that row', async () => {
    const server = new CompatServer();
    const { house, runVerb, runNoun } = await currentBackup(server);
    const old = await v11Install(server);
    await old.engine.sync();
    await old.words.remove(house.id);
    await old.engine.sync();
    expect(server.deleted).toEqual([house.id]);
    expect(server.words.has(runVerb.id) && server.words.has(runNoun.id)).toBe(true);
  });
});
