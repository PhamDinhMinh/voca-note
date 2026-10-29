import { useCallback, useEffect, useRef, useState } from 'react';
import { useServices } from '../../../app/services';
import type { DictionaryLookupResult } from '../../../data/dictionary/types';

export type LookupState =
  | { status: 'idle' }
  | { status: 'loading'; word: string }
  | { status: 'done'; word: string; result: DictionaryLookupResult };

/** Runs dictionary lookups, cancelling stale requests and ignoring late replies. */
export function useDictionaryLookup() {
  const { dictionary } = useServices();
  const [state, setState] = useState<LookupState>({ status: 'idle' });
  const controllerRef = useRef<AbortController | null>(null);

  const cancel = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
  }, []);

  useEffect(() => cancel, [cancel]);

  const lookup = useCallback(
    async (word: string) => {
      cancel();
      const controller = new AbortController();
      controllerRef.current = controller;
      setState({ status: 'loading', word });
      try {
        const result = await dictionary.lookup(word, controller.signal);
        if (!controller.signal.aborted) {
          setState({ status: 'done', word, result });
        }
      } catch {
        if (!controller.signal.aborted) {
          setState({ status: 'done', word, result: { status: 'error', reason: 'network' } });
        }
      }
    },
    [cancel, dictionary],
  );

  const reset = useCallback(() => {
    cancel();
    setState({ status: 'idle' });
  }, [cancel]);

  return { state, lookup, reset };
}
