import React from 'react';
import { Alert, AppState, AppStateStatus } from 'react-native';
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

function correctAnswer(prompt: string): string {
  return toMeaning.get(prompt) ?? toWord.get(prompt)!;
}

/** Index of the tile showing `text`, read from the rendered answer labels. */
function tileIndexFor(text: string): number {
  for (let i = 0; i < 4; i++) {
    const label = screen.getByTestId(`answer-${i}`).props.accessibilityLabel as string;
    if (label.slice(3) === text) {
      return i;
    }
  }
  throw new Error(`No tile shows ${text}`);
}

function currentPrompt(): string {
  return screen.getByTestId('quiz-prompt').props.children as string;
}

async function advance(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

async function startQuiz(services: TestServices, mode = 'mode-en_to_vi') {
  await render(<App createServices={async () => services} />);
  await screen.findByTestId('library-screen');
  await fireEvent.press(screen.getByTestId('library-quiz'));
  await screen.findByTestId('quiz-summary');
  await fireEvent.press(screen.getByTestId(mode));
  await fireEvent.press(screen.getByTestId('quiz-start'));
  await screen.findByTestId('quiz-prompt');
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('quiz setup', () => {
  it('works out the playable round per mode when one word has many meanings', async () => {
    // Four meanings of "run" plus two words: only "cat" and "dog" can be
    // asked English → Vietnamese, and nothing Vietnamese → English.
    const services = await createTestServices([
      ['run', 'chạy', 'verb'],
      ['run', 'cuộc chạy', 'noun'],
      ['run', 'điều hành', 'verb'],
      ['run', 'vận hành', 'verb'],
      ['cat', 'con mèo', 'noun'],
      ['dog', 'con chó', 'noun'],
    ]);
    await render(<App createServices={async () => services} />);
    await screen.findByTestId('library-screen');
    await fireEvent.press(screen.getByTestId('library-quiz'));
    expect(await screen.findByTestId('quiz-question-total')).toHaveTextContent('2');
    await fireEvent.press(screen.getByTestId('mode-vi_to_en'));
    expect(await screen.findByTestId('quiz-insufficient')).toBeTruthy();
    expect(screen.getByText(/belong to too few words for this mode/)).toBeTruthy();
    expect(screen.getByTestId('quiz-start')).toBeDisabled();
  });

  it('explains when there are not enough words and disables Start', async () => {
    const services = await createTestServices(SEED.slice(0, 2));
    await render(<App createServices={async () => services} />);
    await screen.findByTestId('library-screen');
    await fireEvent.press(screen.getByTestId('library-quiz'));
    expect(await screen.findByTestId('quiz-insufficient')).toBeTruthy();
    expect(screen.getByText(/Add 2 more to start playing/)).toBeTruthy();
    expect(screen.getByTestId('quiz-start')).toBeDisabled();
  });

  it('offers a shorter round when there are fewer than ten words', async () => {
    const services = await createTestServices(SEED.slice(0, 5));
    await render(<App createServices={async () => services} />);
    await screen.findByTestId('library-screen');
    await fireEvent.press(screen.getByTestId('library-quiz'));
    expect(await screen.findByTestId('quiz-short-round')).toBeTruthy();
    expect(screen.getByTestId('quiz-start')).toBeEnabled();
  });

  it('caps a 20-question round at the words available', async () => {
    const services = await createTestServices(SEED);
    await render(<App createServices={async () => services} />);
    await screen.findByTestId('library-screen');
    await fireEvent.press(screen.getByTestId('library-quiz'));
    await screen.findByTestId('quiz-summary');
    expect(screen.getByTestId('quiz-question-total')).toHaveTextContent('10');
    expect(screen.queryByTestId('quiz-short-round')).toBeNull();

    await fireEvent.press(screen.getByTestId('count-20'));
    expect(screen.getByTestId('quiz-question-total')).toHaveTextContent('11');
    expect(screen.getByText(/Add more words for a full 20-question round/)).toBeTruthy();
  });

  it('plays a round of a custom length', async () => {
    const services = await createTestServices(SEED);
    await render(<App createServices={async () => services} />);
    await screen.findByTestId('library-screen');
    await fireEvent.press(screen.getByTestId('library-quiz'));
    await screen.findByTestId('quiz-summary');
    await fireEvent.press(screen.getByTestId('count-custom'));
    expect(screen.getByTestId('quiz-start')).toBeDisabled();

    await fireEvent.changeText(screen.getByTestId('count-custom-input'), '0');
    expect(screen.getByText('Enter a whole number from 1 to 100.')).toBeTruthy();
    expect(screen.getByTestId('quiz-start')).toBeDisabled();

    await fireEvent.changeText(screen.getByTestId('count-custom-input'), '3');
    expect(screen.getByTestId('quiz-question-total')).toHaveTextContent('3');
    await fireEvent.press(screen.getByTestId('quiz-start'));
    await screen.findByTestId('quiz-prompt');
    expect(screen.getByTestId('quiz-progress')).toHaveTextContent('Question 1 of 3');
  });
});

describe('quiz gameplay', () => {
  it('scores a fast correct answer and shows feedback', async () => {
    await startQuiz(await createTestServices(SEED));
    expect(screen.getByTestId('quiz-progress')).toHaveTextContent('Question 1 of 10');
    expect(screen.getByTestId('quiz-seconds')).toHaveTextContent('15');

    await advance(3_000);
    await fireEvent.press(screen.getByTestId(`answer-${tileIndexFor(correctAnswer(currentPrompt()))}`));

    expect(screen.getByTestId('feedback-correct')).toBeTruthy();
    expect(screen.getByText('+900 points')).toBeTruthy();
    expect(screen.getByTestId('quiz-score')).toHaveTextContent('900');
  });

  it('gives no points for a wrong answer and reveals the right one', async () => {
    await startQuiz(await createTestServices(SEED));
    const right = correctAnswer(currentPrompt());
    const rightIndex = tileIndexFor(right);
    const wrongIndex = (rightIndex + 1) % 4;
    await fireEvent.press(screen.getByTestId(`answer-${wrongIndex}`));
    expect(screen.getByTestId('feedback-incorrect')).toBeTruthy();
    expect(screen.getByText(`Answer: ${right}`)).toBeTruthy();
    expect(screen.getByTestId(`answer-${wrongIndex}-wrong`)).toBeTruthy();
    expect(screen.getByTestId(`answer-${rightIndex}-correct`)).toBeTruthy();
    expect(screen.getByTestId('quiz-score')).toHaveTextContent('0');
  });

  it('times out after 15 seconds with zero points, then moves on', async () => {
    await startQuiz(await createTestServices(SEED));
    await advance(14_900);
    expect(screen.queryByTestId('feedback-timeout')).toBeNull();
    await advance(200);
    expect(screen.getByTestId('feedback-timeout')).toBeTruthy();
    expect(screen.getByTestId('quiz-score')).toHaveTextContent('0');
    // Late taps after the deadline change nothing.
    await fireEvent.press(screen.getByTestId('answer-0'));
    expect(screen.getByTestId('quiz-score')).toHaveTextContent('0');

    await advance(FEEDBACK_MS);
    expect(screen.getByTestId('quiz-progress')).toHaveTextContent('Question 2 of 10');
    expect(screen.getByTestId('quiz-seconds')).toHaveTextContent('15');
  });

  it('ignores a double tap', async () => {
    await startQuiz(await createTestServices(SEED));
    const right = tileIndexFor(correctAnswer(currentPrompt()));
    const tile = screen.getByTestId(`answer-${right}`);
    await fireEvent.press(tile);
    await fireEvent.press(tile);
    await fireEvent.press(screen.getByTestId(`answer-${(right + 1) % 4}`));
    expect(screen.getByTestId('quiz-score')).toHaveTextContent('1,000');
    expect(screen.getByTestId('feedback-correct')).toBeTruthy();
  });

  it('pauses when the app goes to the background and resumes with the same time left', async () => {
    let listener: ((state: AppStateStatus) => void) | undefined;
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
      listener = handler as (state: AppStateStatus) => void;
      return { remove: () => {} } as ReturnType<typeof AppState.addEventListener>;
    });
    await startQuiz(await createTestServices(SEED));
    await advance(4_000);
    await act(async () => listener?.('background'));
    expect(screen.getByTestId('quiz-paused')).toBeTruthy();

    await advance(60_000);
    expect(screen.queryByTestId('feedback-timeout')).toBeNull();

    await fireEvent.press(screen.getByTestId('quiz-resume'));
    expect(screen.getByTestId('quiz-seconds')).toHaveTextContent('11');
    await advance(10_900);
    expect(screen.queryByTestId('feedback-timeout')).toBeNull();
    await advance(200);
    expect(screen.getByTestId('feedback-timeout')).toBeTruthy();
  });

  it('opens the next question paused if the app was left during feedback', async () => {
    await startQuiz(await createTestServices(SEED));
    await fireEvent.press(screen.getByTestId('answer-0'));
    const original = Object.getOwnPropertyDescriptor(AppState, 'currentState')!;
    Object.defineProperty(AppState, 'currentState', { value: 'background', configurable: true });
    try {
      await advance(FEEDBACK_MS);
      expect(screen.getByTestId('quiz-progress')).toHaveTextContent('Question 2 of 10');
      expect(screen.getByTestId('quiz-paused')).toBeTruthy();
      await advance(30_000);
      expect(screen.queryByTestId('feedback-timeout')).toBeNull();
    } finally {
      Object.defineProperty(AppState, 'currentState', original);
    }
  });

  it('asks before quitting a quiz in progress', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert');
    await startQuiz(await createTestServices(SEED));
    await fireEvent.press(screen.getByTestId('quiz-quit'));
    expect(alertSpy).toHaveBeenCalledWith('Quit this quiz?', expect.any(String), expect.any(Array));
    const buttons = alertSpy.mock.calls[0][2]!;
    await act(async () => buttons.find(b => b.style === 'cancel')?.onPress?.());
    expect(screen.getByTestId('quiz-prompt')).toBeTruthy();
    await act(async () => buttons.find(b => b.style === 'destructive')?.onPress?.());
    expect(await screen.findByTestId('quiz-setup-screen')).toBeTruthy();
  });

  it('plays a full mixed quiz of unique words and saves the result', async () => {
    const services = await createTestServices(SEED);
    await startQuiz(services, 'mode-mixed');
    const prompts: string[] = [];
    for (let q = 0; q < 10; q++) {
      expect(screen.getByTestId('quiz-progress')).toHaveTextContent(`Question ${q + 1} of 10`);
      const prompt = currentPrompt();
      prompts.push(prompt);
      const right = tileIndexFor(correctAnswer(prompt));
      // Answer the first five correctly and instantly, the rest wrongly.
      await fireEvent.press(screen.getByTestId(`answer-${q < 5 ? right : (right + 1) % 4}`));
      await advance(FEEDBACK_MS);
    }
    const words = new Set(prompts.map(p => (toMeaning.has(p) ? p : toWord.get(p))));
    expect(words.size).toBe(10);

    expect(await screen.findByTestId('quiz-results-screen')).toBeTruthy();
    const [session] = await services.quizHistory.listRecent();
    expect(session).toMatchObject({
      mode: 'mixed',
      questionCount: 10,
      correctCount: 5,
      totalScore: 5_000,
    });
    const stored = await services.quizHistory.getResult(session.id);
    expect(stored?.answers).toHaveLength(10);
    expect(stored?.answers.filter(a => a.outcome === 'incorrect')).toHaveLength(5);
  });
});

