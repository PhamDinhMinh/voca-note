import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import App from '../../src/app/App';
import type { DictionaryLookupResult } from '../../src/data/dictionary/types';
import { createTestServices, TestServices } from '../../src/test-utils/testServices';

const found = (
  word: string,
  meanings: Array<[string, string | null]>,
  definitions: Array<[string, string]> = [],
): DictionaryLookupResult => ({
  status: 'found',
  word,
  phonetic: `/${word}/`,
  meanings: meanings.map(([text, partOfSpeech]) => ({ text, partOfSpeech })),
  definitions: definitions.map(([partOfSpeech, definition]) => ({ partOfSpeech, definition })),
});

const RUN = found('run', [
  ['chạy', 'verb'],
  ['điều hành', 'verb'],
  ['cuộc chạy', 'noun'],
]);
const BOOK = found('book', [
  ['quyển sách', 'noun'],
  ['đặt chỗ', 'verb'],
]);
const APPLE_ENGLISH_ONLY = found('apple', [], [['noun', 'A common round fruit.']]);

async function openBulk(services: TestServices) {
  await render(<App createServices={async () => services} />);
  await screen.findByTestId('library-screen');
  await fireEvent.press(screen.getByTestId('library-add'));
  await screen.findByTestId('add-word-screen');
  await fireEvent.press(screen.getByTestId('add-mode-bulk'));
  await screen.findByTestId('bulk-add-screen');
}

async function lookUpAll(services: TestServices, text: string) {
  await fireEvent.changeText(screen.getByTestId('bulk-input'), text);
  await fireEvent.press(screen.getByTestId('bulk-lookup-all'));
  await waitFor(() => expect(screen.getByTestId('bulk-lookup-all')).toHaveTextContent(/Look up all/));
}

const status = (word: string) => screen.getByTestId(`bulk-${word}-status`);
const expand = (word: string) => fireEvent.press(screen.getByTestId(`bulk-${word}-toggle`));
const pick = (word: string, text: string) =>
  fireEvent.press(screen.getByTestId(`bulk-${word}-suggestion-${text}`));
const senses = async (services: TestServices, word: string) =>
  (await services.vocabulary.findSenses(word)).map(w => `${w.partOfSpeech} · ${w.meaning}`).sort();

afterEach(() => jest.restoreAllMocks());

