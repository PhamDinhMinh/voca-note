import {
  AccountTransferredError,
  RecoveryApi,
  RedeemResult,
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
  /** Access token of the signed-in (anonymous) user. */
  getAccessToken: () => Promise<string>;
  /** Fresh access token after the server rejected `rejected`. */
  refreshAccessToken: (rejected: string) => Promise<string>;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
}

/**
 * Calls the sync and recovery Postgres functions through Supabase's REST
 * endpoint (/rest/v1/rpc/<name>) as the signed-in user, so row-level
 * security decides what each call can touch. Plain fetch keeps the app free
 * of the Supabase SDK and its polyfills.
 *
 * Word sync uses the _v2 functions, which carry word classes and every
 * meaning of a word. They only exist once the multiple-meanings migration is
 * applied; until then sync fails and local changes stay pending rather than
 * reaching the server without their word class.
 */
export class SupabaseSyncApi implements SyncApi, RecoveryApi {
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchLike;
  private readonly timeoutMs: number;

  constructor(private readonly options: SupabaseSyncApiOptions) {
    this.baseUrl = options.url.replace(/\/+$/, '');
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
    this.timeoutMs = options.timeoutMs ?? DEFAULT_SYNC_TIMEOUT_MS;
  }

  async pushWords(words: RemoteWord[]): Promise<void> {
    await this.rpc('sync_push_words_v2', { p_words: words });
  }

  async deleteWords(ids: string[]): Promise<void> {
    await this.rpc('sync_delete_words', { p_ids: ids });
  }

  async pushQuizSessions(sessions: RemoteQuizSession[]): Promise<void> {
    await this.rpc('sync_push_quiz_sessions', { p_sessions: sessions });
  }

  async pull(): Promise<RemoteSnapshot> {
    const body = (await this.rpc('sync_pull_v2', {})) as Partial<RemoteSnapshot> | null;
    if (!body || !Array.isArray(body.words) || !Array.isArray(body.sessions)) {
      throw new SyncRequestError('Malformed sync_pull_v2 response');
    }
    return { words: body.words, sessions: body.sessions };
  }

  async createRecoveryCode(): Promise<string> {
    const code = await this.rpc('create_recovery_code', {});
    if (typeof code !== 'string' || !code) {
      throw new SyncRequestError('Malformed create_recovery_code response');
    }
    return code;
  }

  async redeemRecoveryCode(code: string): Promise<RedeemResult> {
    const body = (await this.rpc('redeem_recovery_code', { p_code: code })) as {
      status?: string;
      words?: number;
      sessions?: number;
    } | null;
    switch (body?.status) {
      case 'restored':
        return { status: 'restored', words: Number(body.words), sessions: Number(body.sessions) };
      case 'invalid_code':
        return { status: 'invalid_code' };
      case 'rate_limited':
        return { status: 'rate_limited' };
      default:
        throw new SyncRequestError('Malformed redeem_recovery_code response');
    }
  }

  private async rpc(name: string, params: Record<string, unknown>): Promise<unknown> {
    const token = await this.options.getAccessToken();
    let response = await this.send(name, params, token);
    if (response.status === 401) {
      // Revoked or expired early: refresh once and retry.
      response = await this.send(name, params, await this.options.refreshAccessToken(token));
    }
    if (!response.ok) {
      const body = await response.text().catch(() => '');
      // Only PostgREST's error message is inspected; it never carries tokens or codes.
      if (/"message"\s*:\s*"account_transferred"/.test(body)) {
        throw new AccountTransferredError();
      }
      throw new SyncRequestError(`${name} returned HTTP ${response.status}`, response.status);
    }
    // void functions answer 204 No Content.
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  }

  private async send(
    name: string,
    params: Record<string, unknown>,
    accessToken: string,
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await this.fetchImpl(`${this.baseUrl}/rest/v1/rpc/${name}`, {
        method: 'POST',
        headers: {
          apikey: this.options.anonKey,
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(params),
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
  }
}
