import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import App from '../../src/app/App';
import { FEEDBACK_MS } from '../../src/features/quiz/hooks/useQuizGame';
import { createTestServices, TestServices } from '../../src/test-utils/testServices';

const SEED: Array<[string, string]> = [
  ['house', 'ngôi nhà'],
  ['beautiful', 'đẹp'],
  ['run', 'chạy'],
  ['ice cream', 'kem'],
  ['resilient', 'kiên cường'],
];
const toMeaning = new Map(SEED);

function tileIndexFor(text: string): number {
  for (let i = 0; i < 4; i++) {
    const label = screen.getByTestId(`answer-${i}`).props.accessibilityLabel as string;
    if (label.slice(3) === text) {
      return i;
    }
  }
  throw new Error(`No tile shows ${text}`);
}

async function advance(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

/**
 * Plays an English → Vietnamese round of five questions. `plan` says what to
 * do on each question: answer right, answer wrong, or let the timer run out.
 */
async function playRound(services: TestServices, plan: Array<'right' | 'wrong' | 'timeout'>) {
  await render(<App createServices={async () => services} />);
  await screen.findByTestId('library-screen');
  await fireEvent.press(screen.getByTestId('library-quiz'));
  await screen.findByTestId('quiz-summary');
  await fireEvent.press(screen.getByTestId('quiz-start'));
  await screen.findByTestId('quiz-prompt');
  const missed: string[] = [];
  for (const step of plan) {
    const prompt = screen.getByTestId('quiz-prompt').props.children as string;
    if (step === 'timeout') {
      missed.push(prompt);
      await advance(15_100);
    } else {
      const right = tileIndexFor(toMeaning.get(prompt)!);
      if (step === 'wrong') {
        missed.push(prompt);
      }
      await fireEvent.press(screen.getByTestId(`answer-${step === 'right' ? right : (right + 1) % 4}`));
    }
    await advance(FEEDBACK_MS);
  }
  await screen.findByTestId('quiz-results-screen');
  await advance(1_000); // let the score count-up finish
  return missed;
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('quiz results', () => {
  it('shows score, counts, accuracy and the words to review', async () => {
    const services = await createTestServices(SEED);
    const missed = await playRound(services, ['right', 'wrong', 'timeout', 'right', 'right']);

    expect(screen.getByTestId('results-score')).toHaveTextContent('3,000');
    expect(screen.getByLabelText('Correct: 3')).toBeTruthy();
    expect(screen.getByLabelText('Incorrect: 2')).toBeTruthy();
    expect(screen.getByLabelText('Accuracy: 60%')).toBeTruthy();
    for (const word of missed) {
      expect(screen.getByText(word)).toBeTruthy();
    }
    expect(screen.queryByTestId('results-not-saved')).toBeNull();
  });

  it('reviews incorrect and timed-out words', async () => {
    const services = await createTestServices(SEED);
    const missed = await playRound(services, ['wrong', 'timeout', 'right', 'right', 'right']);
    await fireEvent.press(screen.getByTestId('results-review'));
    await screen.findByTestId('review-screen');
    expect(screen.getByText('2 words to practise')).toBeTruthy();

    const wrongCard = within(screen.getByTestId(`review-${missed[0]}`));
    expect(wrongCard.getByText(toMeaning.get(missed[0])!)).toBeTruthy();
    expect(wrongCard.getByText(/You chose:/)).toBeTruthy();
    const timeoutCard = within(screen.getByTestId(`review-${missed[1]}`));
    expect(timeoutCard.getByText('Time ran out')).toBeTruthy();

    await fireEvent.press(screen.getByText('Back to results'));
    expect(await screen.findByTestId('quiz-results-screen')).toBeTruthy();
  });

  it('hides review for a perfect round', async () => {
    const services = await createTestServices(SEED);
    await playRound(services, ['right', 'right', 'right', 'right', 'right']);
    expect(screen.getByTestId('results-perfect')).toBeTruthy();
    expect(screen.queryByTestId('results-review')).toBeNull();
    expect(screen.getByTestId('results-score')).toHaveTextContent('5,000');
  });

  it('plays again with a fresh round', async () => {
    const services = await createTestServices(SEED);
    await playRound(services, ['right', 'right', 'right', 'right', 'right']);
    await fireEvent.press(screen.getByTestId('results-play-again'));
    expect(await screen.findByTestId('quiz-prompt')).toBeTruthy();
    expect(screen.getByTestId('quiz-progress')).toHaveTextContent('Question 1 of 5');
    expect(screen.getByTestId('quiz-score')).toHaveTextContent('0');
  });

  it('returns home and shows the round in recent results', async () => {
    const services = await createTestServices(SEED);
    await playRound(services, ['right', 'wrong', 'right', 'right', 'right']);
    await fireEvent.press(screen.getByTestId('results-home'));
    await screen.findByTestId('library-screen');
    await fireEvent.press(screen.getByTestId('library-quiz'));
    const recent = await screen.findByTestId('recent-results');
    expect(within(recent).getByText('4,000')).toBeTruthy();
    expect(within(recent).getByText(/4\/5 correct · 80%/)).toBeTruthy();
  });

  it('still shows results when saving history fails', async () => {
    const services = await createTestServices(SEED);
    jest.spyOn(services.quizHistory, 'saveResult').mockRejectedValue(new Error('disk full'));
    await playRound(services, ['right', 'right', 'right', 'right', 'right']);
    expect(screen.getByTestId('results-not-saved')).toBeTruthy();
    expect(screen.getByTestId('results-score')).toHaveTextContent('5,000');
  });
});