describe('bulk add', () => {
  it('keeps Single Add as it was and switches between the two', async () => {
    const services = await createTestServices();
    await render(<App createServices={async () => services} />);
    await screen.findByTestId('library-screen');
    await fireEvent.press(screen.getByTestId('library-add'));
    await fireEvent.changeText(await screen.findByTestId('add-word-input'), 'bridge');
    await fireEvent.press(screen.getByTestId('add-mode-bulk'));
    expect(await screen.findByTestId('bulk-add-screen')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('add-mode-single'));
    expect(screen.getByTestId('add-word-input').props.value).toBe('bridge');
    await fireEvent.changeText(screen.getByTestId('meaning-input-0'), 'cây cầu');
    await fireEvent.press(screen.getByTestId('add-save'));
    await screen.findByTestId('add-saved');
    expect(await senses(services, 'bridge')).toEqual(['null · cây cầu']);
  });

  it('counts valid words before looking up, leaving out repeats and non-words', async () => {
    const services = await createTestServices();
    await openBulk(services);
    expect(screen.getByTestId('bulk-lookup-all')).toBeDisabled();
    await fireEvent.changeText(
      screen.getByTestId('bulk-input'),
      'run\nbook, Run;apple\n\n  happy  \nabc123\nice   cream',
    );
    expect(screen.getByTestId('bulk-count')).toHaveTextContent(/5 words ready to look up/);
    expect(screen.getByTestId('bulk-duplicates')).toHaveTextContent(/Repeats left out: Run/);
    expect(screen.getByTestId('bulk-invalid')).toHaveTextContent(/abc123/);
    expect(screen.getByTestId('bulk-lookup-all')).not.toBeDisabled();
    expect(services.dictionary.calls).toEqual([]);
  });

  it('refuses more than 30 words at a time', async () => {
    const services = await createTestServices();
    await openBulk(services);
    const letters = 'abcdefghijklmnopqrstuvwxyz';
    const words = Array.from({ length: 31 }, (_, i) => `word${letters[Math.floor(i / 26)]}${letters[i % 26]}`);
    await fireEvent.changeText(screen.getByTestId('bulk-input'), words.join('\n'));
    expect(screen.getByTestId('bulk-count')).toHaveTextContent(/31 words — look up at most 30/);
    expect(screen.getByTestId('bulk-lookup-all')).toBeDisabled();
  });

  it('looks up 30 words, at most 3 at a time, each with its own status', async () => {
    const services = await createTestServices();
    let inFlight = 0;
    let most = 0;
    const calls: string[] = [];
    services.dictionary.lookup = async (word: string) => {
      calls.push(word);
      inFlight++;
      most = Math.max(most, inFlight);
      await new Promise(resolve => setTimeout(resolve, 2));
      inFlight--;
      return found(word, [[`nghĩa của ${word}`, 'noun']]);
    };
    await openBulk(services);
    const letters = 'abcdefghijklmnopqrstuvwxyz';
    const words = Array.from({ length: 30 }, (_, i) => `word${letters[Math.floor(i / 26)]}${letters[i % 26]}`);
    await lookUpAll(services, words.join(', '));

    expect(calls).toHaveLength(30);
    expect(most).toBe(3);
    for (const word of words) {
      expect(status(word)).toHaveTextContent(/1 suggestion/);
    }
  });

  it('saves picked and typed meanings of several words in one go, waiting for backup', async () => {
    const services = await createTestServices();
    services.dictionary.answer('run', RUN).answer('book', BOOK).answer('apple', APPLE_ENGLISH_ONLY);
    await openBulk(services);
    await lookUpAll(services, 'run\nbook\napple');
    expect(status('run')).toHaveTextContent(/3 suggestions/);
    expect(status('apple')).toHaveTextContent(/No Vietnamese meaning/);

    await expand('run');
    await pick('run', 'chạy');
    await pick('run', 'cuộc chạy');
    expect(status('run')).toHaveTextContent(/3 suggestions · 2 selected/);
    // Collapsing keeps the picks.
    await expand('run');
    await expand('run');
    expect(screen.getByTestId('bulk-run-suggestion-chạy')).toBeChecked();

    await expand('book');
    await pick('book', 'đặt chỗ');
    await fireEvent.changeText(screen.getByTestId('bulk-book-meaning-input-0'), 'đặt trước');
    await fireEvent.press(screen.getByTestId('bulk-book-add-manual'));
    await fireEvent.changeText(screen.getByTestId('bulk-book-meaning-input-1'), 'sổ sách');
    await fireEvent.press(screen.getByTestId('bulk-book-meaning-pos-1'));
    await fireEvent.press(screen.getByTestId('bulk-book-meaning-1-pos-noun'));

    await expand('apple');
    // The English definition is shown for reference; no Vietnamese meaning is made up.
    expect(screen.getByText(/A common round fruit/)).toBeTruthy();
    expect(screen.getByTestId('bulk-apple-meaning-input-0').props.value).toBe('');
    await fireEvent.changeText(screen.getByTestId('bulk-apple-meaning-input-0'), 'quả táo');

    expect(screen.getByTestId('bulk-save')).toHaveTextContent(/Save selected meanings \(5\)/);
    await fireEvent.press(screen.getByTestId('bulk-save'));
    expect(await screen.findByTestId('bulk-summary')).toHaveTextContent(/5 new meanings saved · 0 already in your notebook · 0 failed/);

    expect(await senses(services, 'run')).toEqual(['noun · cuộc chạy', 'verb · chạy']);
    expect(await senses(services, 'book')).toEqual(['noun · sổ sách', 'verb · đặt trước']);
    expect(await senses(services, 'apple')).toEqual(['null · quả táo']);
    const statuses = (await services.vocabulary.list()).map(w => `${w.meaning}: ${w.verificationStatus}`).sort();
    expect(statuses).toEqual([
      'chạy: dictionary_match',
      'cuộc chạy: dictionary_match',
      'quả táo: word_found',
      'sổ sách: word_found',
      'đặt trước: word_found',
    ]);
    // Saved offline-first: everything waits for the usual backup.
    const pending = await services.db.execute('SELECT COUNT(*) AS n FROM words WHERE synced = 0');
    expect(pending.rows[0].n).toBe(5);
    // Saved words leave the list.
    expect(screen.queryByTestId('bulk-run')).toBeNull();
    expect(screen.getByTestId('bulk-input').props.value).toBe('');
  });

  it('keeps successful results when lookups fail, and retries only the failed words', async () => {
    const services = await createTestServices();
    let bookAttempts = 0;
    let appleAttempts = 0;
    const calls: string[] = [];
    services.dictionary.lookup = async (word: string) => {
      calls.push(word);
      if (word === 'book' && ++bookAttempts === 1) {
        return { status: 'error', reason: 'network' };
      }
      if (word === 'apple' && ++appleAttempts <= 2) {
        throw new Error('connection reset');
      }
      return word === 'run' ? RUN : word === 'book' ? BOOK : found('apple', [['quả táo', 'noun']]);
    };
    await openBulk(services);
    await lookUpAll(services, 'run\nbook\napple');
    expect(status('run')).toHaveTextContent(/3 suggestions/);
    expect(status('book')).toHaveTextContent(/Couldn't reach the dictionary/);
    expect(status('apple')).toHaveTextContent(/Couldn't reach the dictionary/);
    expect(screen.getByTestId('bulk-failed')).toHaveTextContent(/2 words could not be looked up/);

    await expand('run');
    await pick('run', 'chạy');

    await fireEvent.press(screen.getByTestId('bulk-book-retry'));
    await waitFor(() => expect(status('book')).toHaveTextContent(/2 suggestions/));
    expect(status('run')).toHaveTextContent(/3 suggestions · 1 selected/);

    await fireEvent.press(screen.getByTestId('bulk-retry-failed'));
    await waitFor(() => expect(screen.queryByTestId('bulk-apple-retry')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('bulk-retry-failed'));
    await waitFor(() => expect(status('apple')).toHaveTextContent(/1 suggestion/));
    expect(screen.queryByTestId('bulk-failed')).toBeNull();
    // "Look up all" again does not repeat finished lookups.
    await fireEvent.press(screen.getByTestId('bulk-lookup-all'));
    expect(calls.filter(w => w === 'run')).toHaveLength(1);
    expect(screen.getByTestId('bulk-run-suggestion-chạy')).toBeChecked();
  });

  it('counts words whose lookup failed in the summary and keeps them for later', async () => {
    const services = await createTestServices();
    services.dictionary.answer('run', RUN);
    services.dictionary.fallback = { status: 'error', reason: 'timeout' };
    await openBulk(services);
    await lookUpAll(services, 'run\nbook');
    await expand('run');
    await pick('run', 'chạy');
    await fireEvent.press(screen.getByTestId('bulk-save'));
    expect(await screen.findByTestId('bulk-summary')).toHaveTextContent(/1 new meaning saved · 0 already in your notebook · 1 failed/);
    expect(screen.getByTestId('bulk-book')).toBeTruthy();
    expect(screen.getByTestId('bulk-input').props.value).toBe('book');
  });

  it('marks meanings already saved and skips typed ones that are, counting them', async () => {
    const services = await createTestServices([['run', 'chạy', 'verb']]);
    services.dictionary.answer('run', RUN);
    await openBulk(services);
    await lookUpAll(services, 'run');
    await expand('run');
    expect(screen.getByTestId('bulk-run-saved')).toHaveTextContent(/verb · chạy/);
    expect(screen.getByTestId('bulk-run-suggestion-chạy')).toBeDisabled();
    expect(screen.getByTestId('bulk-run-suggestion-note-chạy')).toHaveTextContent(/Already saved/);
    await pick('run', 'chạy');
    expect(screen.getByTestId('bulk-run-suggestion-chạy')).not.toBeChecked();

    await pick('run', 'điều hành');
    await fireEvent.press(screen.getByTestId('bulk-run-add-manual'));
    await fireEvent.changeText(screen.getByTestId('bulk-run-meaning-input-1'), 'Chạy ');
    await fireEvent.press(screen.getByTestId('bulk-run-meaning-pos-1'));
    await fireEvent.press(screen.getByTestId('bulk-run-meaning-1-pos-verb'));
    await fireEvent.press(screen.getByTestId('bulk-save'));
    expect(await screen.findByTestId('bulk-summary')).toHaveTextContent(/1 new meaning saved · 1 already in your notebook · 0 failed/);
    expect(await senses(services, 'run')).toEqual(['verb · chạy', 'verb · điều hành']);
  });

  it('asks before giving an old unclassified meaning a part of speech', async () => {
    const services = await createTestServices([['run', 'chạy']]);
    services.dictionary.answer('run', RUN).answer('book', BOOK);
    await openBulk(services);
    await lookUpAll(services, 'run\nbook');
    await expand('run');
    expect(screen.getByTestId('bulk-run-suggestion-note-chạy')).toHaveTextContent(
      /Saved without a part of speech/,
    );
    await pick('run', 'chạy');
    await expand('book');
    await pick('book', 'quyển sách');
    await fireEvent.press(screen.getByTestId('bulk-save'));

    expect(await screen.findByTestId('bulk-blocked')).toHaveTextContent(/Fix 1 meaning/);
    expect(screen.getByTestId('bulk-run-meaning-issue-0')).toBeTruthy();
    // Nothing was written, the old entry included.
    expect(await senses(services, 'run')).toEqual(['null · chạy']);
    expect(await senses(services, 'book')).toEqual([]);

    await fireEvent.press(screen.getByTestId('bulk-run-meaning-classify-0'));
    expect(await screen.findByTestId('bulk-summary')).toHaveTextContent(/1 new meaning saved · 1 saved entry given a part of speech · 0 already in your notebook · 0 failed/);
    expect(await senses(services, 'run')).toEqual(['verb · chạy']);
    expect(await senses(services, 'book')).toEqual(['noun · quyển sách']);
  });

  it('refuses the same meaning listed twice for a word, saving nothing', async () => {
    const services = await createTestServices();
    services.dictionary.answer('run', RUN);
    await openBulk(services);
    await lookUpAll(services, 'run');
    await expand('run');
    await pick('run', 'chạy');
    await fireEvent.press(screen.getByTestId('bulk-run-add-manual'));
    await fireEvent.changeText(screen.getByTestId('bulk-run-meaning-input-1'), 'CHẠY');
    await fireEvent.press(screen.getByTestId('bulk-save'));
    expect(await screen.findByText('This is the same as meaning 1.')).toBeTruthy();
    expect(screen.getByTestId('bulk-blocked')).toBeTruthy();
    expect(await services.vocabulary.list()).toEqual([]);
  });

  it('asks for a meaning that is left too long before saving anything', async () => {
    const services = await createTestServices();
    services.dictionary.answer('run', RUN);
    await openBulk(services);
    await lookUpAll(services, 'run');
    await expand('run');
    await pick('run', 'chạy');
    await fireEvent.changeText(screen.getByTestId('bulk-run-meaning-input-0'), 'x'.repeat(201));
    await fireEvent.press(screen.getByTestId('bulk-save'));
    expect(await screen.findByText(/Keep it under 200 characters/)).toBeTruthy();
    expect(await services.vocabulary.list()).toEqual([]);
  });

  it('does not create duplicates when Save is tapped again and again', async () => {
    const services = await createTestServices();
    services.dictionary.answer('run', RUN).answer('book', BOOK);
    // Hold the first save open for a moment.
    let release!: () => void;
    const held = new Promise<void>(resolve => (release = resolve));
    const realAddEntries = services.vocabulary.addEntries.bind(services.vocabulary);
    const addEntries = jest
      .spyOn(services.vocabulary, 'addEntries')
      .mockImplementation(async (...args) => {
        await held;
        return realAddEntries(...args);
      });
    await openBulk(services);
    await lookUpAll(services, 'run\nbook');
    await expand('run');
    await pick('run', 'chạy');
    await pick('run', 'cuộc chạy');
    await expand('book');
    await pick('book', 'quyển sách');

    // The save is held for a moment; the button shows it is busy and takes no more taps.
    setTimeout(release, 50);
    const save = screen.getByTestId('bulk-save');
    await fireEvent.press(save);
    await fireEvent.press(save);
    await fireEvent.press(screen.getByTestId('bulk-save'));
    await screen.findByTestId('bulk-summary');
    // Nothing is left selected, so another tap has nothing to save.
    expect(screen.getByTestId('bulk-save')).toBeDisabled();

    expect(addEntries).toHaveBeenCalledTimes(1);
    expect(await services.vocabulary.list()).toHaveLength(3);
  });

  it('saves nothing when the transaction fails, keeping every pick', async () => {
    const services = await createTestServices();
    services.dictionary.answer('run', RUN).answer('book', BOOK);
    jest.spyOn(services.vocabulary, 'addEntries').mockRejectedValueOnce(new Error('disk I/O error'));
    await openBulk(services);
    await lookUpAll(services, 'run\nbook');
    await expand('run');
    await pick('run', 'chạy');
    await expand('book');
    await pick('book', 'quyển sách');
    await fireEvent.press(screen.getByTestId('bulk-save'));
    expect(await screen.findByTestId('bulk-save-error')).toHaveTextContent(/Nothing was saved/);
    expect(await services.vocabulary.list()).toEqual([]);
    expect(screen.getByTestId('bulk-run-suggestion-chạy')).toBeChecked();

    await fireEvent.press(screen.getByTestId('bulk-save'));
    expect(await screen.findByTestId('bulk-summary')).toHaveTextContent(/2 new meanings saved/);
    expect(await services.vocabulary.list()).toHaveLength(2);
  });

  it('shows new words in the library and in a quiz after a bulk save', async () => {
    const services = await createTestServices([
      ['cat', 'con mèo'],
      ['dog', 'con chó'],
    ]);
    services.dictionary.answer('run', RUN).answer('book', BOOK);
    await openBulk(services);
    await lookUpAll(services, 'run, book');
    await expand('run');
    await pick('run', 'chạy');
    await pick('run', 'điều hành');
    await expand('book');
    await pick('book', 'quyển sách');
    await fireEvent.press(screen.getByTestId('bulk-save'));
    await screen.findByTestId('bulk-summary');
    await fireEvent.press(screen.getByTestId('header-back'));
    expect(await screen.findByText('5 words in your notebook')).toBeTruthy();
    expect(screen.getByText('điều hành')).toBeTruthy();
  });
});
