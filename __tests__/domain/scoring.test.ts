import { accuracyPercent, calculatePoints } from '../../src/domain/scoring/scoring';

const LIMIT = 15_000;

describe('calculatePoints', () => {
  it('awards 1000 for an instant correct answer', () => {
    expect(calculatePoints(true, 0, LIMIT)).toBe(1000);
  });

  it('follows round(500 + 500 * remaining / total)', () => {
    expect(calculatePoints(true, 7_500, LIMIT)).toBe(750);
    expect(calculatePoints(true, 3_000, LIMIT)).toBe(Math.round(500 + (500 * 12_000) / LIMIT));
    expect(calculatePoints(true, 14_999, LIMIT)).toBe(500);
  });

  it('gives 0 for incorrect answers', () => {
    expect(calculatePoints(false, 1_000, LIMIT)).toBe(0);
  });

  it('gives 0 at or after the deadline', () => {
    expect(calculatePoints(true, LIMIT, LIMIT)).toBe(0);
    expect(calculatePoints(true, LIMIT + 2_000, LIMIT)).toBe(0);
  });

  it('never exceeds the maximum when the clock reads negative elapsed time', () => {
    expect(calculatePoints(true, -500, LIMIT)).toBe(1000);
  });

  it('is deterministic', () => {
    expect(calculatePoints(true, 4_321, LIMIT)).toBe(calculatePoints(true, 4_321, LIMIT));
  });
});

describe('accuracyPercent', () => {
  it('rounds to a whole percentage', () => {
    expect(accuracyPercent(7, 10)).toBe(70);
    expect(accuracyPercent(2, 3)).toBe(67);
    expect(accuracyPercent(0, 0)).toBe(0);
  });
});
