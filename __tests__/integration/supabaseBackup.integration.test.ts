/**
 * End-to-end backup against a real Supabase stack (Auth + PostgREST + RLS),
 * driving the app's own sync code with separate SQLite databases as installs.
 * Skipped unless SUPABASE_TEST_URL and SUPABASE_TEST_ANON_KEY are set:
 *
 *   SUPABASE_TEST_URL=http://127.0.0.1:54321 \
 *   SUPABASE_TEST_ANON_KEY=<publishable or anon key> \
 *   npx jest __tests__/integration
 *
 * Every run signs in fresh anonymous users and only touches their rows.
 */
import { CloudBackup } from '../../src/data/sync/CloudBackup';
import { SqliteVocabularyRepository } from '../../src/data/repositories/VocabularyRepository';
import { SqliteQuizHistoryRepository } from '../../src/data/repositories/QuizHistoryRepository';
import { AuthSessionManager, SupabaseAuthClient } from '../../src/data/sync/supabaseAuth';
import { SupabaseSyncApi } from '../../src/data/sync/supabaseSyncApi';
import { SyncEngine } from '../../src/data/sync/SyncEngine';
import { SyncMetaStore } from '../../src/data/sync/syncMetaStore';
import type { SqlDatabase } from '../../src/data/database/types';
import type { QuizResult } from '../../src/domain/quiz/types';
import { uuidv4 } from '../../src/shared/utils/uuid';
import { MemorySecureStore } from '../../src/test-utils/memorySecureStore';
import { createMigratedTestDatabase } from '../../src/test-utils/sqliteTestDatabase';

const url = process.env.SUPABASE_TEST_URL;
const anonKey = process.env.SUPABASE_TEST_ANON_KEY;
const describeLive = url && anonKey ? describe : describe.skip;

const dbs: SqlDatabase[] = [];

async function install() {
  const db = await createMigratedTestDatabase();
  dbs.push(db);
  const network = { online: true };
  // A switchable network, so "airplane mode" can be simulated per install.
  const fetchImpl = (input: string, init?: RequestInit) =>
    network.online ? fetch(input, init) : Promise.reject(new TypeError('Network request failed'));
  const secure = new MemorySecureStore();
  const sessions = new AuthSessionManager(
    secure,
    new SupabaseAuthClient({ url: url!, anonKey: anonKey!, fetchImpl }),
  );
  const api = new SupabaseSyncApi({
    url: url!,
    anonKey: anonKey!,
    getAccessToken: async () => (await sessions.getSession()).accessToken,
    refreshAccessToken: async rejected => (await sessions.refreshNow(rejected)).accessToken,
    fetchImpl,
  });
  const meta = new SyncMetaStore(db);
  return {
    db,
    api,
    network,
    sessions,
    backup: new CloudBackup(new SyncEngine(db, api), sessions, api, meta, secure),
    words: new SqliteVocabularyRepository(db),
    history: new SqliteQuizHistoryRepository(db),
  };
}

