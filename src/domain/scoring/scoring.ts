export const MIN_CORRECT_POINTS = 500;
export const MAX_POINTS = 1000;

/**
 * Speed-based score for one answer:
 *   points = round(500 + 500 * remainingTime / totalTime)
 *
 * Incorrect answers, timeouts and answers at or after the deadline earn 0.
 * Inputs are clamped so clock jitter can never exceed the 1000-point cap.
 */
export function calculatePoints(
  isCorrect: boolean,
  elapsedMs: number,
  timeLimitMs: number,
): number {
  if (!isCorrect || timeLimitMs <= 0 || !Number.isFinite(elapsedMs)) {
    return 0;
  }
  const elapsed = Math.max(0, elapsedMs);
  if (elapsed >= timeLimitMs) {
    return 0;
  }
  const remaining = timeLimitMs - elapsed;
  const points = Math.round(MIN_CORRECT_POINTS + (MIN_CORRECT_POINTS * remaining) / timeLimitMs);
  return Math.min(MAX_POINTS, points);
}

export function accuracyPercent(correct: number, total: number): number {
  if (total <= 0) {
    return 0;
  }
  return Math.round((correct / total) * 100);
}
