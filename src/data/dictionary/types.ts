export interface DictionaryMeaning {
  /** Vietnamese translation text, as provided by the dictionary. */
  text: string;
  partOfSpeech: string | null;
}

export interface DictionaryDefinition {
  partOfSpeech: string | null;
  definition: string;
}

export type DictionaryErrorReason =
  | 'network'
  | 'timeout'
  | 'rate_limited'
  | 'server'
  | 'malformed';

export type DictionaryLookupResult =
  | {
      status: 'found';
      word: string;
      phonetic: string | null;
      /** Vietnamese suggestions; may be empty when the entry has none. */
      meanings: DictionaryMeaning[];
      /** A few English definitions to help when writing a meaning manually. */
      definitions: DictionaryDefinition[];
    }
  | { status: 'not_found'; word: string }
  | { status: 'error'; reason: DictionaryErrorReason; retryAfterSeconds?: number };

export interface DictionaryClient {
  lookup(word: string, signal?: AbortSignal): Promise<DictionaryLookupResult>;
}
