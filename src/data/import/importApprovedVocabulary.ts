import type { SqlDatabase } from '../database/types';
import type { VocabularyRepository } from '../repositories/VocabularyRepository';
import type {
  NewMeaningsInput,
  PartOfSpeech,
  Vocabulary,
} from '../../domain/vocabulary/types';
import {
  cleanMeaning,
  normalizeMeaning,
  normalizeWord,
} from '../../domain/vocabulary/validation';
import { APPROVED_TOEIC_2026_11_01 } from './approvedToeic20261101';
import {
  NEAR_DUPLICATES_2026_11_04,
  WORD_LIST_2026_11_04,
  WORD_LIST_2026_11_04_CLASSIFIED,
} from './wordList20261104';
import {
  NEAR_DUPLICATES_2026_12_07,
  WORD_LIST_2026_12_07,
} from './wordList20261207';

/** Recorded in `imports` once the list has been applied; it never runs again. */
export const TOEIC_2026_11_01_IMPORT_ID = 'toeic_2026_11_01';

/**
 * The first, unclassified version of the 2026-11-04 list. It only ever ran on
 * installs of that day; newer installs record it as superseded.
 */
export const WORD_LIST_2026_11_04_IMPORT_ID = 'word_list_2026_11_04';

/** The classified version of the 2026-11-04 list (56 entries). */
export const WORD_LIST_2026_11_04_CLASSIFIED_IMPORT_ID =
  'word_list_2026_11_04_classified';

/** The TOEIC word list of 2026-12-07 (155 words, classified). */
export const WORD_LIST_2026_12_07_IMPORT_ID = 'word_list_2026_12_07';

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

/** Runs `apply` unless the import `id` is recorded, then records it. */
async function runOnce<T>(
  db: SqlDatabase,
  id: string,
  apply: () => Promise<T>,
  now: () => Date,
): Promise<T | null> {
  const done = await db.execute('SELECT 1 FROM imports WHERE id = ?', [id]);
  if (done.rows.length) {
    return null;
  }
  const report = await apply();
  await db.execute(
    'INSERT OR IGNORE INTO imports (id, completed_at, report) VALUES (?, ?, ?)',
    [id, now().toISOString(), JSON.stringify(report)],
  );
  return report;
}

/**
 * Runs the approved TOEIC import once per install. Safe to call on every
 * launch: after it completes, words the user edits or deletes stay that way.
 */
export function runApprovedVocabularyImport(
  db: SqlDatabase,
  repository: VocabularyRepository,
  now: () => Date = () => new Date(),
): Promise<ImportReport | null> {
  return runOnce(
    db,
    TOEIC_2026_11_01_IMPORT_ID,
    () => importApprovedRows(repository, APPROVED_TOEIC_2026_11_01),
    now,
  );
}

export type ClassifiedRow = readonly [
  id: number,
  word: string,
  meanings: ReadonlyArray<
    readonly [partOfSpeech: PartOfSpeech, meaning: string]
  >,
];

/** A meaning of a listed word: "<list position>.<meaning number>", e.g. "4.2". */
export type MeaningKey = string;

export interface ClassifiedReport {
  /** Meanings saved as new entries. */
  added: MeaningKey[];
  /**
   * Entries the unclassified version of this list saved, given their word
   * class and approved meaning in place (same id, so sync updates them).
   */
  updated: MeaningKey[];
  /**
   * Left out: the word already has this meaning (same_meaning), has each
   * part of it in a meaning with the same or no word class (covered), or it
   * only rewords a saved meaning (near_duplicate). Saved entries stay as
   * they are.
   */
  skipped: Array<{
    key: MeaningKey;
    reason: 'same_meaning' | 'covered' | 'near_duplicate';
  }>;
}

/** The senses of a meaning, compared as meanings are ("a; b" → a, b). */
function meaningParts(meaning: string): string[] {
  return normalizeMeaning(meaning)
    .split(/\s*[;,]\s*/)
    .filter(Boolean);
}

