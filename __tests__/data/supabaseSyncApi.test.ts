import { SupabaseSyncApi } from '../../src/data/sync/supabaseSyncApi';
import { AccountTransferredError, SyncRequestError } from '../../src/data/sync/types';

function response(status: number, body = ''): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => body,
  } as Response;
}

function createApi(fetchImpl: jest.Mock, refreshAccessToken = jest.fn().mockResolvedValue('fresh')) {
  return new SupabaseSyncApi({
    url: 'https://demo.supabase.co/',
    anonKey: 'anon-key',
    getAccessToken: async () => 'user-jwt',
    refreshAccessToken,
    fetchImpl,
  });
}

describe('SupabaseSyncApi', () => {
  it('calls the RPC endpoint as the signed-in user, with no device identifier', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(response(204));
    await createApi(fetchImpl).deleteWords(['a', 'b']);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://demo.supabase.co/rest/v1/rpc/sync_delete_words');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({
      apikey: 'anon-key',
      Authorization: 'Bearer user-jwt',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(init.body)).toEqual({ p_ids: ['a', 'b'] });
  });

  it('refreshes the token once and retries after a 401', async () => {
    const refresh = jest.fn().mockResolvedValue('fresh-jwt');
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(response(401))
      .mockResolvedValueOnce(response(204));
    await createApi(fetchImpl, refresh).pushWords([]);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledWith('user-jwt');
    expect(fetchImpl.mock.calls[1][1].headers.Authorization).toBe('Bearer fresh-jwt');

    const stillDenied = jest.fn().mockResolvedValue(response(401));
    await expect(createApi(stillDenied).pushWords([])).rejects.toMatchObject({ status: 401 });
    expect(stillDenied).toHaveBeenCalledTimes(2);
  });

  it('returns the pulled snapshot, with every meaning, from sync_pull_v2', async () => {
    const snapshot = { words: [{ id: 'w1', part_of_speech: 'verb' }], sessions: [] };
    const fetchImpl = jest.fn().mockResolvedValue(response(200, JSON.stringify(snapshot)));
    await expect(createApi(fetchImpl).pull()).resolves.toEqual(snapshot);
    // sync_pull hides words with several meanings from V1.1 apps.
    expect(fetchImpl.mock.calls[0][0]).toMatch(/\/rpc\/sync_pull_v2$/);
  });

  it('pushes words with their word class through sync_push_words_v2', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(response(204));
    const word = {
      id: 'w1',
      word: 'run',
      normalized_word: 'run',
      meaning: 'chạy',
      part_of_speech: 'verb' as const,
      phonetic: null,
      verification_status: 'unverified' as const,
      created_at: '2026-10-31T00:00:00.000Z',
      updated_at: '2026-10-31T00:00:00.000Z',
    };
    await createApi(fetchImpl).pushWords([word]);
    const [url, init] = fetchImpl.mock.calls[0];
    // The v1 function would drop the word class; a server without v2 fails
    // the sync instead, so the change stays pending.
    expect(url).toBe('https://demo.supabase.co/rest/v1/rpc/sync_push_words_v2');
    expect(JSON.parse(init.body)).toEqual({ p_words: [word] });
  });

  it('fails, rather than silently falling back, on a server without the v2 functions', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(response(404, '{"code":"PGRST202"}'));
    await expect(createApi(fetchImpl).pushWords([])).rejects.toMatchObject({ status: 404 });
    await expect(createApi(fetchImpl).pull()).rejects.toMatchObject({ status: 404 });
  });

  it('rejects a malformed snapshot', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(response(200, '{"words":null}'));
    await expect(createApi(fetchImpl).pull()).rejects.toBeInstanceOf(SyncRequestError);
  });

  it('creates and redeems recovery codes', async () => {
    const create = jest.fn().mockResolvedValue(response(200, '"ABCD-EFGH-JKMN-PQRS"'));
    await expect(createApi(create).createRecoveryCode()).resolves.toBe('ABCD-EFGH-JKMN-PQRS');

    const redeem = jest
      .fn()
      .mockResolvedValueOnce(response(200, '{"status":"restored","words":3,"sessions":1}'))
      .mockResolvedValueOnce(response(200, '{"status":"invalid_code"}'))
      .mockResolvedValueOnce(response(200, '{"status":"rate_limited"}'))
      .mockResolvedValueOnce(response(200, '{"status":"surprise"}'));
    const api = createApi(redeem);
    await expect(api.redeemRecoveryCode('ABCD-EFGH-JKMN-PQRS')).resolves.toEqual({
      status: 'restored',
      words: 3,
      sessions: 1,
    });
    expect(JSON.parse(redeem.mock.calls[0][1].body)).toEqual({ p_code: 'ABCD-EFGH-JKMN-PQRS' });
    await expect(api.redeemRecoveryCode('x')).resolves.toEqual({ status: 'invalid_code' });
    await expect(api.redeemRecoveryCode('x')).resolves.toEqual({ status: 'rate_limited' });
    await expect(api.redeemRecoveryCode('x')).rejects.toBeInstanceOf(SyncRequestError);
  });

  it('recognises a backup that moved to another install', async () => {
    const fetchImpl = jest
      .fn()
      .mockResolvedValue(
        response(400, '{"code":"P0001","details":null,"hint":null,"message":"account_transferred"}'),
      );
    await expect(createApi(fetchImpl).pull()).rejects.toBeInstanceOf(AccountTransferredError);
  });

  it('turns HTTP and network failures into SyncRequestError', async () => {
    const http = jest.fn().mockResolvedValue(response(500, '{"message":"boom"}'));
    await expect(createApi(http).pushWords([])).rejects.toMatchObject({
      name: 'SyncRequestError',
      status: 500,
    });

    const offline = jest.fn().mockRejectedValue(new TypeError('Network request failed'));
    await expect(createApi(offline).pushQuizSessions([])).rejects.toThrow(
      /sync_push_quiz_sessions failed/,
    );
  });
});
