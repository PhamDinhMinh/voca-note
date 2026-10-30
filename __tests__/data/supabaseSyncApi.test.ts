import { SupabaseSyncApi } from '../../src/data/sync/supabaseSyncApi';
import { SyncRequestError } from '../../src/data/sync/types';

function response(status: number, body = ''): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => body,
  } as Response;
}

function createApi(fetchImpl: jest.Mock) {
  return new SupabaseSyncApi({
    url: 'https://demo.supabase.co/',
    anonKey: 'anon-key',
    deviceId: 'device-1234',
    fetchImpl,
  });
}

describe('SupabaseSyncApi', () => {
  it('calls the RPC endpoint with the device ID and anon key', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(response(204));
    await createApi(fetchImpl).deleteWords(['a', 'b']);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://demo.supabase.co/rest/v1/rpc/sync_delete_words');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({
      apikey: 'anon-key',
      Authorization: 'Bearer anon-key',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(init.body)).toEqual({ p_device_id: 'device-1234', p_ids: ['a', 'b'] });
  });

  it('returns the pulled snapshot', async () => {
    const snapshot = { words: [{ id: 'w1' }], sessions: [] };
    const fetchImpl = jest.fn().mockResolvedValue(response(200, JSON.stringify(snapshot)));
    await expect(createApi(fetchImpl).pull()).resolves.toEqual(snapshot);
    expect(fetchImpl.mock.calls[0][0]).toMatch(/\/rpc\/sync_pull$/);
  });

  it('rejects a malformed snapshot', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(response(200, '{"words":null}'));
    await expect(createApi(fetchImpl).pull()).rejects.toBeInstanceOf(SyncRequestError);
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