function skipReason(
  meaning: string,
  partOfSpeech: PartOfSpeech,
  saved: ReadonlyArray<Pick<Vocabulary, 'meaning' | 'partOfSpeech'>>,
): 'same_meaning' | 'covered' | null {
  const usable = saved.filter(
    s => s.partOfSpeech === null || s.partOfSpeech === partOfSpeech,
  );
  const key = normalizeMeaning(meaning);
  if (usable.some(s => normalizeMeaning(s.meaning) === key)) {
    return 'same_meaning';
  }
  const savedParts = new Set(usable.flatMap(s => meaningParts(s.meaning)));
  return meaningParts(meaning).every(p => savedParts.has(p)) ? 'covered' : null;
}

export interface FirstVersion {
  /** The unclassified list, to recognise the entries it saved. */
  rows: readonly NewWordRow[];
  /** When it completed; null if it never ran here. */
  completedAt: string | null;
}

export type NewWordRow = readonly [id: number, word: string, meaning: string];

/** How long the first version's saving may have taken before it was recorded. */
const FIRST_VERSION_WINDOW_MS = 10 * 60_000;

/**
 * Applies the classified list. An entry the unclassified first version saved
 * and nobody has touched since takes the word's first approved meaning in
 * place; every other approved meaning is added unless the word already has
 * it. Nothing else saved is changed, merged or removed.
 */
export async function applyClassifiedList(
  repository: VocabularyRepository,
  rows: readonly ClassifiedRow[],
  first: FirstVersion,
  nearDuplicates: ReadonlyArray<readonly [word: string, meaning: string]> = [],
): Promise<ClassifiedReport> {
  const report: ClassifiedReport = { added: [], updated: [], skipped: [] };
  const firstMeaning = new Map(
    first.rows.map(([, word, meaning]) => [normalizeWord(word), meaning]),
  );
  const firstAt = first.completedAt ? Date.parse(first.completedAt) : null;
  const isFirstVersionEntry = (s: Vocabulary) =>
    firstAt !== null &&
    s.partOfSpeech === null &&
    s.verificationStatus === 'unverified' &&
    s.createdAt === s.updatedAt &&
    s.meaning === firstMeaning.get(s.normalizedWord) &&
    Date.parse(s.createdAt) <= firstAt &&
    firstAt - Date.parse(s.createdAt) < FIRST_VERSION_WINDOW_MS;
  const nearDuplicate = new Set(
    nearDuplicates.map(
      ([w, m]) => `${normalizeWord(w)}|${normalizeMeaning(m)}`,
    ),
  );

  const groups: Array<{ input: NewMeaningsInput; keys: MeaningKey[] }> = [];
  for (const [id, word, meanings] of rows) {
    const senses = await repository.findSenses(word);
    const own = senses.find(isFirstVersionEntry);
    // Meanings to compare with: saved ones, then each approved one kept.
    const saved: Array<Pick<Vocabulary, 'meaning' | 'partOfSpeech'>> =
      senses.filter(s => s !== own);
    const savedBefore = saved.length > 0;
    const pending = meanings.map(([partOfSpeech, meaning], i) => ({
      key: `${id}.${i + 1}`,
      partOfSpeech,
      meaning,
    }));
    const queued: typeof pending = [];
    let ownUsed = !own;
    for (const m of pending) {
      const reason = skipReason(m.meaning, m.partOfSpeech, saved);
      if (reason) {
        report.skipped.push({ key: m.key, reason });
        continue;
      }
      if (
        savedBefore &&
        nearDuplicate.has(
          `${normalizeWord(word)}|${normalizeMeaning(m.meaning)}`,
        )
      ) {
        report.skipped.push({ key: m.key, reason: 'near_duplicate' });
        continue;
      }
      if (!ownUsed && own) {
        ownUsed = true;
        const updated = await repository.update(own.id, {
          meaning: m.meaning,
          partOfSpeech: m.partOfSpeech,
        });
        saved.push(updated);
        report.updated.push(m.key);
        continue;
      }
      queued.push(m);
      saved.push(m);
    }
    if (queued.length) {
      groups.push({
        keys: queued.map(m => m.key),
        input: {
          word,
          meanings: queued.map(m => ({
            meaning: m.meaning,
            partOfSpeech: m.partOfSpeech,
            verificationStatus: 'unverified' as const,
          })),
        },
      });
    }
  }

  for (let i = 0; i < groups.length; i += BATCH_SIZE) {
    const batch = groups.slice(i, i + BATCH_SIZE);
    // Anything saved since the checks above is left alone (exact) or fails
    // the batch, which rolls back and is retried on the next launch.
    const result = await repository.addEntries(
      batch.map(g => g.input),
      { skipExisting: true },
    );
    const skippedKeys = new Set(
      result.skipped.map(s => `${s.group}:${s.index}`),
    );
    batch.forEach((g, group) =>
      g.keys.forEach((key, index) =>
        skippedKeys.has(`${group}:${index}`)
          ? report.skipped.push({ key, reason: 'same_meaning' })
          : report.added.push(key),
      ),
    );
  }
  return report;
}

