import React from 'react';
import { Alert } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import App from '../../src/app/App';
import { createTestServices, TestServices } from '../../src/test-utils/testServices';

async function renderApp(services: TestServices) {
  await render(<App createServices={async () => services} />);
  await screen.findByTestId('library-screen');
}

/** Opens a word's row; with several meanings, the first one saved. */
async function pressRow(services: TestServices, word: string) {
  const [entry] = await services.vocabulary.findSenses(word);
  await fireEvent.press(screen.getByTestId(`word-row-${entry.id}`));
}

async function openAddWord() {
  await fireEvent.press(screen.getByTestId('library-add'));
  await screen.findByTestId('add-word-screen');
}

describe('app start-up', () => {
  it('shows a loading state, then the library', async () => {
    const services = await createTestServices();
    let resolve!: (s: TestServices) => void;
    await render(<App createServices={() => new Promise(r => (resolve = r))} />);
    expect(screen.getByTestId('app-loading')).toBeTruthy();
    resolve(services);
    expect(await screen.findByTestId('library-empty')).toBeTruthy();
  });

  it('shows an error state when the database cannot open, and can retry', async () => {
    const services = await createTestServices([['house', 'ngôi nhà']]);
    const create = jest
      .fn<Promise<TestServices>, []>()
      .mockRejectedValueOnce(new Error('disk I/O error'))
      .mockResolvedValue(services);
    await render(<App createServices={create} />);
    expect(await screen.findByTestId('app-error')).toBeTruthy();
    expect(screen.getByText(/disk I\/O error/)).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(await screen.findByText('house')).toBeTruthy();
  });
});

