import { useCallback, useEffect, useRef, useState } from 'react';
import { useServices } from '../../../app/services';
import type {
  DictionaryErrorReason,
  DictionaryLookupResult,
} from '../../../data/dictionary/types';
import { normalizeWord } from '../../../domain/vocabulary/validation';
import { forEachWithConcurrency } from '../../../shared/utils/concurrency';

/** Dictionary requests in flight at once, to stay polite to the free API. */
export const BULK_LOOKUP_CONCURRENCY = 3;

export type BulkLookup =
  | { status: 'loading' }
  | { status: 'done'; result: Exclude<DictionaryLookupResult, { status: 'error' }> }
  | { status: 'failed'; reason: DictionaryErrorReason; retryAfterSeconds?: number };

/**
 * Looks words up a few at a time. Each word has its own state, keyed by its
 * normalized form; looking a word up again only replaces that word's state,
 * so earlier results are never lost.
 */
export function useBulkLookup() {
  const { dictionary } = useServices();
  const [lookups, setLookups] = useState<Record<string, BulkLookup>>({});
  const controller = useRef(new AbortController());

  useEffect(() => {
    const current = controller.current;
    return () => current.abort();
  }, []);

  const lookUp = useCallback(
    async (words: string[]) => {
      const { signal } = controller.current;
      setLookups(previous => {
        const next = { ...previous };
        words.forEach(word => (next[normalizeWord(word)] = { status: 'loading' }));
        return next;
      });
      await forEachWithConcurrency(words, BULK_LOOKUP_CONCURRENCY, async word => {
        let state: BulkLookup;
        try {
          const result = await dictionary.lookup(word, signal);
          state =
            result.status === 'error'
              ? { status: 'failed', reason: result.reason, retryAfterSeconds: result.retryAfterSeconds }
              : { status: 'done', result };
        } catch {
          state = { status: 'failed', reason: 'network' };
        }
        if (!signal.aborted) {
          setLookups(previous => ({ ...previous, [normalizeWord(word)]: state }));
        }
      });
    },
    [dictionary],
  );

  const lookupOf = useCallback((word: string) => lookups[normalizeWord(word)], [lookups]);

  return { lookups, lookupOf, lookUp };
}
