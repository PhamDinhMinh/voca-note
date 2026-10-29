import {
  buildLookupUrl,
  FreeDictionaryClient,
} from '../../src/data/dictionary/freeDictionaryClient';
import { parseDictionaryResponse } from '../../src/data/dictionary/parseDictionaryResponse';

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
    json: async () => body,
  } as unknown as Response;
}

const beautiful = {
  word: 'beautiful',
  entries: [
    {
      language: { code: 'en', name: 'English' },
      partOfSpeech: 'adjective',
      pronunciations: [{ type: 'ipa', text: '/ˈbjuː.tɪ.fəl/', tags: [] }],
      senses: [
        {
          definition: 'Possessing beauty.',
          translations: [
            { language: { code: 'fr', name: 'French' }, word: 'beau' },
            { language: { code: 'vi', name: 'Vietnamese' }, word: 'đẹp' },
            { language: { code: 'vi', name: 'Vietnamese' }, word: 'xinh đẹp' },
            { language: { code: 'vi', name: 'Vietnamese' }, word: 'Đẹp' },
          ],
          subsenses: [
            {
              definition: 'Nested sense',
              translations: [{ language: { code: 'vi' }, word: 'mỹ lệ' }],
            },
          ],
        },
      ],
    },
  ],
};

const house = {
  word: 'house',
  entries: [
    {
      language: { code: 'en' },
      partOfSpeech: 'noun',
      pronunciations: [],
      senses: [
        { definition: 'A structure serving as an abode.', translations: [] },
        { definition: 'A family dynasty.' },
      ],
    },
  ],
};

describe('parseDictionaryResponse', () => {
  it('extracts unique Vietnamese meanings including subsenses', () => {
    expect(parseDictionaryResponse(beautiful)).toEqual({
      phonetic: '/ˈbjuː.tɪ.fəl/',
      meanings: [
        { text: 'đẹp', partOfSpeech: 'adjective' },
        { text: 'xinh đẹp', partOfSpeech: 'adjective' },
        { text: 'mỹ lệ', partOfSpeech: 'adjective' },
      ],
      definitions: [{ partOfSpeech: 'adjective', definition: 'Possessing beauty.' }],
    });
  });

  it('returns no meanings but keeps definitions when there is no Vietnamese', () => {
    const parsed = parseDictionaryResponse(house);
    expect(parsed?.meanings).toEqual([]);
    expect(parsed?.definitions).toHaveLength(2);
    expect(parsed?.phonetic).toBeNull();
  });

  it('returns null for an empty entries list (unknown word)', () => {
    expect(parseDictionaryResponse({ word: 'zzqx', entries: [] })).toBeNull();
  });

  it('skips junk inside entries instead of crashing', () => {
    const parsed = parseDictionaryResponse({
      entries: [
        null,
        42,
        {
          partOfSpeech: 7,
          pronunciations: 'oops',
          senses: [null, { translations: [null, { language: { code: 'vi' }, word: 12 }, { language: { code: 'vi' }, word: '  nhà  ' }] }],
        },
      ],
    });
    expect(parsed).toEqual({
      phonetic: null,
      meanings: [{ text: 'nhà', partOfSpeech: null }],
      definitions: [],
    });
  });

  it.each([null, 'text', [], { entries: 'nope' }])('rejects malformed payload %p', payload => {
    expect(() => parseDictionaryResponse(payload)).toThrow('Response has no entries array');
  });
});

describe('FreeDictionaryClient', () => {
  it('builds an encoded lookup URL with translations enabled', () => {
    expect(buildLookupUrl(' Ice  Cream ')).toBe(
      'https://freedictionaryapi.com/api/v1/entries/en/ice%20cream?translations=true',
    );
    expect(buildLookupUrl("o'clock")).toBe(
      "https://freedictionaryapi.com/api/v1/entries/en/o'clock?translations=true",
    );
  });

  it('returns Vietnamese meanings for a found word', async () => {
    const fetchImpl = jest.fn(async () => jsonResponse(beautiful));
    const result = await new FreeDictionaryClient({ fetchImpl }).lookup('Beautiful');
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://freedictionaryapi.com/api/v1/entries/en/beautiful?translations=true',
      expect.objectContaining({ method: 'GET' }),
    );
    expect(result).toMatchObject({ status: 'found', word: 'Beautiful', phonetic: '/ˈbjuː.tɪ.fəl/' });
    expect(result.status === 'found' && result.meanings.map(m => m.text)).toEqual([
      'đẹp',
      'xinh đẹp',
      'mỹ lệ',
    ]);
  });

  it('reports a found word without Vietnamese translations', async () => {
    const result = await new FreeDictionaryClient({ fetchImpl: async () => jsonResponse(house) }).lookup('house');
    expect(result).toMatchObject({ status: 'found', meanings: [] });
  });

  it('treats 404 and empty entries as not found', async () => {
    const c404 = new FreeDictionaryClient({ fetchImpl: async () => jsonResponse({}, 404) });
    expect(await c404.lookup('zzqx')).toEqual({ status: 'not_found', word: 'zzqx' });
    const empty = new FreeDictionaryClient({ fetchImpl: async () => jsonResponse({ entries: [] }) });
    expect(await empty.lookup('zzqx')).toEqual({ status: 'not_found', word: 'zzqx' });
  });

  it('reports network failures', async () => {
    const client = new FreeDictionaryClient({
      fetchImpl: async () => {
        throw new TypeError('Network request failed');
      },
    });
    expect(await client.lookup('house')).toEqual({ status: 'error', reason: 'network' });
  });

  it('times out slow requests', async () => {
    jest.useFakeTimers();
    try {
      const client = new FreeDictionaryClient({
        timeoutMs: 5_000,
        fetchImpl: (_url, init) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new Error('Aborted')));
          }),
      });
      const pending = client.lookup('house');
      jest.advanceTimersByTime(5_000);
      expect(await pending).toEqual({ status: 'error', reason: 'timeout' });
    } finally {
      jest.useRealTimers();
    }
  });

  it('reports rate limiting with Retry-After', async () => {
    const client = new FreeDictionaryClient({
      fetchImpl: async () => jsonResponse({}, 429, { 'retry-after': '30' }),
    });
    expect(await client.lookup('house')).toEqual({
      status: 'error',
      reason: 'rate_limited',
      retryAfterSeconds: 30,
    });
  });

  it('reports server errors', async () => {
    const client = new FreeDictionaryClient({ fetchImpl: async () => jsonResponse({}, 503) });
    expect(await client.lookup('house')).toEqual({ status: 'error', reason: 'server' });
  });

  it('reports malformed JSON and unexpected shapes', async () => {
    const badJson = new FreeDictionaryClient({
      fetchImpl: async () =>
        ({
          ok: true,
          status: 200,
          headers: { get: () => null },
          json: async () => {
            throw new SyntaxError('Unexpected token <');
          },
        }) as unknown as Response,
    });
    expect(await badJson.lookup('house')).toEqual({ status: 'error', reason: 'malformed' });
    const badShape = new FreeDictionaryClient({ fetchImpl: async () => jsonResponse({ oops: true }) });
    expect(await badShape.lookup('house')).toEqual({ status: 'error', reason: 'malformed' });
  });

  it('validates input before calling the network', async () => {
    const fetchImpl = jest.fn();
    const client = new FreeDictionaryClient({ fetchImpl });
    await expect(client.lookup('   ')).rejects.toThrow('Enter an English word.');
    await expect(client.lookup('a/../../x')).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
