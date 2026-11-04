import { SqliteVocabularyRepository } from '../../src/data/repositories/VocabularyRepository';
import { MIGRATIONS, runMigrations } from '../../src/data/database/migrations';
import type { SqlDatabase } from '../../src/data/database/types';
import {
  ApprovedRow,
  importApprovedRows,
  applyClassifiedList,
  runApprovedVocabularyImport,
  runClassifiedWordListImport,
  runPendingImports,
  wordClassFor,
} from '../../src/data/import/importApprovedVocabulary';
import { APPROVED_TOEIC_2026_11_01 } from '../../src/data/import/approvedToeic20261101';
import {
  NEAR_DUPLICATES_2026_11_04,
  WORD_LIST_2026_11_04,
  WORD_LIST_2026_11_04_CLASSIFIED,
} from '../../src/data/import/wordList20261104';
import { isPartOfSpeech } from '../../src/domain/vocabulary/partOfSpeech';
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

describe('classified word list of 2026-11-04', () => {
  const L = WORD_LIST_2026_11_04_CLASSIFIED;
  const label = (key: string) => {
    const [id, i] = key.split('.').map(Number);
    const row = L.find(r => r[0] === id)!;
    return `${row[1]} ${row[2][i - 1][0]}`;
  };
  const reportOf = async (db: SqlDatabase) =>
    JSON.parse(
      String(
        (
          await db.execute('SELECT report FROM imports WHERE id = ?', [
            'word_list_2026_11_04_classified',
          ])
        ).rows[0].report,
      ),
    );
  const T0 = new Date('2026-11-03T18:07:39.300Z');
  const T1 = new Date('2026-11-03T18:07:39.373Z');

  /** The iPhone of 2026-11-04: TOEIC list, then the unclassified first version. */
  async function installWithFirstVersion() {
    const db = await createMigratedTestDatabase();
    await runApprovedVocabularyImport(db, new SqliteVocabularyRepository(db));
    const repo = new SqliteVocabularyRepository(db, () => T0);
    const existing = new Set((await repo.list()).map(w => w.normalizedWord));
    await repo.addEntries(
      WORD_LIST_2026_11_04.filter(([, w]) => !existing.has(w)).map(
        ([, word, meaning]) => ({
          word,
          meanings: [{ meaning, verificationStatus: 'unverified' as const }],
        }),
      ),
    );
    await db.execute(
      'INSERT INTO imports (id, completed_at, report) VALUES (?, ?, ?)',
      ['word_list_2026_11_04', T1.toISOString(), '{"added":[]}'],
    );
    await db.execute('UPDATE words SET synced = 1');
    return { db, repo: new SqliteVocabularyRepository(db) };
  }

  const EXPECTED_SKIPS = {
    'merchandise noun': 'same_meaning',
    'confident adjective': 'same_meaning',
    'patient noun': 'covered',
    'folded adjective': 'near_duplicate',
    'chained to phrase': 'near_duplicate',
    'covered with phrase': 'same_meaning',
    'produce verb': 'covered',
    'produce noun': 'covered',
    'railing noun': 'same_meaning',
    'ceiling noun': 'same_meaning',
    'fence noun': 'same_meaning',
  };

  it('has 56 words, each once, with known word classes and valid meanings', () => {
    expect(L).toHaveLength(56);
    expect(L.map(r => r[0])).toEqual(
      Array.from({ length: 56 }, (_, i) => i + 1),
    );
    expect(new Set(L.map(r => r[1].toLowerCase())).size).toBe(56);
    // The first 46 are the words of the first version, in its order.
    expect(L.slice(0, 46).map(r => r[1])).toEqual(
      WORD_LIST_2026_11_04.map(r => r[1]),
    );
    for (const [, word, meanings] of L) {
      expect(validateWord(word)).toEqual({ ok: true, value: word });
      expect(meanings.length).toBeGreaterThan(0);
      for (const [pos, meaning] of meanings) {
        expect(isPartOfSpeech(pos)).toBe(true);
        expect(validateMeaning(meaning)).toEqual({ ok: true, value: meaning });
      }
    }
    // 9 words have two word classes.
    expect(L.flatMap(r => r[2])).toHaveLength(56 + 9);
    for (const [word, meaning] of NEAR_DUPLICATES_2026_11_04) {
      expect(L.find(r => r[1] === word)![2].map(m => m[1])).toContain(meaning);
    }
  });

  it('classifies the first version in place and adds only new meanings', async () => {
    const { db, repo } = await installWithFirstVersion();
    const before = (await db.execute('SELECT * FROM words ORDER BY id')).rows;
    const firstIds = new Set(
      before
        .filter(r => r.created_at === T0.toISOString())
        .map(r => String(r.id)),
    );
    expect(firstIds.size).toBe(39);

    await runPendingImports(db, repo);
    const report = await reportOf(db);

    expect(report.updated).toHaveLength(39);
    expect(report.added.map(label)).toEqual([
      'smell verb',
      'taste verb',
      'variable noun',
      'musical noun',
      'patient adjective',
      'empty verb',
      'urgent adjective',
      'cut down on phrase',
      'go over phrase',
      'malfunction noun',
      'malfunction verb',
      'conference noun',
      'decline verb',
      'decline noun',
      'rack noun',
    ]);
    expect(
      Object.fromEntries(
        report.skipped.map((s: { key: string; reason: string }) => [
          label(s.key),
          s.reason,
        ]),
      ),
    ).toEqual(EXPECTED_SKIPS);
    expect(await count(db)).toBe(before.length + 15);

    // Only the first version's entries changed; same ids, nothing removed.
    const after = new Map(
      (await db.execute('SELECT * FROM words')).rows.map(r => [
        String(r.id),
        r,
      ]),
    );
    for (const row of before) {
      const now = after.get(String(row.id));
      expect(now).toBeDefined();
      if (!firstIds.has(String(row.id))) {
        expect(now).toEqual(row);
      }
    }
    expect(await count(db, 'SELECT COUNT(*) AS n FROM deleted_words')).toBe(0);
    expect(
      await count(db, 'SELECT COUNT(*) AS n FROM words WHERE synced = 0'),
    ).toBe(39 + 15);

    expect(
      (await repo.findSenses('smell')).map(s => [s.partOfSpeech, s.meaning]),
    ).toEqual([
      ['noun', 'mùi'],
      ['verb', 'ngửi'],
    ]);
    expect((await repo.findSenses('planted'))[0]).toMatchObject({
      partOfSpeech: 'adjective',
      meaning: 'được trồng (dạng V3)',
    });
    expect((await repo.findSenses('pick up'))[0].partOfSpeech).toBe('phrase');
    expect((await repo.findSenses('patient')).map(s => s.meaning)).toEqual([
      'bệnh nhân; người bệnh',
      'kiên nhẫn',
    ]);
    expect((await repo.findSenses('folded')).map(s => s.meaning)).toEqual([
      'được gấp',
    ]);
    db.close();
  });

  it('gives a fresh install the same library without the unclassified step', async () => {
    const db = await createMigratedTestDatabase();
    const repo = new SqliteVocabularyRepository(db);
    await runPendingImports(db, repo);
    const report = await reportOf(db);
    expect(report.updated).toEqual([]);
    expect(report.added).toHaveLength(39 + 15);
    expect(
      Object.fromEntries(
        report.skipped.map((s: { key: string; reason: string }) => [
          label(s.key),
          s.reason,
        ]),
      ),
    ).toEqual(EXPECTED_SKIPS);
    expect(await count(db)).toBe(235 + 39 + 15);
    expect(
      String(
        (
          await db.execute(
            "SELECT report FROM imports WHERE id = 'word_list_2026_11_04'",
          )
        ).rows[0].report,
      ),
    ).toContain('superseded_by');
    db.close();
  });

  it('ends with the same entries either way', async () => {
    const snapshot = async (db: SqlDatabase) =>
      (
        await db.execute(
          'SELECT normalized_word, part_of_speech, meaning FROM words ORDER BY 1, 2, 3',
        )
      ).rows;
    const phone = await installWithFirstVersion();
    await runPendingImports(phone.db, phone.repo);
    const fresh = await createMigratedTestDatabase();
    await runPendingImports(fresh, new SqliteVocabularyRepository(fresh));
    expect(await snapshot(phone.db)).toEqual(await snapshot(fresh));
    phone.db.close();
    fresh.close();
  });

  it('runs once: later launches change nothing, deleted words stay deleted', async () => {
    const { db, repo } = await installWithFirstVersion();
    await runPendingImports(db, repo);
    const [fork] = await repo.findSenses('fork');
    await repo.remove(fork.id);
    const before = (await db.execute('SELECT * FROM words ORDER BY id')).rows;
    expect(await runClassifiedWordListImport(db, repo)).toBeNull();
    await runPendingImports(db, repo);
    expect((await db.execute('SELECT * FROM words ORDER BY id')).rows).toEqual(
      before,
    );
    db.close();
  });

  it('leaves entries the user edited after the first version alone', async () => {
    const { db, repo } = await installWithFirstVersion();
    const [empty] = await repo.findSenses('empty');
    const edited = await repo.update(empty.id, { meaning: 'trống rỗng' });
    await runPendingImports(db, repo);
    const senses = await repo.findSenses('empty');
    expect(senses[0]).toEqual(edited);
    expect(senses.slice(1).map(s => [s.partOfSpeech, s.meaning])).toEqual([
      ['adjective', 'trống'],
      ['verb', 'làm trống'],
    ]);
    db.close();
  });

  it('converges when rerun after a failure part-way through', async () => {
    const { db, repo } = await installWithFirstVersion();
    const failing = Object.create(repo) as SqliteVocabularyRepository;
    failing.addEntries = async () => {
      throw new Error('disk full');
    };
    await expect(runClassifiedWordListImport(db, failing)).rejects.toThrow(
      'disk full',
    );
    expect(
      await count(
        db,
        "SELECT COUNT(*) AS n FROM imports WHERE id = 'word_list_2026_11_04_classified'",
      ),
    ).toBe(0);
    await runClassifiedWordListImport(db, repo);

    const reference = await installWithFirstVersion();
    await runClassifiedWordListImport(reference.db, reference.repo);
    const snapshot = async (d: SqlDatabase) =>
      (
        await d.execute(
          'SELECT id, part_of_speech, meaning FROM words ORDER BY 1',
        )
      ).rows.length;
    expect(await snapshot(db)).toBe(await snapshot(reference.db));
    expect(await count(db)).toBe(235 + 39 + 15);
    db.close();
    reference.db.close();
  });

  it('adds nothing twice when the list repeats a saved meaning', async () => {
    const db = await createMigratedTestDatabase();
    const repo = new SqliteVocabularyRepository(db);
    const rows = [
      [1, 'fork', [['noun', 'cái nĩa']]],
      [2, 'Fork', [['noun', 'Cái nĩa']]],
    ] as const;
    const first = await applyClassifiedList(repo, rows, {
      rows: [],
      completedAt: null,
    });
    expect(first.added).toEqual(['1.1']);
    expect(first.skipped).toEqual([{ key: '2.1', reason: 'same_meaning' }]);
    const again = await applyClassifiedList(repo, rows, {
      rows: [],
      completedAt: null,
    });
    expect(again.added).toEqual([]);
    expect(await count(db)).toBe(1);
    db.close();
  });
});
