/**
 * End-to-end backup against a real Supabase stack (Auth + PostgREST + RLS).
 * Skipped unless SUPABASE_TEST_URL and SUPABASE_TEST_ANON_KEY are set, e.g.
 * against `supabase start`:
 *
 *   SUPABASE_TEST_URL=http://127.0.0.1:54321 \
 *   SUPABASE_TEST_ANON_KEY=<ANON_KEY from `supabase status`> \
 *   npx jest __tests__/integration
 */
import { CloudBackup } from '../../src/data/sync/CloudBackup';
import { SqliteVocabularyRepository } from '../../src/data/repositories/VocabularyRepository';
import { SqliteQuizHistoryRepository } from '../../src/data/repositories/QuizHistoryRepository';
import { AuthSessionManager, SupabaseAuthClient } from '../../src/data/sync/supabaseAuth';
import { SupabaseSyncApi } from '../../src/data/sync/supabaseSyncApi';
import { SyncEngine } from '../../src/data/sync/SyncEngine';
import { SyncMetaStore } from '../../src/data/sync/syncMetaStore';
import type { SqlDatabase } from '../../src/data/database/types';
import { createMigratedTestDatabase } from '../../src/test-utils/sqliteTestDatabase';

const url = process.env.SUPABASE_TEST_URL;
const anonKey = process.env.SUPABASE_TEST_ANON_KEY;
const describeLive = url && anonKey ? describe : describe.skip;

async function install() {
  const db = await createMigratedTestDatabase();
  const meta = new SyncMetaStore(db);
  const sessions = new AuthSessionManager(
    meta,
    new SupabaseAuthClient({ url: url!, anonKey: anonKey! }),
  );
  const api = new SupabaseSyncApi({
    url: url!,
    anonKey: anonKey!,
    getAccessToken: async () => (await sessions.getSession()).accessToken,
    refreshAccessToken: async () => (await sessions.refreshNow()).accessToken,
  });
  return {
    db,
    api,
    sessions,
    backup: new CloudBackup(new SyncEngine(db, api), sessions, api, meta),
    words: new SqliteVocabularyRepository(db),
    history: new SqliteQuizHistoryRepository(db),
  };
}

describeLive('Supabase backup (live)', () => {
  const dbs: SqlDatabase[] = [];
  afterAll(() => dbs.forEach(db => db.close()));

  it('backs up, keeps installs apart and restores with a recovery code', async () => {
    const first = await install();
    const other = await install();
    dbs.push(first.db, other.db);

    const house = await first.words.add({
      word: 'house',
      meaning: 'ngôi nhà',
      verificationStatus: 'unverified',
    });
    await first.history.saveResult({
      sessionId: '7d0c6b52-3c8f-4b0e-9a51-1f0e8f2f6a10',
      mode: 'en_to_vi',
      questionCount: 1,
      correctCount: 1,
      totalScore: 900,
      startedAt: '2026-10-30T10:00:00.000Z',
      completedAt: '2026-10-30T10:00:10.000Z',
      answers: [
        {
          questionId: 'q',
          wordId: house.id,
          questionType: 'en_to_vi',
          prompt: 'house',
          selectedIndex: 0,
          selectedAnswer: 'ngôi nhà',
          correctAnswer: 'ngôi nhà',
          outcome: 'correct',
          responseTimeMs: 3000,
          points: 900,
          answeredAt: '2026-10-30T10:00:03.000Z',
        },
      ],
    });
    await first.backup.syncNow();
    const code = (await first.backup.getStatus()).recoveryCode;
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3}$/);

    // Another anonymous install cannot see the first one's backup.
    await other.backup.syncNow();
    expect((await other.sessions.getSession()).userId).not.toBe(
      (await first.sessions.getSession()).userId,
    );
    expect(await other.api.pull()).toEqual({ words: [], sessions: [] });
    expect(await other.backup.restore('0000-0000-0000-0000')).toEqual({ status: 'invalid_code' });

    // Reinstall: new database, new anonymous account, then the recovery code.
    const reinstalled = await install();
    dbs.push(reinstalled.db);
    expect(await reinstalled.backup.restore(code!)).toEqual({
      status: 'restored',
      words: 1,
      sessions: 1,
    });
    expect(await reinstalled.words.list()).toEqual([house]);
    expect(
      await reinstalled.history.getResult('7d0c6b52-3c8f-4b0e-9a51-1f0e8f2f6a10'),
    ).toMatchObject({ totalScore: 900, answers: [{ prompt: 'house', wordId: house.id }] });

    // The old account is empty now; edits keep flowing to the new one.
    expect(await first.api.pull()).toEqual({ words: [], sessions: [] });
    await reinstalled.words.update(house.id, { meaning: 'căn nhà' });
    await reinstalled.backup.syncNow();
    expect((await reinstalled.api.pull()).words).toEqual([
      expect.objectContaining({ id: house.id, meaning: 'căn nhà' }),
    ]);

    // A forced token refresh keeps the same account.
    const before = await reinstalled.sessions.getSession();
    const after = await reinstalled.sessions.refreshNow();
    expect(after.userId).toBe(before.userId);
    expect(after.refreshToken).not.toBe(before.refreshToken);
    await reinstalled.backup.syncNow();
  }, 30_000);
});
