import { SqliteVocabularyRepository } from '../../src/data/repositories/VocabularyRepository';
import { MIGRATIONS, runMigrations } from '../../src/data/database/migrations';
import type { SqlDatabase } from '../../src/data/database/types';
import {
  ApprovedRow,
  importApprovedRows,
  runApprovedVocabularyImport,
  wordClassFor,
} from '../../src/data/import/importApprovedVocabulary';
import { APPROVED_TOEIC_2026_11_01 } from '../../src/data/import/approvedToeic20261101';
import {
  validateMeaning,
  validateWord,
} from '../../src/domain/vocabulary/validation';
import {
  createBetterSqliteDatabase,
  createMigratedTestDatabase,
} from '../../src/test-utils/sqliteTestDatabase';

const count = async (
  db: SqlDatabase,
  sql = 'SELECT COUNT(*) AS n FROM words',
) => Number((await db.execute(sql)).rows[0].n);

describe('approved TOEIC list', () => {
  it('has 235 valid entries, none an exact repeat of another', () => {
    expect(APPROVED_TOEIC_2026_11_01).toHaveLength(235);
    const keys = new Set<string>();
    for (const [, word, meaning, category] of APPROVED_TOEIC_2026_11_01) {
      expect(validateWord(word)).toEqual({ ok: true, value: word });
      expect(validateMeaning(meaning)).toEqual({ ok: true, value: meaning });
      keys.add(
        `${word.toLowerCase()}|${meaning}|${wordClassFor(word, category)}`,
      );
    }
    expect(keys.size).toBe(235);
  });

  it('maps categories to word classes, leaving single words under "Cụm từ" unclassified', () => {
    expect(wordClassFor('action', 'Danh từ')).toBe('noun');
    expect(wordClassFor('achieve', 'Động từ')).toBe('verb');
    expect(wordClassFor('careful', 'Tính từ')).toBe('adjective');
    expect(wordClassFor('neatly', 'Trạng từ')).toBe('adverb');
    expect(wordClassFor('shake hands', 'Cụm từ')).toBe('phrase');
    expect(wordClassFor('ceiling', 'Cụm từ')).toBeNull();
    expect(wordClassFor('driving', 'Cụm từ')).toBeNull();
    expect(wordClassFor('x', 'Khác')).toBeNull();
  });
});

describe('importApprovedRows', () => {
  let db: SqlDatabase;
  let repo: SqliteVocabularyRepository;

  beforeEach(async () => {
    db = await createMigratedTestDatabase();
    repo = new SqliteVocabularyRepository(db);
  });

  afterEach(() => db.close());

  it('adds every meaning of the same word as its own entry', async () => {
    const rows: ApprovedRow[] = [
      [1, 'effect', 'tác động', 'Danh từ'],
      [2, 'effect', 'tạo ra', 'Động từ'],
      [3, 'review', 'sự xem xét', 'Danh từ'],
      [4, 'review', 'sự xem xét', 'Động từ'],
    ];
    const report = await importApprovedRows(repo, rows);
    expect(report).toEqual({ added: [1, 2, 3, 4], skipped: [], held: [] });
    expect(await count(db)).toBe(4);
  });

  it('skips exact duplicates and is idempotent', async () => {
    await repo.add({
      word: 'Doctor',
      meaning: 'bác sĩ',
      partOfSpeech: 'noun',
      verificationStatus: 'word_found',
    });
    const rows: ApprovedRow[] = [
      [1, 'doctor', 'Bác Sĩ', 'Danh từ'],
      [2, 'nurse', 'y tá', 'Danh từ'],
    ];
    expect(await importApprovedRows(repo, rows)).toEqual({
      added: [2],
      skipped: [1],
      held: [],
    });
    expect(await importApprovedRows(repo, rows)).toEqual({
      added: [],
      skipped: [1, 2],
      held: [],
    });
    expect(await count(db)).toBe(2);
  });

  it('holds back meanings an unclassified entry already has, without touching it', async () => {
    const old = await repo.add({
      word: 'baggage',
      meaning: 'hành lý',
      verificationStatus: 'unverified',
    });
    await repo.add({
      word: 'competition',
      meaning: 'cuộc thi, sự cạnh tranh',
      verificationStatus: 'unverified',
    });
    const rows: ApprovedRow[] = [
      [1, 'baggage', 'hành lý', 'Danh từ'],
      [2, 'competition', 'cuộc thi; sự cạnh tranh', 'Danh từ'],
      [3, 'baggage', 'túi hành lý', 'Danh từ'],
    ];
    expect(await importApprovedRows(repo, rows)).toEqual({
      added: [3],
      skipped: [],
      held: [
        { id: 1, reason: 'unclassified_existing' },
        { id: 2, reason: 'separators' },
      ],
    });
    expect(await repo.getById(old.id)).toEqual(old);
  });

  it('holds back an unclassified meaning a classified entry already has', async () => {
    await repo.add({
      word: 'ceiling',
      meaning: 'trần nhà',
      partOfSpeech: 'noun',
      verificationStatus: 'unverified',
    });
    expect(
      await importApprovedRows(repo, [[1, 'ceiling', 'trần nhà', 'Cụm từ']]),
    ).toEqual({
      added: [],
      skipped: [],
      held: [{ id: 1, reason: 'classified_existing' }],
    });
  });

  it('rolls the whole batch back when a near-duplicate appears after the checks', async () => {
    // The checks see an empty notebook; by the time it saves, "zebra" is there unclassified.
    const racing = Object.create(repo) as SqliteVocabularyRepository;
    racing.checkMeanings = async (_word, meanings) => meanings.map(() => null);
    racing.findSenses = async () => [];
    await repo.add({
      word: 'zebra',
      meaning: 'ngựa vằn',
      verificationStatus: 'unverified',
    });
    await expect(
      importApprovedRows(racing, [
        [1, 'nurse', 'y tá', 'Danh từ'],
        [2, 'zebra', 'ngựa vằn', 'Danh từ'],
      ]),
    ).rejects.toMatchObject({ name: 'MeaningBatchError' });
    expect(await repo.findSenses('nurse')).toEqual([]);
    expect(await count(db)).toBe(1);
  });
});

