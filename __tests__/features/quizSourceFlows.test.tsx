import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import App from '../../src/app/App';
import { FEEDBACK_MS } from '../../src/features/quiz/hooks/useQuizGame';
import { createTestServices, TestServices } from '../../src/test-utils/testServices';

const SEED: Array<[string, string]> = [
  ['house', 'ngôi nhà'],
  ['beautiful', 'đẹp'],
  ['run', 'chạy'],
  ['ice cream', 'kem'],
  ['resilient', 'kiên cường'],
  ['window', 'cửa sổ'],
  ['river', 'dòng sông'],
  ['teacher', 'giáo viên'],
  ['apple', 'quả táo'],
  ['happy', 'vui vẻ'],
  ['quiet', 'yên tĩnh'],
];
const toMeaning = new Map(SEED);
const toWord = new Map(SEED.map(([w, m]) => [m, w]));
const wordOf = (prompt: string) => (toMeaning.has(prompt) ? prompt : toWord.get(prompt)!);
const answerFor = (prompt: string) => toMeaning.get(prompt) ?? toWord.get(prompt)!;

function tileIndexFor(text: string): number {
  for (let i = 0; i < 4; i++) {
    const label = screen.getByTestId(`answer-${i}`).props.accessibilityLabel as string;
    if (label.slice(3) === text) {
      return i;
    }
  }
  throw new Error(`No tile shows ${text}`);
}

const currentPrompt = () => screen.getByTestId('quiz-prompt').props.children as string;

