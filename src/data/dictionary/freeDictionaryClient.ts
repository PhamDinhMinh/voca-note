import type { DictionaryClient, DictionaryLookupResult } from './types';
import { MalformedResponseError, parseDictionaryResponse } from './parseDictionaryResponse';
import { cleanWord, validateWord } from '../../domain/vocabulary/validation';

export const DICTIONARY_BASE_URL = 'https://freedictionaryapi.com/api/v1/entries/en/';
export const DEFAULT_TIMEOUT_MS = 10_000;

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface FreeDictionaryClientOptions {
  fetchImpl?: FetchLike;
  timeoutMs?: number;
}

export function buildLookupUrl(word: string): string {
  return `${DICTIONARY_BASE_URL}${encodeURIComponent(cleanWord(word).toLowerCase())}?translations=true`;
}

function parseRetryAfter(response: Response): number | undefined {
  const value = Number(response.headers?.get?.('retry-after'));
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

export class FreeDictionaryClient implements DictionaryClient {
  private readonly fetchImpl: FetchLike;
  private readonly timeoutMs: number;

  constructor(options: FreeDictionaryClientOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  async lookup(rawWord: string, signal?: AbortSignal): Promise<DictionaryLookupResult> {
    const validation = validateWord(rawWord);
    if (!validation.ok) {
      throw new Error(validation.error);
    }
    const word = validation.value;

    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.timeoutMs);
    const onCallerAbort = () => controller.abort();
    signal?.addEventListener('abort', onCallerAbort);

    try {
      let response: Response;
      try {
        response = await this.fetchImpl(buildLookupUrl(word), {
          method: 'GET',
          headers: { Accept: 'application/json' },
          // RN's global AbortSignal type differs from the DOM lib's RequestInit typing.
          signal: controller.signal as RequestInit['signal'],
        });
      } catch (error) {
        if (signal?.aborted) {
          throw error;
        }
        return { status: 'error', reason: timedOut ? 'timeout' : 'network' };
      }

      if (response.status === 404) {
        return { status: 'not_found', word };
      }
      if (response.status === 429) {
        return {
          status: 'error',
          reason: 'rate_limited',
          retryAfterSeconds: parseRetryAfter(response),
        };
      }
      if (!response.ok) {
        return { status: 'error', reason: 'server' };
      }

      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        if (timedOut) {
          return { status: 'error', reason: 'timeout' };
        }
        return { status: 'error', reason: 'malformed' };
      }

      try {
        const parsed = parseDictionaryResponse(payload);
        if (!parsed) {
          return { status: 'not_found', word };
        }
        return { status: 'found', word, ...parsed };
      } catch (error) {
        if (error instanceof MalformedResponseError) {
          return { status: 'error', reason: 'malformed' };
        }
        throw error;
      }
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onCallerAbort);
    }
  }
}
