import {
  RemoteQuizSession,
  RemoteSnapshot,
  RemoteWord,
  SyncApi,
  SyncRequestError,
} from './types';

export const DEFAULT_SYNC_TIMEOUT_MS = 15_000;

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface SupabaseSyncApiOptions {
  /** Project URL, e.g. https://abcd.supabase.co */
  url: string;
  /** The project's public anon key. */
  anonKey: string;
  deviceId: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
}

/**
 * Calls the sync_* Postgres functions through Supabase's REST endpoint
 * (/rest/v1/rpc/<name>). Plain fetch keeps the app free of the Supabase SDK
 * and its polyfills.
 */
export class SupabaseSyncApi implements SyncApi {
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchLike;
  private readonly timeoutMs: number;

  constructor(private readonly options: SupabaseSyncApiOptions) {
    this.baseUrl = options.url.replace(/\/+$/, '');
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
    this.timeoutMs = options.timeoutMs ?? DEFAULT_SYNC_TIMEOUT_MS;
  }

  async pushWords(words: RemoteWord[]): Promise<void> {
    await this.rpc('sync_push_words', { p_words: words });
  }

  async deleteWords(ids: string[]): Promise<void> {
    await this.rpc('sync_delete_words', { p_ids: ids });
  }

  async pushQuizSessions(sessions: RemoteQuizSession[]): Promise<void> {
    await this.rpc('sync_push_quiz_sessions', { p_sessions: sessions });
  }

  async pull(): Promise<RemoteSnapshot> {
    const body = (await this.rpc('sync_pull', {})) as Partial<RemoteSnapshot> | null;
    if (!body || !Array.isArray(body.words) || !Array.isArray(body.sessions)) {
      throw new SyncRequestError('Malformed sync_pull response');
    }
    return { words: body.words, sessions: body.sessions };
  }

  private async rpc(name: string, params: Record<string, unknown>): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}/rest/v1/rpc/${name}`, {
        method: 'POST',
        headers: {
          apikey: this.options.anonKey,
          Authorization: `Bearer ${this.options.anonKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ p_device_id: this.options.deviceId, ...params }),
        // RN's global AbortSignal type differs from the DOM lib's RequestInit typing.
        signal: controller.signal as RequestInit['signal'],
      });
    } catch (error) {
      throw new SyncRequestError(
        controller.signal.aborted ? `${name} timed out` : `${name} failed: ${String(error)}`,
      );
    } finally {
      clearTimeout(timer);
    }
    if (!response.ok) {
      throw new SyncRequestError(`${name} returned HTTP ${response.status}`, response.status);
    }
    // void functions answer 204 No Content.
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  }
}