/** Direct table access with the install's JWT, bypassing the sync functions. */
async function rest(app: Awaited<ReturnType<typeof install>>, path: string, init: RequestInit = {}) {
  const { accessToken } = await app.sessions.getSession();
  return fetch(`${url}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: anonKey!,
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      ...(init.headers ?? {}),
    },
  });
}

function quiz(wordId: string, word: string, meaning: string): QuizResult {
  return {
    sessionId: uuidv4(),
    mode: 'en_to_vi',
    questionCount: 1,
    correctCount: 1,
    totalScore: 900,
    startedAt: '2026-10-31T10:00:00.000Z',
    completedAt: '2026-10-31T10:00:10.000Z',
    answers: [
      {
        questionId: uuidv4(),
        wordId,
        questionType: 'en_to_vi',
        prompt: word,
        selectedIndex: 0,
        selectedAnswer: meaning,
        correctAnswer: meaning,
        outcome: 'correct',
        responseTimeMs: 3000,
        points: 900,
        answeredAt: '2026-10-31T10:00:03.000Z',
      },
    ],
  };
}

// Words must be letters only, so test words are numbered a..o.
const WORDS: Array<[string, string]> = Array.from({ length: 15 }, (_, i) => [
  `qa-word-${'abcdefghijklmno'[i]}`,
  `nghĩa thử ${i + 1}`,
]);

describeLive('Supabase backup (live)', () => {
  afterAll(() => dbs.forEach(db => db.close()));

  it('gives signed-out clients (key only, no session) nothing', async () => {
    const asAnon = (path: string, init: RequestInit = {}) =>
      fetch(`${url}/rest/v1/${path}`, {
        ...init,
        headers: { apikey: anonKey!, 'Content-Type': 'application/json' },
      });
    for (const fn of ['sync_pull', 'sync_pull_v2', 'create_recovery_code']) {
      expect((await asAnon(`rpc/${fn}`, { method: 'POST', body: '{}' })).status).toBe(401);
    }
    expect(
      (await asAnon('rpc/redeem_recovery_code', {
        method: 'POST',
        body: JSON.stringify({ p_code: '0000-0000-0000-0000' }),
      })).status,
    ).toBe(401);
    expect((await asAnon('words?select=id')).status).toBe(401);
  });

  it('syncs online and offline changes, restores with a code and isolates users', async () => {
    const phone = await install();

    // 1-4. Anonymous user, 10 words, synced and all on the server.
    for (const [word, meaning] of WORDS.slice(0, 10)) {
      await phone.words.add({ word, meaning, verificationStatus: 'unverified' });
    }
    await phone.backup.syncNow();
    const userId = (await phone.sessions.getSession()).userId;
    expect((await phone.api.pull()).words).toHaveLength(10);
    expect(await phone.backup.getStatus()).toMatchObject({ pendingChanges: 0 });

    // 5-8. Offline: 5 more words; nothing is lost or marked as backed up.
    phone.network.online = false;
    for (const [word, meaning] of WORDS.slice(10)) {
      await phone.words.add({ word, meaning, verificationStatus: 'unverified' });
    }
    await expect(phone.backup.syncNow()).rejects.toThrow();
    expect(await phone.backup.getStatus()).toMatchObject({ pendingChanges: 5 });
    phone.network.online = true;
    await phone.backup.syncNow();
    expect((await phone.api.pull()).words).toHaveLength(15);

    // 9-12. Edit one word and delete another (offline), then sync: exact, no duplicates.
    const local = await phone.words.list();
    const edited = local.find(w => w.word === 'qa-word-c')!;
    const deleted = local.find(w => w.word === 'qa-word-g')!;
    await phone.words.update(edited.id, { meaning: 'nghĩa đã sửa' });
    phone.network.online = false;
    await phone.words.remove(deleted.id);
    await expect(phone.backup.syncNow()).rejects.toThrow();
    phone.network.online = true;
    await phone.backup.syncNow();
    await phone.backup.syncNow();
    const server = (await phone.api.pull()).words;
    expect(server).toHaveLength(14);
    expect(new Set(server.map(w => w.id)).size).toBe(14);
    expect(new Set(server.map(w => w.normalized_word)).size).toBe(14);
    expect(server.find(w => w.id === edited.id)?.meaning).toBe('nghĩa đã sửa');
    expect(server.find(w => w.id === deleted.id)).toBeUndefined();
    expect(await phone.words.getById(deleted.id)).toBeNull();

    // 13. Quiz history goes up with its answers.
    const house = local.find(w => w.word === 'qa-word-a')!;
    const result = quiz(house.id, house.word, house.meaning);
    await phone.history.saveResult(result);
    await phone.backup.syncNow();
    const sessions = (await phone.api.pull()).sessions;
    expect(sessions).toEqual([
      expect.objectContaining({ id: result.sessionId, total_score: 900, answers: [expect.anything()] }),
    ]);

    // 15. Another anonymous user sees and changes nothing of it, even via raw REST.
    const stranger = await install();
    await stranger.backup.syncNow();
    expect(await stranger.api.pull()).toEqual({ words: [], sessions: [] });
    expect(await (await rest(stranger, 'words?select=id')).json()).toEqual([]);
    expect(await (await rest(stranger, `words?id=eq.${house.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ meaning: 'hacked' }),
    })).json()).toEqual([]);
    expect(await (await rest(stranger, `words?id=eq.${house.id}`, { method: 'DELETE' })).json()).toEqual([]);
    const forged = await rest(stranger, 'words', {
      method: 'POST',
      body: JSON.stringify({
        user_id: userId,
        id: uuidv4(),
        word: 'forged',
        normalized_word: 'forged',
        meaning: 'x',
        verification_status: 'unverified',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }),
    });
    expect(forged.status).toBe(403);
    expect(await stranger.backup.restore('0000-0000-0000-0000')).toEqual({ status: 'invalid_code' });
    expect((await phone.api.pull()).words.find(w => w.id === house.id)?.meaning).toBe(house.meaning);

    // 14. A separate test install restores everything with the recovery code.
    const code = (await phone.backup.getStatus()).recoveryCode!;
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3}$/);
    const reinstalled = await install();
    expect(await reinstalled.backup.restore(code)).toEqual({
      status: 'restored',
      words: 14,
      sessions: 1,
    });
    const restored = await reinstalled.words.list();
    expect(restored).toHaveLength(14);
    expect(restored.find(w => w.id === edited.id)?.meaning).toBe('nghĩa đã sửa');
    expect(await reinstalled.history.getResult(result.sessionId)).toMatchObject({
      totalScore: 900,
      answers: [{ prompt: house.word }],
    });

    // The old install is retired: it cannot read the backup and does not re-upload.
    await phone.words.add({ word: 'after-transfer', meaning: 'x', verificationStatus: 'unverified' });
    await phone.backup.syncNow();
    expect(await phone.backup.getStatus()).toMatchObject({ transferred: true });
    expect((await rest(phone, 'words?select=id')).status).toBe(200);
    expect(await (await rest(phone, 'words?select=id')).json()).toEqual([]);
    expect((await reinstalled.api.pull()).words).toHaveLength(14);

    // The new owner keeps syncing, and a forced token refresh keeps the account.
    const before = await reinstalled.sessions.getSession();
    const after = await reinstalled.sessions.refreshNow(before.accessToken);
    expect(after.userId).toBe(before.userId);
    expect(after.refreshToken).not.toBe(before.refreshToken);
    await reinstalled.backup.syncNow();
    expect(await reinstalled.backup.getStatus()).toMatchObject({ pendingChanges: 0, transferred: false });
  }, 60_000);

  it('backs up and restores several meanings and word classes without losing quiz history', async () => {
    const phone = await install();
    const add = (app: typeof phone, word: string, meaning: string, partOfSpeech: 'verb' | 'noun' | null) =>
      app.words.add({ word, meaning, partOfSpeech, verificationStatus: 'unverified' });
    const verb = await add(phone, 'qa-run', 'chạy', 'verb');
    const noun = await add(phone, 'qa-run', 'cuộc chạy', 'noun');
    const plain = await add(phone, 'qa-run', 'điều hành', null);
    const cat = await add(phone, 'qa-cat', 'con mèo', 'noun');
    const result = quiz(noun.id, noun.word, noun.meaning);
    await phone.history.saveResult(result);
    await phone.backup.syncNow();

    const server = (await phone.api.pull()).words;
    expect(Object.fromEntries(server.map(w => [w.id, w.part_of_speech]))).toEqual({
      [verb.id]: 'verb',
      [noun.id]: 'noun',
      [plain.id]: null,
      [cat.id]: 'noun',
    });
    // A V1.1 app pulling with sync_pull only sees words with one meaning.
    const v1 = (await (await rest(phone, 'rpc/sync_pull', { method: 'POST', body: '{}' })).json()) as {
      words: Array<{ id: string }>;
    };
    expect(v1.words.map(w => w.id)).toEqual([cat.id]);

    // A reinstall re-adds one meaning before restoring.
    const code = (await phone.backup.getStatus()).recoveryCode!;
    const reinstalled = await install();
    const again = await add(reinstalled, 'qa-run', 'Chạy', 'verb');
    expect(await reinstalled.backup.restore(code)).toMatchObject({ status: 'restored' });
    await reinstalled.backup.syncNow();

    const restored = await reinstalled.words.list();
    expect(restored.map(w => w.id).sort()).toEqual([again.id, noun.id, plain.id, cat.id].sort());
    expect(restored.find(w => w.id === plain.id)?.partOfSpeech).toBeNull();
    expect((await reinstalled.api.pull()).words.map(w => w.id).sort()).toEqual(
      [again.id, noun.id, plain.id, cat.id].sort(),
    );
    expect(await reinstalled.history.getResult(result.sessionId)).toMatchObject({
      answers: [{ wordId: noun.id, prompt: 'qa-run', correctAnswer: 'cuộc chạy' }],
    });
  }, 60_000);
});
