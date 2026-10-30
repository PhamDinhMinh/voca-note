import type { SyncMetaStore } from './syncMetaStore';
import { SyncRequestError } from './types';

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  /** Unix time in seconds. */
  expiresAt: number;
  userId: string;
}

/** The refresh token was rejected; only a new sign-in can recover. */
export class InvalidRefreshTokenError extends SyncRequestError {
  constructor(status: number) {
    super('Refresh token rejected', status);
    this.name = 'InvalidRefreshTokenError';
  }
}

export interface AuthClient {
  signInAnonymously(): Promise<AuthSession>;
  refresh(refreshToken: string): Promise<AuthSession>;
}

export interface SupabaseAuthClientOptions {
  url: string;
  anonKey: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
}

/** Minimal client for Supabase Auth (GoTrue) anonymous sessions over fetch. */
export class SupabaseAuthClient implements AuthClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchLike;
  private readonly timeoutMs: number;

  constructor(private readonly options: SupabaseAuthClientOptions) {
    this.baseUrl = options.url.replace(/\/+$/, '');
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  signInAnonymously(): Promise<AuthSession> {
    return this.request('/auth/v1/signup', {});
  }

  async refresh(refreshToken: string): Promise<AuthSession> {
    try {
      return await this.request('/auth/v1/token?grant_type=refresh_token', {
        refresh_token: refreshToken,
      });
    } catch (error) {
      if (error instanceof SyncRequestError && (error.status === 400 || error.status === 401)) {
        throw new InvalidRefreshTokenError(error.status);
      }
      throw error;
    }
  }

  private async request(path: string, body: unknown): Promise<AuthSession> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: {
          apikey: this.options.anonKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(body),
        // RN's global AbortSignal type differs from the DOM lib's RequestInit typing.
        signal: controller.signal as RequestInit['signal'],
      });
    } catch (error) {
      throw new SyncRequestError(
        controller.signal.aborted ? 'Auth request timed out' : `Auth request failed: ${error}`,
      );
    } finally {
      clearTimeout(timer);
    }
    if (!response.ok) {
      throw new SyncRequestError(`Auth returned HTTP ${response.status}`, response.status);
    }
    const json = (await response.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_at?: number;
      expires_in?: number;
      user?: { id?: string };
    };
    if (!json.access_token || !json.refresh_token || !json.user?.id) {
      throw new SyncRequestError('Malformed auth response');
    }
    return {
      accessToken: json.access_token,
      refreshToken: json.refresh_token,
      expiresAt: json.expires_at ?? Math.floor(Date.now() / 1000) + (json.expires_in ?? 3600),
      userId: json.user.id,
    };
  }
}

/** Refresh this long before expiry so requests never race the deadline. */
const REFRESH_MARGIN_S = 60;

/**
 * Owns the install's anonymous session: signs in on first use, keeps it in
 * SQLite, refreshes it before it expires and never runs two refreshes at
 * once (Supabase refresh tokens are single-use). If the refresh token is
 * rejected the install signs in again as a new anonymous user; local data
 * is then re-uploaded to that account, and the recovery code of the old one
 * still restores its backup.
 */
export class AuthSessionManager {
  private session: AuthSession | null = null;
  private pending: Promise<AuthSession> | null = null;

  constructor(
    private readonly store: SyncMetaStore,
    private readonly auth: AuthClient,
    private readonly now: () => number = Date.now,
  ) {}

  getSession(): Promise<AuthSession> {
    return this.exclusive(async () => {
      const current = this.session ?? (await this.store.getJson<AuthSession>('auth_session'));
      if (!current) {
        return this.save(await this.auth.signInAnonymously());
      }
      if (current.expiresAt - REFRESH_MARGIN_S <= this.now() / 1000) {
        return this.renew(current);
      }
      this.session = current;
      return current;
    });
  }

  /** Call when the server rejected the access token before it was due to expire. */
  refreshNow(): Promise<AuthSession> {
    return this.exclusive(async () => {
      const current = this.session ?? (await this.store.getJson<AuthSession>('auth_session'));
      return current ? this.renew(current) : this.save(await this.auth.signInAnonymously());
    });
  }

  private async renew(current: AuthSession): Promise<AuthSession> {
    try {
      return await this.save(await this.auth.refresh(current.refreshToken));
    } catch (error) {
      if (error instanceof InvalidRefreshTokenError) {
        return this.save(await this.auth.signInAnonymously());
      }
      throw error;
    }
  }

  private async save(session: AuthSession): Promise<AuthSession> {
    await this.store.setJson('auth_session', session);
    this.session = session;
    return session;
  }

  private exclusive(work: () => Promise<AuthSession>): Promise<AuthSession> {
    if (!this.pending) {
      this.pending = work().finally(() => {
        this.pending = null;
      });
    }
    return this.pending;
  }
}
