import type { QuizAnswer, QuizMode, QuizResult } from '../../domain/quiz/types';
import { accuracyPercent } from '../../domain/scoring/scoring';

export const MODE_LABELS: Record<QuizMode, string> = {
  en_to_vi: 'English → Vietnamese',
  vi_to_en: 'Vietnamese → English',
  mixed: 'Mixed',
};

export interface ResultSummary {
  correct: number;
  incorrect: number;
  accuracy: number;
  missed: QuizAnswer[];
  headline: string;
}

export function summarize(result: QuizResult): ResultSummary {
  const total = result.answers.length;
  const missed = result.answers.filter(a => a.outcome !== 'correct');
  const correct = total - missed.length;
  const accuracy = accuracyPercent(correct, total);
  const headline =
    accuracy === 100
      ? 'Perfect round!'
      : accuracy >= 80
        ? 'Brilliant work!'
        : accuracy >= 50
          ? 'Nice progress!'
          : 'Keep practising!';
  return { correct, incorrect: missed.length, accuracy, missed, headline };
}

/** The English word and Vietnamese meaning behind an answered question. */
export function wordPair(answer: QuizAnswer): { word: string; meaning: string } {
  return answer.questionType === 'en_to_vi'
    ? { word: answer.prompt, meaning: answer.correctAnswer }
    : { word: answer.correctAnswer, meaning: answer.prompt };
}

const pad = (n: number) => String(n).padStart(2, '0');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "29 Oct, 09:41" in local time; avoids Intl differences between engines. */
export function formatSessionDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return `${date.getDate()} ${MONTHS[date.getMonth()]}, ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