describe('runApprovedVocabularyImport', () => {
  it('upgrades a v3 notebook and imports once, keeping old words and quiz history', async () => {
    const db = createBetterSqliteDatabase();
    await runMigrations(db, MIGRATIONS.slice(0, 3));
    await db.execute(
      `INSERT INTO words (id, word, normalized_word, meaning, phonetic, verification_status, created_at, updated_at, synced)
       VALUES ('w1', 'doctor', 'doctor', 'bác sĩ', NULL, 'unverified', 'a', 'a', 1),
              ('w2', 'sitting', 'sitting', 'ngồi xuống', NULL, 'unverified', 'a', 'a', 1)`,
    );
    await db.execute(
      `INSERT INTO quiz_sessions (id, mode, question_count, correct_count, total_score, started_at, completed_at, synced)
       VALUES ('s1', 'mixed', 1, 1, 100, 'a', 'b', 1)`,
    );
    await db.execute(
      `INSERT INTO quiz_answers (id, session_id, word_id, question_index, question_type, prompt, selected_answer,
         correct_answer, is_correct, response_time_ms, points, answered_at)
       VALUES ('a1', 's1', 'w1', 0, 'en_to_vi', 'doctor', 'bác sĩ', 'bác sĩ', 1, 900, 100, 'b')`,
    );
    const before = (await db.execute('SELECT * FROM words ORDER BY id')).rows;

    await runMigrations(db);
    const repo = new SqliteVocabularyRepository(db);
    const report = await runApprovedVocabularyImport(
      db,
      repo,
      () => new Date('2026-11-02T00:00:00Z'),
    );

    // doctor/bác sĩ is held (old entry unclassified); sitting/đang ngồi is a new meaning.
    expect(report!.held).toEqual([{ id: 16, reason: 'unclassified_existing' }]);
    expect(report!.skipped).toEqual([]);
    expect(report!.added).toHaveLength(234);
    expect(await count(db)).toBe(2 + 234);
    expect(
      (
        await db.execute(
          "SELECT id, word, meaning, verification_status, created_at, updated_at, synced FROM words WHERE id IN ('w1','w2') ORDER BY id",
        )
      ).rows,
    ).toEqual(
      before.map(({ normalized_word: _n, phonetic: _p, ...rest }) => rest),
    );
    expect(
      await count(
        db,
        "SELECT COUNT(*) AS n FROM quiz_answers WHERE word_id = 'w1'",
      ),
    ).toBe(1);
    expect(
      await count(db, 'SELECT COUNT(*) AS n FROM words WHERE synced = 0'),
    ).toBe(234);

    // Later launches do nothing, even after the user deletes an imported word.
    const imported = (await repo.findSenses('action'))[0];
    await repo.remove(imported.id);
    expect(await runApprovedVocabularyImport(db, repo)).toBeNull();
    expect(await repo.findSenses('action')).toEqual([]);
    db.close();
  });
});
