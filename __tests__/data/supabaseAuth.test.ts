import {
  AuthClient,
  AuthSession,
  AuthSessionManager,
  InvalidRefreshTokenError,
  SupabaseAuthClient,
} from '../../src/data/sync/supabaseAuth';
import { SyncMetaStore } from '../../src/data/sync/syncMetaStore';
import type { SqlDatabase } from '../../src/data/database/types';
import { createMigratedTestDatabase } from '../../src/test-utils/sqliteTestDatabase';

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

const TOKENS = {
  access_token: 'jwt',
  refresh_token: 'refresh',
  expires_at: 2_000_000_000,
  user: { id: 'user-1', is_anonymous: true },
};

describe('SupabaseAuthClient', () => {
  it('signs in anonymously with the anon key only', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(jsonResponse(200, TOKENS));
    const client = new SupabaseAuthClient({ url: 'https://demo.supabase.co', anonKey: 'anon', fetchImpl });
    await expect(client.signInAnonymously()).resolves.toEqual({
      accessToken: 'jwt',
      refreshToken: 'refresh',
      expiresAt: 2_000_000_000,
      userId: 'user-1',
    });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://demo.supabase.co/auth/v1/signup');
    expect(init.headers.apikey).toBe('anon');
    expect(init.headers.Authorization).toBeUndefined();
    expect(JSON.parse(init.body)).toEqual({});
  });

  it('refreshes, and reports a rejected refresh token distinctly', async () => {
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, TOKENS))
      .mockResolvedValueOnce(jsonResponse(400, { error_code: 'refresh_token_not_found' }))
      .mockResolvedValueOnce(jsonResponse(503, {}));
    const client = new SupabaseAuthClient({ url: 'https://demo.supabase.co', anonKey: 'anon', fetchImpl });
    await expect(client.refresh('old')).resolves.toMatchObject({ userId: 'user-1' });
    expect(fetchImpl.mock.calls[0][0]).toBe(
      'https://demo.supabase.co/auth/v1/token?grant_type=refresh_token',
    );
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).toEqual({ refresh_token: 'old' });
    await expect(client.refresh('old')).rejects.toBeInstanceOf(InvalidRefreshTokenError);
    const outage = client.refresh('old');
    await expect(outage).rejects.toMatchObject({ status: 503 });
    await expect(outage).rejects.not.toBeInstanceOf(InvalidRefreshTokenError);
  });

  it('rejects a response without tokens', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(jsonResponse(200, { user: {} }));
    const client = new SupabaseAuthClient({ url: 'https://x', anonKey: 'anon', fetchImpl });
    await expect(client.signInAnonymously()).rejects.toThrow('Malformed auth response');
  });
});

describe('AuthSessionManager', () => {
  let db: SqlDatabase;
  let store: SyncMetaStore;
  let nowMs: number;
  let issued: number;
  let auth: jest.Mocked<AuthClient>;

  function session(userId: string, expiresAt: number): AuthSession {
    issued++;
    return { accessToken: `jwt-${issued}`, refreshToken: `refresh-${issued}`, expiresAt, userId };
  }

  beforeEach(async () => {
    db = await createMigratedTestDatabase();
    store = new SyncMetaStore(db);
    nowMs = 1_000_000_000_000;
    issued = 0;
    auth = {
      signInAnonymously: jest.fn(async () => session('user-1', nowMs / 1000 + 3600)),
      refresh: jest.fn(async (_token: string) => session('user-1', nowMs / 1000 + 3600)),
    };
  });

  afterEach(() => db.close());

  const manager = () => new AuthSessionManager(store, auth, () => nowMs);

  it('signs in once and keeps the session across restarts', async () => {
    const first = await manager().getSession();
    expect(auth.signInAnonymously).toHaveBeenCalledTimes(1);
    expect(await manager().getSession()).toEqual(first);
    expect(auth.signInAnonymously).toHaveBeenCalledTimes(1);
  });

  it('refreshes shortly before expiry, only once for concurrent callers', async () => {
    const sessions = manager();
    await sessions.getSession();
    nowMs += 3_550_000;
    const [a, b] = await Promise.all([sessions.getSession(), sessions.getSession()]);
    expect(auth.refresh).toHaveBeenCalledTimes(1);
    expect(auth.refresh).toHaveBeenCalledWith('refresh-1');
    expect(a.accessToken).toBe('jwt-2');
    expect(b).toEqual(a);
  });

  it('starts a new anonymous account when the refresh token is rejected', async () => {
    const sessions = manager();
    await sessions.getSession();
    auth.refresh.mockRejectedValueOnce(new InvalidRefreshTokenError(400));
    auth.signInAnonymously.mockImplementationOnce(async () => session('user-2', nowMs / 1000 + 3600));
    expect((await sessions.refreshNow()).userId).toBe('user-2');
  });

  it('keeps the session when refreshing fails for another reason', async () => {
    const sessions = manager();
    await sessions.getSession();
    auth.refresh.mockRejectedValueOnce(new Error('offline'));
    await expect(sessions.refreshNow()).rejects.toThrow('offline');
    expect(auth.signInAnonymously).toHaveBeenCalledTimes(1);
    expect((await store.getJson<AuthSession>('auth_session'))?.refreshToken).toBe('refresh-1');
  });
});
