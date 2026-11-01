import type { SqlDatabase } from '../database/types';
import type { VocabularyRepository } from '../repositories/VocabularyRepository';
import type {
  NewMeaningsInput,
  PartOfSpeech,
} from '../../domain/vocabulary/types';
import {
  cleanMeaning,
  normalizeMeaning,
  normalizeWord,
} from '../../domain/vocabulary/validation';
import { APPROVED_TOEIC_2026_11_01 } from './approvedToeic20261101';

/** Recorded in `imports` once the list has been applied; it never runs again. */
export const TOEIC_2026_11_01_IMPORT_ID = 'toeic_2026_11_01';

/** Word groups saved per transaction. */
const BATCH_SIZE = 50;

export type ApprovedRow = readonly [
  id: number,
  word: string,
  meaning: string,
  category: string,
];

/**
 * Word class for a category of the approved list. "Cụm từ" is only a phrase
 * when it is one: single words filed under it (ceiling, driving) stay
 * unclassified rather than get a word class nobody approved.
 */
export function wordClassFor(
  word: string,
  category: string,
): PartOfSpeech | null {
  switch (category) {
    case 'Danh từ':
      return 'noun';
    case 'Động từ':
      return 'verb';
    case 'Tính từ':
      return 'adjective';
    case 'Trạng từ':
      return 'adverb';
    case 'Cụm từ':
      return /\s/.test(word.trim()) ? 'phrase' : null;
    default:
      return null;
  }
}

/** Meanings that differ only in how the senses are separated (", " or "; "). */
function sameApartFromSeparators(a: string, b: string): boolean {
  const key = (s: string) => normalizeMeaning(s).replace(/\s*[,;]\s*/g, ';');
  return key(a) === key(b);
}

export interface ImportReport {
  /** CSV ids of new entries. */
  added: number[];
  /** Already saved with the same meaning and word class. */
  skipped: number[];
  /**
   * Left for the user: the saved entry has the same meaning but no word class
   * (or differs only in separators), so saving would be a near-duplicate and
   * classifying the old entry needs their say.
   */
  held: Array<{
    id: number;
    reason: 'unclassified_existing' | 'classified_existing' | 'separators';
  }>;
}

/**
 * Applies an approved list through the repository's own validation and
 * duplicate rules. Existing entries are never changed, merged or removed.
 */
export async function importApprovedRows(
  repository: VocabularyRepository,
  rows: readonly ApprovedRow[],
): Promise<ImportReport> {
  const report: ImportReport = { added: [], skipped: [], held: [] };

  // One group per word, so meanings of the same word are checked together.
  const byWord = new Map<string, ApprovedRow[]>();
  for (const row of rows) {
    const key = normalizeWord(row[1]);
    byWord.set(key, [...(byWord.get(key) ?? []), row]);
  }

  const groups: Array<{ input: NewMeaningsInput; ids: number[] }> = [];
  for (const wordRows of byWord.values()) {
    const meanings = wordRows.map(([, word, meaning, category]) => ({
      meaning,
      partOfSpeech: wordClassFor(word, category),
    }));
    const checks = await repository.checkMeanings(wordRows[0][1], meanings);
    const senses = await repository.findSenses(wordRows[0][1]);
    const kept: ApprovedRow[] = [];
    wordRows.forEach((row, i) => {
      const check = checks[i];
      if (check?.kind === 'exact') {
        report.skipped.push(row[0]);
      } else if (check?.kind === 'unclassified') {
        report.held.push({ id: row[0], reason: 'unclassified_existing' });
      } else if (check?.kind === 'classified') {
        report.held.push({ id: row[0], reason: 'classified_existing' });
      } else if (check?.kind === 'repeated') {
        report.skipped.push(row[0]);
      } else if (
        senses.some(s =>
          sameApartFromSeparators(s.meaning, cleanMeaning(row[2])),
        )
      ) {
        report.held.push({ id: row[0], reason: 'separators' });
      } else {
        kept.push(row);
      }
    });
    if (kept.length) {
      groups.push({
        ids: kept.map(r => r[0]),
        input: {
          word: kept[0][1],
          meanings: kept.map(([, word, meaning, category]) => ({
            meaning,
            partOfSpeech: wordClassFor(word, category),
            verificationStatus: 'unverified' as const,
          })),
        },
      });
    }
  }

  for (let i = 0; i < groups.length; i += BATCH_SIZE) {
    const batch = groups.slice(i, i + BATCH_SIZE);
    // skipExisting: anything saved since the checks above is left alone; a
    // near-duplicate that appeared meanwhile fails the batch, which rolls back.
    const saved = await repository.addEntries(
      batch.map(g => g.input),
      { skipExisting: true },
    );
    const skippedKeys = new Set(
      saved.skipped.map(s => `${s.group}:${s.index}`),
    );
    batch.forEach((g, group) =>
      g.ids.forEach((id, index) =>
        (skippedKeys.has(`${group}:${index}`)
          ? report.skipped
          : report.added
        ).push(id),
      ),
    );
  }
  return report;
}

/**
 * Runs the approved TOEIC import once per install. Safe to call on every
 * launch: after it completes, words the user edits or deletes stay that way.
 */
export async function runApprovedVocabularyImport(
  db: SqlDatabase,
  repository: VocabularyRepository,
  now: () => Date = () => new Date(),
): Promise<ImportReport | null> {
  const done = await db.execute('SELECT 1 FROM imports WHERE id = ?', [
    TOEIC_2026_11_01_IMPORT_ID,
  ]);
  if (done.rows.length) {
    return null;
  }
  const report = await importApprovedRows(
    repository,
    APPROVED_TOEIC_2026_11_01,
  );
  await db.execute(
    'INSERT OR IGNORE INTO imports (id, completed_at, report) VALUES (?, ?, ?)',
    [TOEIC_2026_11_01_IMPORT_ID, now().toISOString(), JSON.stringify(report)],
  );
  return report;
}
