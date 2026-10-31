import { MAX_BULK_WORDS, parseBulkWords } from '../../src/domain/vocabulary/bulkInput';
import { forEachWithConcurrency } from '../../src/shared/utils/concurrency';

describe('parseBulkWords', () => {
  it('reads one word per line', () => {
    expect(parseBulkWords('run\nbook\napple\nhappy').words).toEqual(['run', 'book', 'apple', 'happy']);
  });

  it('also splits on commas and semicolons, including full-width ones', () => {
    expect(parseBulkWords('run, book;apple，happy；sad\r\nglad').words).toEqual([
      'run',
      'book',
      'apple',
      'happy',
      'sad',
      'glad',
    ]);
  });

  it('keeps phrases whole instead of splitting on spaces', () => {
    expect(parseBulkWords('ice   cream\nmother-in-law, o’clock').words).toEqual([
      'ice cream',
      'mother-in-law',
      "o'clock",
    ]);
  });

  it('drops blank entries and leaves out repeats, however they are written', () => {
    const parsed = parseBulkWords('Run\n\n , ;\n run \nRUN\nｒｕｎ\ncafé\n' + 'café'.normalize('NFD'));
    expect(parsed.words).toEqual(['Run', 'café']);
    expect(parsed.duplicates).toEqual(['run', 'RUN', 'run', 'café']);
  });

  it('removes invisible characters and reports entries that are not words', () => {
    const parsed = parseBulkWords('ho​use\nabc123\n<b>');
    expect(parsed.words).toEqual(['house']);
    expect(parsed.invalid.map(i => i.text)).toEqual(['abc123', '<b>']);
    expect(parsed.invalid[0].error).toMatch(/letters only/);
  });

  it(`accepts up to ${MAX_BULK_WORDS} words and flags more`, () => {
    const letters = 'abcdefghijklmnopqrstuvwxyz';
    const words = (n: number) =>
      Array.from({ length: n }, (_, i) => `word${letters[Math.floor(i / 26)]}${letters[i % 26]}`).join('\n');
    expect(parseBulkWords(words(30))).toMatchObject({ tooMany: false });
    expect(parseBulkWords(words(30)).words).toHaveLength(30);
    expect(parseBulkWords(words(31))).toMatchObject({ tooMany: true });
    // Repeats do not count towards the limit.
    expect(parseBulkWords(`${words(30)}\nwordaa\nWORDAB`).tooMany).toBe(false);
  });
});

describe('forEachWithConcurrency', () => {
  it('never runs more than the limit at once, and runs every item', async () => {
    let inFlight = 0;
    let most = 0;
    const done: number[] = [];
    await forEachWithConcurrency(
      Array.from({ length: 30 }, (_, i) => i),
      3,
      async i => {
        inFlight++;
        most = Math.max(most, inFlight);
        await new Promise(resolve => setTimeout(resolve, (i % 4) + 1));
        inFlight--;
        done.push(i);
      },
    );
    expect(most).toBe(3);
    expect(done.sort((a, b) => a - b)).toEqual(Array.from({ length: 30 }, (_, i) => i));
  });

  it('keeps going when an item fails', async () => {
    const done: number[] = [];
    await forEachWithConcurrency([1, 2, 3, 4], 2, async i => {
      if (i === 2) {
        throw new Error('boom');
      }
      done.push(i);
    });
    expect(done.sort()).toEqual([1, 3, 4]);
  });

  it('handles an empty list', async () => {
    await expect(forEachWithConcurrency([], 3, async () => undefined)).resolves.toBeUndefined();
  });
});