describe('quiz with several meanings and word classes', () => {
  it('shows the word class with the prompt and keeps one correct answer per question', async () => {
    const services = await createTestServices([
      ...SEED.slice(0, 6).map(([w, m]) => [w, m, 'noun'] as [string, string, 'noun']),
      ['run', 'điều hành', 'verb'],
      ['light', 'nhẹ', 'adjective'],
      ['light', 'ánh sáng', 'noun'],
    ]);
    const all = await services.vocabulary.list();
    await startQuiz(services);
    for (let i = 0; i < all.length; i++) {
      const prompt = currentPrompt();
      const senses = all.filter(w => w.word === prompt);
      const shown = [0, 1, 2, 3].map(t =>
        (screen.getByTestId(`answer-${t}`).props.accessibilityLabel as string).slice(3),
      );
      const correct = shown.filter(text => senses.some(w => w.meaning === text));
      expect(correct).toHaveLength(1);
      const target = senses.find(w => w.meaning === correct[0])!;
      expect(screen.getByTestId('quiz-prompt-pos')).toHaveTextContent(target.partOfSpeech!);
      await fireEvent.press(screen.getByTestId(`answer-${tileIndexFor(correct[0])}`));
      await advance(FEEDBACK_MS);
    }
    expect(await screen.findByTestId('quiz-results-screen')).toBeTruthy();
  });
});
