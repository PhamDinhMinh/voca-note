/**
 * Recovery codes are 16 Crockford base32 characters, shown as
 * XXXX-XXXX-XXXX-XXXX. Normalisation mirrors private.normalize_recovery_code
 * in supabase/migrations: separators and spaces are ignored, case does not
 * matter, and the easily confused O, I and L are read as 0, 1 and 1.
 */
export const RECOVERY_CODE_LENGTH = 16;

const VALID = /^[0-9A-HJKMNP-TV-Z]{16}$/;

export function normalizeRecoveryCode(input: string): string {
  return input
    .replace(/[^0-9A-Za-z]/g, '')
    .toUpperCase()
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
}

/** True when `input` could be a recovery code (the server decides if it is one). */
export function isWellFormedRecoveryCode(input: string): boolean {
  return VALID.test(normalizeRecoveryCode(input));
}

/** Groups a code in fours for display: ABCD-EFGH-JKMN-PQRS. */
export function formatRecoveryCode(input: string): string {
  const code = normalizeRecoveryCode(input);
  return code.match(/.{1,4}/g)?.join('-') ?? '';
}