async function advance(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

async function openSetup(services: TestServices) {
  await render(<App createServices={async () => services} />);
  await screen.findByTestId('library-screen');
  await fireEvent.press(screen.getByTestId('library-quiz'));
  await screen.findByTestId('quiz-setup-screen');
  await screen.findByTestId('source-all');
}

async function idOf(services: TestServices, word: string) {
  return (await services.vocabulary.findSenses(word))[0].id;
}

/** Plays the round, answering `wrong` words wrongly; returns the words asked. */
async function playRound(wrong: Set<string> = new Set()): Promise<string[]> {
  const asked: string[] = [];
  await screen.findByTestId('quiz-prompt');
  const total = Number(
    /of (\d+)/.exec(String(screen.getByTestId('quiz-progress').props.children.join('')))![1],
  );
  for (let q = 0; q < total; q++) {
    const prompt = currentPrompt();
    asked.push(wordOf(prompt));
    const right = tileIndexFor(answerFor(prompt));
    await fireEvent.press(
      screen.getByTestId(`answer-${wrong.has(wordOf(prompt)) ? (right + 1) % 4 : right}`),
    );
    await advance(FEEDBACK_MS);
  }
  await screen.findByTestId('quiz-results-screen');
  return asked;
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('choosing the words of a quiz', () => {
  it('starts with every word, as before', async () => {
    const services = await createTestServices(SEED);
    await openSetup(services);
    expect(screen.getByTestId('source-all').props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(screen.getByText('Every word in your library (11)')).toBeTruthy();
    expect(screen.getByTestId('quiz-question-total')).toHaveTextContent('10');
    expect(screen.getByTestId('quiz-start')).toBeEnabled();
  });

  it('opens the picker, searches English and Vietnamese, and counts the picks', async () => {
    const services = await createTestServices(SEED);
    await openSetup(services);
    await fireEvent.press(screen.getByTestId('source-chosen'));
    await screen.findByTestId('quiz-word-picker');
    expect(screen.getByText('0 of 11 words selected')).toBeTruthy();

    await fireEvent.changeText(screen.getByTestId('pick-search'), 'song');
    // "dòng sông" matches without diacritics.
    const river = await idOf(services, 'river');
    expect(screen.getByTestId(`pick-${river}`)).toBeTruthy();
    expect(screen.queryByTestId(`pick-${await idOf(services, 'house')}`)).toBeNull();
    await fireEvent.press(screen.getByTestId(`pick-${river}`));
    expect(screen.getByTestId(`pick-${river}`).props.accessibilityState).toMatchObject({
      checked: true,
    });

    await fireEvent.changeText(screen.getByTestId('pick-search'), 'APP');
    await fireEvent.press(screen.getByTestId(`pick-${await idOf(services, 'apple')}`));
    expect(screen.getByText('2 of 11 words selected')).toBeTruthy();

    await fireEvent.changeText(screen.getByTestId('pick-search'), 'zzz');
    expect(screen.getByTestId('pick-no-matches')).toBeTruthy();
    expect(screen.getByTestId('pick-select-all')).toBeDisabled();

    await fireEvent.changeText(screen.getByTestId('pick-search'), '');
    await fireEvent.press(screen.getByTestId('pick-done'));
    await screen.findByTestId('quiz-setup-screen');
    expect(await screen.findByText('2 words selected')).toBeTruthy();
    expect(screen.getByTestId('quiz-question-total')).toHaveTextContent('2');
    expect(screen.getByTestId('quiz-short-round')).toHaveTextContent(
      'The words you picked are enough for 2 questions, so this round is shorter than 10.',
    );
  });

  it('selects and deselects all, or only the words a search shows', async () => {
    const services = await createTestServices(SEED);
    await openSetup(services);
    await fireEvent.press(screen.getByTestId('source-chosen'));
    await screen.findByTestId('quiz-word-picker');
    expect(screen.getByTestId('pick-clear-all')).toBeDisabled();

    await fireEvent.press(screen.getByTestId('pick-select-all'));
    expect(screen.getByText('11 of 11 words selected')).toBeTruthy();
    expect(screen.getByTestId('pick-select-all')).toBeDisabled();
    expect(screen.getByTestId('pick-done')).toHaveTextContent('Use 11 words');

    await fireEvent.changeText(screen.getByTestId('pick-search'), 'r');
    const shown = screen.getAllByRole('checkbox').length;
    expect(screen.getByTestId('pick-scope')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('pick-clear-all'));
    expect(screen.getByText(`${11 - shown} of 11 words selected`)).toBeTruthy();

    await fireEvent.changeText(screen.getByTestId('pick-search'), '');
    await fireEvent.press(screen.getByTestId('pick-clear-all'));
    expect(screen.getByText('0 of 11 words selected')).toBeTruthy();
    expect(screen.getByTestId('pick-done')).toHaveTextContent('Done');
  });

  it('keeps Start off until a word is chosen', async () => {
    const services = await createTestServices(SEED);
    await openSetup(services);
    await fireEvent.press(screen.getByTestId('source-chosen'));
    await screen.findByTestId('quiz-word-picker');
    await fireEvent.press(screen.getByTestId('pick-done'));
    await screen.findByTestId('quiz-setup-screen');
    expect(await screen.findByTestId('quiz-none-chosen')).toBeTruthy();
    expect(screen.getByTestId('quiz-start')).toBeDisabled();

    // Back to every word: the usual quiz is untouched.
    await fireEvent.press(screen.getByTestId('source-all'));
    expect(screen.getByTestId('quiz-start')).toBeEnabled();
  });

  it('explains when the library is too small to make choices for the picked words', async () => {
    const services = await createTestServices(SEED.slice(0, 3));
    await openSetup(services);
    await fireEvent.press(screen.getByTestId('source-chosen'));
    await screen.findByTestId('quiz-word-picker');
    await fireEvent.press(screen.getByTestId('pick-select-all'));
    await fireEvent.press(screen.getByTestId('pick-done'));
    await screen.findByTestId('quiz-setup-screen');
    expect(await screen.findByTestId('quiz-insufficient')).toBeTruthy();
    expect(screen.getByText(/Add 1 more to start playing/)).toBeTruthy();
    expect(screen.getByTestId('quiz-start')).toBeDisabled();
  });

  it('asks only the picked words, saves the round and replays the same words', async () => {
    const services = await createTestServices(SEED);
    await openSetup(services);
    await fireEvent.press(screen.getByTestId('source-chosen'));
    await screen.findByTestId('quiz-word-picker');
    for (const word of ['house', 'run', 'quiet']) {
      await fireEvent.press(screen.getByTestId(`pick-${await idOf(services, word)}`));
    }
    await fireEvent.press(screen.getByTestId('pick-done'));
    await screen.findByTestId('quiz-setup-screen');
    // 20 asked for, 3 picked: a 3-question round.
    await fireEvent.press(await screen.findByTestId('count-20'));
    expect(screen.getByTestId('quiz-question-total')).toHaveTextContent('3');
    await fireEvent.press(screen.getByTestId('mode-mixed'));
    await fireEvent.press(screen.getByTestId('quiz-start'));

    const asked = await playRound(new Set(['run']));
    expect(asked.sort()).toEqual(['house', 'quiet', 'run']);
    const [session] = await services.quizHistory.listRecent();
    expect(session).toMatchObject({ mode: 'mixed', questionCount: 3, correctCount: 2 });
    expect(session.totalScore).toBe(2_000);
    expect(await services.quizHistory.listMissedWordIds()).toEqual([await idOf(services, 'run')]);

    await fireEvent.press(screen.getByTestId('results-play-again'));
    expect((await playRound()).sort()).toEqual(['house', 'quiet', 'run']);
  });

  it('forgets picked words deleted before the round starts', async () => {
    const services = await createTestServices(SEED);
    await openSetup(services);
    await fireEvent.press(screen.getByTestId('source-chosen'));
    await screen.findByTestId('quiz-word-picker');
    await fireEvent.press(screen.getByTestId(`pick-${await idOf(services, 'house')}`));
    await fireEvent.press(screen.getByTestId(`pick-${await idOf(services, 'run')}`));
    await fireEvent.press(screen.getByTestId('pick-done'));
    await screen.findByTestId('quiz-setup-screen');
    await services.vocabulary.remove(await idOf(services, 'house'));
    // Coming back to the screen reloads the library.
    await fireEvent.press(screen.getByTestId('quiz-choose-words'));
    await screen.findByTestId('quiz-word-picker');
    expect(await screen.findByText('1 of 10 words selected')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('pick-done'));
    await screen.findByTestId('quiz-setup-screen');
    expect(await screen.findByText('1 word selected')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('quiz-start'));
    expect(await playRound()).toEqual(['run']);
  });
});

describe('practising missed words', () => {
  it('has nothing to practise before any mistake', async () => {
    const services = await createTestServices(SEED);
    await openSetup(services);
    await fireEvent.press(screen.getByTestId('source-missed'));
    expect(await screen.findByTestId('quiz-no-missed')).toBeTruthy();
    expect(screen.getByTestId('quiz-start')).toBeDisabled();
  });

  it('asks the words answered wrong last time until they are right', async () => {
    const services = await createTestServices(SEED);
    await openSetup(services);
    await fireEvent.press(screen.getByTestId('mode-en_to_vi'));
    await fireEvent.press(screen.getByTestId('quiz-start'));
    const wrong = new Set(['house', 'apple', 'quiet']);
    const first = await playRound(wrong);
    const missed = first.filter(w => wrong.has(w)).sort();
    expect(missed.length).toBeGreaterThan(0);

    await fireEvent.press(screen.getByTestId('results-home'));
    await fireEvent.press(await screen.findByTestId('library-quiz'));
    await fireEvent.press(await screen.findByTestId('source-missed'));
    expect(
      await screen.findByText(
        `${missed.length === 1 ? '1 word' : `${missed.length} words`} you got wrong last time`,
      ),
    ).toBeTruthy();
    expect(screen.getByTestId('quiz-question-total')).toHaveTextContent(String(missed.length));
    await fireEvent.press(screen.getByTestId('quiz-start'));
    expect((await playRound()).sort()).toEqual(missed);

    // All put right: nothing left for "Play again".
    await fireEvent.press(screen.getByTestId('results-play-again'));
    expect(await screen.findByText('You have no missed words right now. Nice work!')).toBeTruthy();
  });
});
