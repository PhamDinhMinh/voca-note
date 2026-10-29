import React from 'react';
import { Alert } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import App from '../../src/app/App';
import { createTestServices, TestServices } from '../../src/test-utils/testServices';

async function renderApp(services: TestServices) {
  await render(<App createServices={async () => services} />);
  await screen.findByTestId('library-screen');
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

describe('add word', () => {
  it('looks up a word, saves the chosen meaning and resets for the next word', async () => {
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

    await fireEvent.changeText(screen.getByTestId('add-word-input'), 'beautiful');
    await fireEvent.press(screen.getByTestId('add-lookup'));
    expect(await screen.findByTestId('lookup-found')).toBeTruthy();
    expect(screen.getByText('/ˈbjuː.tɪ.fəl/')).toBeTruthy();
    expect(screen.getByText(/may not be exact/)).toBeTruthy();

    // Nothing is saved until the user confirms.
    expect(await services.vocabulary.list()).toHaveLength(0);

    await fireEvent.press(screen.getByTestId('meaning-chip-xinh đẹp'));
    expect(screen.getByTestId('add-meaning-input').props.value).toBe('xinh đẹp');
    await fireEvent.press(screen.getByTestId('add-save'));

    expect(await screen.findByTestId('add-saved')).toBeTruthy();
    expect(screen.getByTestId('add-word-input').props.value).toBe('');
    expect(screen.getByTestId('add-meaning-input').props.value).toBe('');
    expect(await services.vocabulary.list()).toEqual([
      expect.objectContaining({
        word: 'beautiful',
        meaning: 'xinh đẹp',
        phonetic: '/ˈbjuː.tɪ.fəl/',
        verificationStatus: 'dictionary_match',
      }),
    ]);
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
    await fireEvent.changeText(screen.getByTestId('add-word-input'), 'run');
    await fireEvent.press(screen.getByTestId('add-lookup'));
    await fireEvent.press(await screen.findByTestId('meaning-chip-chảy'));
    await fireEvent.changeText(screen.getByTestId('add-meaning-input'), 'chạy');
    await fireEvent.press(screen.getByTestId('add-save'));
    await screen.findByTestId('add-saved');
    expect((await services.vocabulary.findByWord('run'))?.verificationStatus).toBe('word_found');
  });

  it('lets the user type a meaning when there is no Vietnamese translation', async () => {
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
    await fireEvent.changeText(screen.getByTestId('add-word-input'), 'house');
    await fireEvent.press(screen.getByTestId('add-lookup'));
    expect(await screen.findByTestId('lookup-no-translation')).toBeTruthy();
    expect(screen.getByText(/A structure serving as an abode/)).toBeTruthy();

    await fireEvent.changeText(screen.getByTestId('add-meaning-input'), 'ngôi nhà');
    await fireEvent.press(screen.getByTestId('add-save'));
    await screen.findByTestId('add-saved');
    expect((await services.vocabulary.findByWord('house'))?.verificationStatus).toBe('word_found');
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
      await fireEvent.changeText(screen.getByTestId('add-word-input'), 'window');
      await fireEvent.press(screen.getByTestId('add-lookup'));
      expect(await screen.findByTestId(testId)).toBeTruthy();
      expect(screen.getByText(title)).toBeTruthy();

      await fireEvent.changeText(screen.getByTestId('add-meaning-input'), 'cửa sổ');
      await fireEvent.press(screen.getByTestId('add-save'));
      await screen.findByTestId('add-saved');
      expect((await services.vocabulary.findByWord('window'))?.verificationStatus).toBe(
        'unverified',
      );
    },
  );

  it('saves manually without any lookup', async () => {
    const services = await createTestServices();
    await renderApp(services);
    await openAddWord();
    await fireEvent.changeText(screen.getByTestId('add-word-input'), 'bridge');
    await fireEvent.changeText(screen.getByTestId('add-meaning-input'), 'cây cầu');
    await fireEvent.press(screen.getByTestId('add-save'));
    await screen.findByTestId('add-saved');
    expect(services.dictionary.calls).toEqual([]);
    expect(await services.vocabulary.findByWord('bridge')).toMatchObject({
      meaning: 'cây cầu',
      verificationStatus: 'unverified',
    });
  });

  it('reports a word the dictionary does not know', async () => {
    const services = await createTestServices();
    services.dictionary.answer('zzqx', { status: 'not_found', word: 'zzqx' });
    await renderApp(services);
    await openAddWord();
    await fireEvent.changeText(screen.getByTestId('add-word-input'), 'zzqx');
    await fireEvent.press(screen.getByTestId('add-lookup'));
    expect(await screen.findByTestId('lookup-not-found')).toBeTruthy();
  });

  it('validates the word before looking it up', async () => {
    const services = await createTestServices();
    await renderApp(services);
    await openAddWord();
    await fireEvent.changeText(screen.getByTestId('add-word-input'), 'abc123');
    await fireEvent.press(screen.getByTestId('add-lookup'));
    expect(
      await screen.findByText('Use letters only (spaces, hyphens and apostrophes are fine).'),
    ).toBeTruthy();
    expect(services.dictionary.calls).toEqual([]);
  });

  it('keeps Save disabled while the word or meaning is empty', async () => {
    await renderApp(await createTestServices());
    await openAddWord();
    expect(screen.getByTestId('add-save')).toBeDisabled();
    await fireEvent.changeText(screen.getByTestId('add-word-input'), '   ');
    await fireEvent.changeText(screen.getByTestId('add-meaning-input'), 'x');
    expect(screen.getByTestId('add-save')).toBeDisabled();
  });

  it('detects a duplicate on lookup and offers to edit the existing entry', async () => {
    const services = await createTestServices([['House', 'ngôi nhà']]);
    await renderApp(services);
    await openAddWord();
    await fireEvent.changeText(screen.getByTestId('add-word-input'), ' house ');
    await fireEvent.press(screen.getByTestId('add-lookup'));
    expect(await screen.findByTestId('add-duplicate')).toBeTruthy();
    expect(screen.getByText('Saved meaning: ngôi nhà')).toBeTruthy();
    expect(services.dictionary.calls).toEqual([]);

    await fireEvent.press(screen.getByText('Edit it instead'));
    expect(await screen.findByTestId('edit-word-screen')).toBeTruthy();
  });

  it('detects a duplicate on save', async () => {
    const services = await createTestServices([['river', 'dòng sông']]);
    await renderApp(services);
    await openAddWord();
    await fireEvent.changeText(screen.getByTestId('add-word-input'), 'River');
    await fireEvent.changeText(screen.getByTestId('add-meaning-input'), 'sông');
    await fireEvent.press(screen.getByTestId('add-save'));
    expect(await screen.findByTestId('add-duplicate')).toBeTruthy();
    expect(await services.vocabulary.list()).toHaveLength(1);
  });

  it('shows newly added words in the library after going back', async () => {
    const services = await createTestServices();
    await renderApp(services);
    await openAddWord();
    await fireEvent.changeText(screen.getByTestId('add-word-input'), 'apple');
    await fireEvent.changeText(screen.getByTestId('add-meaning-input'), 'quả táo');
    await fireEvent.press(screen.getByTestId('add-save'));
    await screen.findByTestId('add-saved');
    await fireEvent.press(screen.getByTestId('header-back'));
    expect(await screen.findByText('quả táo')).toBeTruthy();
  });
});

describe('edit word', () => {
  it('edits a meaning', async () => {
    const services = await createTestServices([['quiet', 'im lặng']]);
    await renderApp(services);
    await fireEvent.press(screen.getByTestId('word-row-quiet'));
    await screen.findByTestId('edit-word-screen');
    expect(screen.getByTestId('edit-save')).toBeDisabled();

    await fireEvent.changeText(screen.getByTestId('edit-meaning-input'), 'yên tĩnh');
    await fireEvent.press(screen.getByTestId('edit-save'));
    expect(await screen.findByText('yên tĩnh')).toBeTruthy();
    expect((await services.vocabulary.findByWord('quiet'))?.meaning).toBe('yên tĩnh');
  });

  it('blocks renaming a word onto an existing one', async () => {
    const services = await createTestServices([
      ['cat', 'con mèo'],
      ['dog', 'con chó'],
    ]);
    await renderApp(services);
    await fireEvent.press(screen.getByTestId('word-row-dog'));
    await screen.findByTestId('edit-word-screen');
    await fireEvent.changeText(screen.getByTestId('edit-word-input'), 'Cat');
    await fireEvent.press(screen.getByTestId('edit-save'));
    expect(await screen.findByText('“Cat” is already in your notebook.')).toBeTruthy();
  });

  it('deletes a word only after confirmation', async () => {
    const services = await createTestServices([['apple', 'quả táo']]);
    const alertSpy = jest.spyOn(Alert, 'alert');
    await renderApp(services);
    await fireEvent.press(screen.getByTestId('word-row-apple'));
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