async function completedAt(
  db: SqlDatabase,
  id: string,
): Promise<string | null> {
  const { rows } = await db.execute(
    'SELECT completed_at, report FROM imports WHERE id = ?',
    [id],
  );
  if (!rows.length || String(rows[0].report).includes('"superseded_by"')) {
    return null;
  }
  return String(rows[0].completed_at);
}

/** Runs the classified 2026-11-04 list once per install. */
export async function runClassifiedWordListImport(
  db: SqlDatabase,
  repository: VocabularyRepository,
  now: () => Date = () => new Date(),
): Promise<ClassifiedReport | null> {
  const first: FirstVersion = {
    rows: WORD_LIST_2026_11_04,
    completedAt: await completedAt(db, WORD_LIST_2026_11_04_IMPORT_ID),
  };
  return runOnce(
    db,
    WORD_LIST_2026_11_04_CLASSIFIED_IMPORT_ID,
    () =>
      applyClassifiedList(
        repository,
        WORD_LIST_2026_11_04_CLASSIFIED,
        first,
        NEAR_DUPLICATES_2026_11_04,
      ),
    now,
  );
}

/** Runs the 2026-12-07 TOEIC list once per install. */
export function runWordList20261207Import(
  db: SqlDatabase,
  repository: VocabularyRepository,
  now: () => Date = () => new Date(),
): Promise<ClassifiedReport | null> {
  return runOnce(
    db,
    WORD_LIST_2026_12_07_IMPORT_ID,
    () =>
      applyClassifiedList(
        repository,
        WORD_LIST_2026_12_07,
        // No unclassified first version of this list was ever saved.
        { rows: [], completedAt: null },
        NEAR_DUPLICATES_2026_12_07,
      ),
    now,
  );
}

/**
 * Every bundled list, oldest first, so a fresh install sees the same library
 * the lists were checked against. Each list is recorded on its own: a failed
 * list is retried on the next launch without running the others again.
 */
export async function runPendingImports(
  db: SqlDatabase,
  repository: VocabularyRepository,
  now: () => Date = () => new Date(),
): Promise<void> {
  await runApprovedVocabularyImport(db, repository, now);
  // Installs that never ran the unclassified version go straight to the
  // classified one.
  await db.execute(
    'INSERT OR IGNORE INTO imports (id, completed_at, report) VALUES (?, ?, ?)',
    [
      WORD_LIST_2026_11_04_IMPORT_ID,
      now().toISOString(),
      JSON.stringify({
        superseded_by: WORD_LIST_2026_11_04_CLASSIFIED_IMPORT_ID,
      }),
    ],
  );
  await runClassifiedWordListImport(db, repository, now);
  await runWordList20261207Import(db, repository, now);
}