describe('library', () => {
  it('shows the empty state with no words', async () => {
    await renderApp(await createTestServices());
    expect(screen.getByText('Your notebook is empty')).toBeTruthy();
    expect(screen.getByText('0 words in your notebook')).toBeTruthy();
  });

  it('lists saved words and filters by search, ignoring accents', async () => {
    await renderApp(
      await createTestServices([
        ['house', 'ngôi nhà'],
        ['beautiful', 'đẹp'],
        ['river', 'dòng sông'],
      ]),
    );
    expect(screen.getByText('3 words in your notebook')).toBeTruthy();
    expect(screen.getByText('house')).toBeTruthy();

    await fireEvent.changeText(screen.getByTestId('library-search'), 'dep');
    expect(screen.getByText('beautiful')).toBeTruthy();
    expect(screen.queryByText('house')).toBeNull();

    await fireEvent.changeText(screen.getByTestId('library-search'), 'xyz');
    expect(screen.getByTestId('library-no-results')).toBeTruthy();
  });

  it('shows an error state when words cannot be read', async () => {
    const services = await createTestServices();
    jest.spyOn(services.vocabulary, 'list').mockRejectedValueOnce(new Error('boom'));
    await render(<App createServices={async () => services} />);
    expect(await screen.findByTestId('library-error')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(await screen.findByTestId('library-empty')).toBeTruthy();
  });
});

const RUN_LOOKUP = {
  status: 'found' as const,
  word: 'run',
  phonetic: '/rʌn/',
  meanings: [
    { text: 'chạy', partOfSpeech: 'verb' },
    { text: 'điều hành', partOfSpeech: 'verb' },
    { text: 'cuộc chạy', partOfSpeech: 'noun' },
  ],
  definitions: [],
};

async function typeWord(word: string) {
  await fireEvent.changeText(screen.getByTestId('add-word-input'), word);
}

async function lookUp(services: TestServices, word: string) {
  await typeWord(word);
  await fireEvent.press(screen.getByTestId('add-lookup'));
}

const meaningValue = (i: number) => screen.getByTestId(`meaning-input-${i}`).props.value;
const senses = async (services: TestServices, word: string) =>
  (await services.vocabulary.findSenses(word))
    .map(w => `${w.partOfSpeech} · ${w.meaning}`)
    .sort();

describe('add word', () => {
  it('looks up a word, saves the picked meaning and resets for the next word', async () => {
    const services = await createTestServices();
    services.dictionary.answer('beautiful', {
      status: 'found',
      word: 'beautiful',
      phonetic: '/ˈbjuː.tɪ.fəl/',
      meanings: [
        { text: 'đẹp', partOfSpeech: 'adjective' },
        { text: 'xinh đẹp', partOfSpeech: 'adjective' },
      ],
      definitions: [],
    });
    await renderApp(services);
    await openAddWord();

    await lookUp(services, 'beautiful');
    expect(await screen.findByTestId('lookup-found')).toBeTruthy();
    expect(screen.getByText('/ˈbjuː.tɪ.fəl/')).toBeTruthy();
    expect(screen.getByText(/may not be exact/)).toBeTruthy();
    expect(screen.getByTestId('suggestion-note-đẹp')).toHaveTextContent('adjective');

    // Nothing is saved until the user confirms.
    expect(await services.vocabulary.list()).toHaveLength(0);

    await fireEvent.press(screen.getByTestId('suggestion-xinh đẹp'));
    expect(screen.getByTestId('suggestion-xinh đẹp')).toBeChecked();
    expect(meaningValue(0)).toBe('xinh đẹp');
    expect(screen.getByTestId('meaning-pos-value-0')).toHaveTextContent('adjective');
    await fireEvent.press(screen.getByTestId('add-save'));

    expect(await screen.findByTestId('add-saved')).toHaveTextContent(/Saved “beautiful”/);
    expect(screen.getByTestId('add-word-input').props.value).toBe('');
    expect(meaningValue(0)).toBe('');
    expect(await services.vocabulary.list()).toEqual([
      expect.objectContaining({
        word: 'beautiful',
        meaning: 'xinh đẹp',
        partOfSpeech: 'adjective',
        phonetic: '/ˈbjuː.tɪ.fəl/',
        verificationStatus: 'dictionary_match',
      }),
    ]);
  });

  it('saves several picked meanings with their parts of speech in one go', async () => {
    const services = await createTestServices();
    services.dictionary.answer('run', RUN_LOOKUP);
    await renderApp(services);
    await openAddWord();
    await lookUp(services, 'run');
    await fireEvent.press(await screen.findByTestId('suggestion-chạy'));
    await fireEvent.press(screen.getByTestId('suggestion-cuộc chạy'));
    await fireEvent.press(screen.getByTestId('suggestion-điều hành'));
    // Unpicking takes it off the list again.
    await fireEvent.press(screen.getByTestId('suggestion-điều hành'));
    expect(screen.getByTestId('suggestion-điều hành')).not.toBeChecked();
    expect(screen.queryByTestId('meaning-input-2')).toBeNull();

    expect(screen.getByTestId('add-save')).toHaveTextContent('Save 2 meanings');
    await fireEvent.press(screen.getByTestId('add-save'));
    expect(await screen.findByTestId('add-saved')).toHaveTextContent(/Saved 2 meanings of “run”/);
    expect(await senses(services, 'run')).toEqual(['noun · cuộc chạy', 'verb · chạy']);
    expect((await services.vocabulary.list()).map(w => w.phonetic)).toEqual(['/rʌn/', '/rʌn/']);
  });

  it('lets each picked meaning be edited and its part of speech changed or cleared', async () => {
    const services = await createTestServices();
    services.dictionary.answer('run', RUN_LOOKUP);
    await renderApp(services);
    await openAddWord();
    await lookUp(services, 'run');
    await fireEvent.press(await screen.findByTestId('suggestion-chạy'));
    await fireEvent.press(screen.getByTestId('suggestion-cuộc chạy'));

    await fireEvent.changeText(screen.getByTestId('meaning-input-0'), 'chạy nhanh');
    await fireEvent.press(screen.getByTestId('meaning-pos-1'));
    await fireEvent.press(screen.getByTestId('meaning-1-pos-noun'));
    expect(screen.getByTestId('meaning-pos-value-1')).toHaveTextContent('Chưa phân loại');
    await fireEvent.press(screen.getByTestId('add-save'));
    await screen.findByTestId('add-saved');

    const saved = await services.vocabulary.findSenses('run');
    expect(saved.map(w => [w.meaning, w.partOfSpeech, w.verificationStatus]).sort()).toEqual([
      ['chạy nhanh', 'verb', 'word_found'],
      ['cuộc chạy', null, 'dictionary_match'],
    ]);
  });

  it('adds meanings typed by hand next to picked ones', async () => {
    const services = await createTestServices();
    services.dictionary.answer('run', RUN_LOOKUP);
    await renderApp(services);
    await openAddWord();
    await lookUp(services, 'run');
    await fireEvent.press(await screen.findByTestId('suggestion-chạy'));
    await fireEvent.press(screen.getByTestId('add-manual-meaning'));
    await fireEvent.changeText(screen.getByTestId('meaning-input-1'), 'vận hành');
    await fireEvent.press(screen.getByTestId('meaning-pos-1'));
    await fireEvent.press(screen.getByTestId('meaning-1-pos-verb'));
    // A blank extra box is ignored.
    await fireEvent.press(screen.getByTestId('add-manual-meaning'));
    await fireEvent.press(screen.getByTestId('add-save'));
    await screen.findByTestId('add-saved');
    expect(await senses(services, 'run')).toEqual(['verb · chạy', 'verb · vận hành']);
  });

  it('marks meanings already in the notebook and does not save them again', async () => {
    const services = await createTestServices([
      ['run', 'chạy', 'verb'],
      ['run', 'cuộc chạy'],
    ]);
    services.dictionary.answer('run', RUN_LOOKUP);
    await renderApp(services);
    await openAddWord();
    await lookUp(services, 'run');
    expect(await screen.findByTestId('add-existing-senses')).toBeTruthy();

    expect(screen.getByTestId('suggestion-chạy')).toBeDisabled();
    expect(screen.getByTestId('suggestion-note-chạy')).toHaveTextContent(/Already saved/);
    expect(screen.getByTestId('suggestion-note-cuộc chạy')).toHaveTextContent(
      /Saved without a part of speech/,
    );
    await fireEvent.press(screen.getByTestId('suggestion-chạy'));
    expect(screen.getByTestId('suggestion-chạy')).not.toBeChecked();

    // Typing an already saved meaning by hand is caught too, and nothing is saved.
    await fireEvent.press(screen.getByTestId('suggestion-điều hành'));
    await fireEvent.press(screen.getByTestId('add-manual-meaning'));
    await fireEvent.changeText(screen.getByTestId('meaning-input-1'), 'Chạy');
    await fireEvent.press(screen.getByTestId('meaning-pos-1'));
    await fireEvent.press(screen.getByTestId('meaning-1-pos-verb'));
    await fireEvent.press(screen.getByTestId('add-save'));
    expect(await screen.findByText('Already saved: verb · chạy.')).toBeTruthy();
    expect(await services.vocabulary.list()).toHaveLength(2);

    await fireEvent.press(screen.getByTestId('meaning-remove-1'));
    await fireEvent.press(screen.getByTestId('add-save'));
    await screen.findByTestId('add-saved');
    expect(await senses(services, 'run')).toEqual([
      'null · cuộc chạy',
      'verb · chạy',
      'verb · điều hành',
    ]);
  });

  it('offers to classify a saved unclassified meaning instead of adding a second one', async () => {
    const services = await createTestServices([['run', 'cuộc chạy']]);
    services.dictionary.answer('run', RUN_LOOKUP);
    await renderApp(services);
    await openAddWord();
    await lookUp(services, 'run');
    await fireEvent.press(await screen.findByTestId('suggestion-cuộc chạy'));
    await fireEvent.press(screen.getByTestId('suggestion-chạy'));
    await fireEvent.press(screen.getByTestId('add-save'));
    expect(await screen.findByTestId('meaning-issue-0')).toBeTruthy();
    expect(await services.vocabulary.list()).toHaveLength(1);

    await fireEvent.press(screen.getByTestId('meaning-classify-0'));
    expect(await screen.findByTestId('add-saved')).toHaveTextContent(/Saved 2 meanings of “run”/);
    expect(await senses(services, 'run')).toEqual(['noun · cuộc chạy', 'verb · chạy']);
    expect(await services.vocabulary.list()).toHaveLength(2);
  });

  it('can save a separate classified entry when the user prefers', async () => {
    const services = await createTestServices([['run', 'chạy']]);
    await renderApp(services);
    await openAddWord();
    await typeWord('run');
    await fireEvent.changeText(screen.getByTestId('meaning-input-0'), 'chạy');
    await fireEvent.press(screen.getByTestId('meaning-pos-0'));
    await fireEvent.press(screen.getByTestId('meaning-0-pos-verb'));
    await fireEvent.press(screen.getByTestId('add-save'));
    await fireEvent.press(await screen.findByTestId('meaning-separate-0'));
    await screen.findByTestId('add-saved');
    expect(await senses(services, 'run')).toEqual(['null · chạy', 'verb · chạy']);
  });

  it('classifies the saved entry when that is the only choice made', async () => {
    const services = await createTestServices([['run', 'chạy']]);
    await renderApp(services);
    await openAddWord();
    await typeWord('run');
    await fireEvent.changeText(screen.getByTestId('meaning-input-0'), 'chạy');
    await fireEvent.press(screen.getByTestId('meaning-pos-0'));
    await fireEvent.press(screen.getByTestId('meaning-0-pos-verb'));
    await fireEvent.press(screen.getByTestId('add-save'));
    await fireEvent.press(await screen.findByTestId('meaning-classify-0'));
    expect(await screen.findByTestId('add-saved')).toHaveTextContent(/Marked “run” · chạy as verb/);
    expect(await senses(services, 'run')).toEqual(['verb · chạy']);
  });

  it('asks before adding an unclassified copy of a classified meaning', async () => {
    const services = await createTestServices([['run', 'chạy', 'verb']]);
    await renderApp(services);
    await openAddWord();
    await typeWord('run');
    await fireEvent.changeText(screen.getByTestId('meaning-input-0'), 'chạy');
    await fireEvent.press(screen.getByTestId('add-save'));
    expect(await screen.findByTestId('meaning-issue-0')).toHaveTextContent(/Saved as: verb · chạy/);
    expect(await services.vocabulary.list()).toHaveLength(1);
    await fireEvent.press(screen.getByTestId('meaning-separate-0'));
    await screen.findByTestId('add-saved');
    expect(await senses(services, 'run')).toEqual(['null · chạy', 'verb · chạy']);
  });

  it('refuses the same meaning listed twice', async () => {
    const services = await createTestServices();
    await renderApp(services);
    await openAddWord();
    await typeWord('run');
    await fireEvent.changeText(screen.getByTestId('meaning-input-0'), 'chạy');
    await fireEvent.press(screen.getByTestId('add-manual-meaning'));
    await fireEvent.changeText(screen.getByTestId('meaning-input-1'), 'Chạy ');
    await fireEvent.press(screen.getByTestId('add-save'));
    expect(await screen.findByText('This is the same as meaning 1.')).toBeTruthy();
    expect(await services.vocabulary.list()).toHaveLength(0);
  });

  it('saves nothing if storing one of several meanings fails', async () => {
    const services = await createTestServices();
    services.dictionary.answer('run', RUN_LOOKUP);
    jest.spyOn(services.vocabulary, 'addMeanings').mockRejectedValueOnce(new Error('disk I/O error'));
    await renderApp(services);
    await openAddWord();
    await lookUp(services, 'run');
    await fireEvent.press(await screen.findByTestId('suggestion-chạy'));
    await fireEvent.press(screen.getByTestId('suggestion-cuộc chạy'));
    await fireEvent.press(screen.getByTestId('add-save'));
    expect(await screen.findByTestId('add-save-error')).toHaveTextContent(/Nothing was saved/);
    expect(await services.vocabulary.list()).toHaveLength(0);
    // The picks are kept so the user can try again.
    expect(meaningValue(1)).toBe('cuộc chạy');
  });

  it('records an edited suggestion as the user’s own meaning', async () => {
    const services = await createTestServices();
    services.dictionary.answer('run', {
      status: 'found',
      word: 'run',
      phonetic: null,
      meanings: [{ text: 'chảy', partOfSpeech: 'verb' }],
      definitions: [],
    });
    await renderApp(services);
    await openAddWord();
    await lookUp(services, 'run');
    await fireEvent.press(await screen.findByTestId('suggestion-chảy'));
    await fireEvent.changeText(screen.getByTestId('meaning-input-0'), 'chạy');
    await fireEvent.press(screen.getByTestId('add-save'));
    await screen.findByTestId('add-saved');
    expect((await services.vocabulary.findSenses('run'))[0]?.verificationStatus).toBe('word_found');
  });

  it('makes up no meaning when the dictionary has no Vietnamese translation', async () => {
    const services = await createTestServices();
    services.dictionary.answer('house', {
      status: 'found',
      word: 'house',
      phonetic: null,
      meanings: [],
      definitions: [{ partOfSpeech: 'noun', definition: 'A structure serving as an abode.' }],
    });
    await renderApp(services);
    await openAddWord();
    await lookUp(services, 'house');
    expect(await screen.findByTestId('lookup-no-translation')).toBeTruthy();
    expect(screen.getByText(/none is made up for you/)).toBeTruthy();
    expect(screen.getByText(/A structure serving as an abode/)).toBeTruthy();
    // Nothing is filled in from the English definition.
    expect(meaningValue(0)).toBe('');
    expect(screen.getByTestId('add-save')).toBeDisabled();

    await fireEvent.changeText(screen.getByTestId('meaning-input-0'), 'ngôi nhà');
    await fireEvent.press(screen.getByTestId('add-save'));
    await screen.findByTestId('add-saved');
    expect((await services.vocabulary.findSenses('house'))[0]?.verificationStatus).toBe('word_found');
  });

  it.each([
    ['network', 'lookup-error-network', "Can't reach the dictionary"],
    ['timeout', 'lookup-error-timeout', 'The dictionary is taking too long'],
    ['rate_limited', 'lookup-error-rate_limited', 'Too many lookups'],
    ['server', 'lookup-error-server', 'The dictionary is unavailable'],
    ['malformed', 'lookup-error-malformed', 'Unexpected dictionary response'],
  ] as const)(
    'explains a %s error and still allows saving manually (offline add)',
    async (reason, testId, title) => {
      const services = await createTestServices();
      services.dictionary.fallback = { status: 'error', reason };
      await renderApp(services);
      await openAddWord();
      await lookUp(services, 'window');
      expect(await screen.findByTestId(testId)).toBeTruthy();
      expect(screen.getByText(title)).toBeTruthy();
      expect(meaningValue(0)).toBe('');

      await fireEvent.changeText(screen.getByTestId('meaning-input-0'), 'cửa sổ');
      await fireEvent.press(screen.getByTestId('add-save'));
      await screen.findByTestId('add-saved');
      expect((await services.vocabulary.findSenses('window'))[0]?.verificationStatus).toBe(
        'unverified',
      );
    },
  );

  it('saves manually without any lookup', async () => {
    const services = await createTestServices();
    await renderApp(services);
    await openAddWord();
    await typeWord('bridge');
    await fireEvent.changeText(screen.getByTestId('meaning-input-0'), 'cây cầu');
    await fireEvent.press(screen.getByTestId('add-save'));
    await screen.findByTestId('add-saved');
    expect(services.dictionary.calls).toEqual([]);
    expect((await services.vocabulary.findSenses('bridge'))[0]).toMatchObject({
      meaning: 'cây cầu',
      partOfSpeech: null,
      verificationStatus: 'unverified',
    });
  });

  it('reports a word the dictionary does not know', async () => {
    const services = await createTestServices();
    services.dictionary.answer('zzqx', { status: 'not_found', word: 'zzqx' });
    await renderApp(services);
    await openAddWord();
    await lookUp(services, 'zzqx');
    expect(await screen.findByTestId('lookup-not-found')).toBeTruthy();
  });

  it('validates the word before looking it up', async () => {
    const services = await createTestServices();
    await renderApp(services);
    await openAddWord();
    await lookUp(services, 'abc123');
    expect(
      await screen.findByText('Use letters only (spaces, hyphens and apostrophes are fine).'),
    ).toBeTruthy();
    expect(services.dictionary.calls).toEqual([]);
  });

  it('keeps Save disabled while the word or every meaning is empty', async () => {
    await renderApp(await createTestServices());
    await openAddWord();
    expect(screen.getByTestId('add-save')).toBeDisabled();
    await typeWord('   ');
    await fireEvent.changeText(screen.getByTestId('meaning-input-0'), 'x');
    expect(screen.getByTestId('add-save')).toBeDisabled();
  });

  it('drops suggestions picked for a different word but keeps typed meanings', async () => {
    const services = await createTestServices();
    services.dictionary.answer('run', RUN_LOOKUP);
    await renderApp(services);
    await openAddWord();
    await lookUp(services, 'run');
    await fireEvent.press(await screen.findByTestId('suggestion-chạy'));
    await fireEvent.press(screen.getByTestId('add-manual-meaning'));
    await fireEvent.changeText(screen.getByTestId('meaning-input-1'), 'tự gõ');
    await typeWord('walk');
    expect(meaningValue(0)).toBe('tự gõ');
    expect(screen.queryByTestId('meaning-input-1')).toBeNull();
  });

  it('shows newly added words in the library after going back', async () => {
    const services = await createTestServices();
    await renderApp(services);
    await openAddWord();
    await typeWord('apple');
    await fireEvent.changeText(screen.getByTestId('meaning-input-0'), 'quả táo');
    await fireEvent.press(screen.getByTestId('add-save'));
    await screen.findByTestId('add-saved');
    await fireEvent.press(screen.getByTestId('header-back'));
    expect(await screen.findByText('quả táo')).toBeTruthy();
  });

  it('lists saved meanings on lookup and still looks the word up for others', async () => {
    const services = await createTestServices([['House', 'ngôi nhà', 'noun']]);
    services.dictionary.answer('house', {
      status: 'found',
      word: 'house',
      phonetic: null,
      meanings: [{ text: 'chứa', partOfSpeech: 'verb' }],
      definitions: [],
    });
    await renderApp(services);
    await openAddWord();
    await lookUp(services, ' house ');
    expect(await screen.findByTestId('add-existing-senses')).toBeTruthy();
    expect(screen.getByText(/Saved meanings: noun · ngôi nhà/)).toBeTruthy();
    expect(services.dictionary.calls).toEqual(['house']);
    await fireEvent.press(await screen.findByTestId('suggestion-chứa'));
    await fireEvent.press(screen.getByTestId('add-save'));
    await screen.findByTestId('add-saved');
    expect(await senses(services, 'house')).toEqual(['noun · ngôi nhà', 'verb · chứa']);
  });
});

describe('edit word', () => {
  it('edits a meaning', async () => {
    const services = await createTestServices([['quiet', 'im lặng']]);
    await renderApp(services);
    await pressRow(services, 'quiet');
    await screen.findByTestId('edit-word-screen');
    expect(screen.getByTestId('edit-save')).toBeDisabled();

    await fireEvent.changeText(screen.getByTestId('edit-meaning-input'), 'yên tĩnh');
    await fireEvent.press(screen.getByTestId('edit-save'));
    expect(await screen.findByText('yên tĩnh')).toBeTruthy();
    expect((await services.vocabulary.findSenses('quiet'))[0]?.meaning).toBe('yên tĩnh');
  });

  it('blocks an edit that duplicates another entry, but allows another meaning', async () => {
    const services = await createTestServices([
      ['cat', 'con mèo'],
      ['dog', 'con chó'],
    ]);
    await renderApp(services);
    await pressRow(services, 'dog');
    await screen.findByTestId('edit-word-screen');
    await fireEvent.changeText(screen.getByTestId('edit-word-input'), 'Cat');
    await fireEvent.changeText(screen.getByTestId('edit-meaning-input'), 'Con mèo');
    await fireEvent.press(screen.getByTestId('edit-save'));
    expect(
      await screen.findByText('“Cat” with this meaning and part of speech is already in your notebook.'),
    ).toBeTruthy();

    await fireEvent.changeText(screen.getByTestId('edit-meaning-input'), 'mèo con');
    await fireEvent.press(screen.getByTestId('edit-save'));
    expect(await screen.findByTestId('library-screen')).toBeTruthy();
    expect((await services.vocabulary.findSenses('cat')).map(w => w.meaning).sort()).toEqual([
      'con mèo',
      'mèo con',
    ]);
  });

  it('changes the part of speech of an old, unclassified entry', async () => {
    const services = await createTestServices([['quiet', 'yên tĩnh']]);
    await renderApp(services);
    expect(screen.getByText('Chưa phân loại')).toBeTruthy();
    await pressRow(services, 'quiet');
    await screen.findByTestId('edit-word-screen');
    expect(screen.getByTestId('edit-save')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('pos-chip-adjective'));
    await fireEvent.press(screen.getByTestId('edit-save'));
    expect(await screen.findByText('adjective')).toBeTruthy();
    expect((await services.vocabulary.findSenses('quiet'))[0]?.partOfSpeech).toBe('adjective');
  });

  it('asks before an edit leaves two entries apart only by a missing part of speech', async () => {
    const services = await createTestServices([
      ['run', 'chạy', 'verb'],
      ['run', 'điều hành', 'verb'],
    ]);
    const other = (await services.vocabulary.findSenses('run')).find(w => w.meaning === 'điều hành')!;
    await renderApp(services);
    await fireEvent.press(screen.getByTestId(`word-row-${other.id}`));
    await screen.findByTestId('edit-word-screen');
    await fireEvent.changeText(screen.getByTestId('edit-meaning-input'), 'chạy');
    await fireEvent.press(screen.getByTestId('pos-chip-verb'));
    await fireEvent.press(screen.getByTestId('edit-save'));
    expect(await screen.findByTestId('edit-similar')).toBeTruthy();
    expect((await services.vocabulary.getById(other.id))?.meaning).toBe('điều hành');

    await fireEvent.press(screen.getByTestId('edit-save-anyway'));
    expect(await screen.findByTestId('library-screen')).toBeTruthy();
    expect(await services.vocabulary.getById(other.id)).toMatchObject({
      meaning: 'chạy',
      partOfSpeech: null,
    });
  });

  it('deletes a word only after confirmation', async () => {
    const services = await createTestServices([['apple', 'quả táo']]);
    const alertSpy = jest.spyOn(Alert, 'alert');
    await renderApp(services);
    await pressRow(services, 'apple');
    await screen.findByTestId('edit-word-screen');

    await fireEvent.press(screen.getByTestId('edit-delete'));
    expect(alertSpy).toHaveBeenCalledWith(
      'Delete “apple”?',
      expect.any(String),
      expect.any(Array),
    );
    const buttons = alertSpy.mock.calls[0][2]!;
    // Cancelling keeps the word.
    buttons.find(b => b.style === 'cancel')?.onPress?.();
    expect(await services.vocabulary.list()).toHaveLength(1);

    await waitFor(async () => {
      await buttons.find(b => b.style === 'destructive')!.onPress!();
    });
    expect(await screen.findByTestId('library-empty')).toBeTruthy();
    expect(await services.vocabulary.list()).toHaveLength(0);
    alertSpy.mockRestore();
  });
});
