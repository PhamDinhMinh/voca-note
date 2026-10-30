import {
  formatRecoveryCode,
  isWellFormedRecoveryCode,
  normalizeRecoveryCode,
} from '../../src/domain/backup/recoveryCode';

describe('recovery codes', () => {
  it('ignores separators and case, and reads O, I and L as digits', () => {
    expect(normalizeRecoveryCode(' abcd-efgh jkmn_pqrs ')).toBe('ABCDEFGHJKMNPQRS');
    expect(normalizeRecoveryCode('o1l-I')).toBe('0111');
  });

  it('accepts exactly 16 Crockford base32 characters', () => {
    expect(isWellFormedRecoveryCode('7K3M-QX9T-2B8R-VN4D')).toBe(true);
    expect(isWellFormedRecoveryCode('7k3mqx9t2b8rvn4d')).toBe(true);
    expect(isWellFormedRecoveryCode('7K3M-QX9T-2B8R-VN4')).toBe(false);
    expect(isWellFormedRecoveryCode('7K3M-QX9T-2B8R-VN4DD')).toBe(false);
    expect(isWellFormedRecoveryCode('UUUU-QX9T-2B8R-VN4D')).toBe(false);
    expect(isWellFormedRecoveryCode('')).toBe(false);
  });

  it('formats in groups of four', () => {
    expect(formatRecoveryCode('7k3mqx9t2b8rvn4d')).toBe('7K3M-QX9T-2B8R-VN4D');
  });
});
