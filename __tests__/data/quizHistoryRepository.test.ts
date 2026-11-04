import { SqliteQuizHistoryRepository } from '../../src/data/repositories/QuizHistoryRepository';
import { SqliteVocabularyRepository } from '../../src/data/repositories/VocabularyRepository';
import type { SqlDatabase } from '../../src/data/database/types';
import type { QuizAnswer, QuizResult } from '../../src/domain/quiz/types';
import { createMigratedTestDatabase } from '../../src/test-utils/sqliteTestDatabase';

function answer(wordId: string, overrides: Partial<QuizAnswer> = {}): QuizAnswer {
  return {
    questionId: `q-${wordId}`,
    wordId,
    questionType: 'en_to_vi',
    prompt: 'house',
    selectedIndex: 0,
    selectedAnswer: 'ngôi nhà',
    correctAnswer: 'ngôi nhà',
    outcome: 'correct',
    responseTimeMs: 2_000,
    points: 933,
    answeredAt: '2026-10-29T10:00:05.000Z',
    ...overrides,
  };
}

function result(id: string, completedAt: string, answers: QuizAnswer[]): QuizResult {
  return {
    sessionId: id,
    mode: 'mixed',
    questionCount: answers.length,
    correctCount: answers.filter(a => a.outcome === 'correct').length,
    totalScore: answers.reduce((sum, a) => sum + a.points, 0),
    startedAt: '2026-10-29T10:00:00.000Z',
    completedAt,
    answers,
  };
}

describe('SqliteQuizHistoryRepository', () => {
  let db: SqlDatabase;
  let history: SqliteQuizHistoryRepository;
  let words: SqliteVocabularyRepository;

  beforeEach(async () => {
    db = await createMigratedTestDatabase();
    history = new SqliteQuizHistoryRepository(db);
    words = new SqliteVocabularyRepository(db);
  });

  afterEach(() => db.close());

  it('saves a session with its answers and reads it back in order', async () => {
    const house = await words.add({ word: 'house', meaning: 'ngôi nhà', verificationStatus: 'unverified' });
    const run = await words.add({ word: 'run', meaning: 'chạy', verificationStatus: 'unverified' });
    const saved = result('s1', '2026-10-29T10:01:00.000Z', [
      answer(house.id),
      answer(run.id, {
        questionId: 'q2',
        questionType: 'vi_to_en',
        prompt: 'chạy',
        selectedIndex: 2,
        selectedAnswer: 'house',
        correctAnswer: 'run',
        outcome: 'incorrect',
        points: 0,
      }),
      answer(run.id, {
        questionId: 'q3',
        selectedIndex: null,
        selectedAnswer: null,
        outcome: 'timeout',
        points: 0,
        responseTimeMs: 15_000,
      }),
    ]);
    await history.saveResult(saved);

    const loaded = await history.getResult('s1');
    expect(loaded).toMatchObject({
      sessionId: 's1',
      mode: 'mixed',
      questionCount: 3,
      correctCount: 1,
      totalScore: 933,
    });
    expect(loaded?.answers.map(a => a.outcome)).toEqual(['correct', 'incorrect', 'timeout']);
    expect(loaded?.answers[1]).toMatchObject({
      wordId: run.id,
      prompt: 'chạy',
      selectedAnswer: 'house',
      correctAnswer: 'run',
      questionType: 'vi_to_en',
    });
  });

  it('lists the most recent sessions first, limited', async () => {
    for (let i = 1; i <= 6; i++) {
      await history.saveResult(result(`s${i}`, `2026-10-2${i}T10:00:00.000Z`, []));
    }
    const recent = await history.listRecent(5);
    expect(recent.map(s => s.id)).toEqual(['s6', 's5', 's4', 's3', 's2']);
  });

  it('keeps quiz history readable after a word is deleted', async () => {
    const house = await words.add({ word: 'house', meaning: 'ngôi nhà', verificationStatus: 'unverified' });
    await history.saveResult(result('s1', '2026-10-29T10:01:00.000Z', [answer(house.id)]));
    await words.remove(house.id);
    const loaded = await history.getResult('s1');
    expect(loaded?.answers[0]).toMatchObject({ wordId: '', prompt: 'house', correctAnswer: 'ngôi nhà' });
    expect(loaded?.totalScore).toBe(933);
  });

  it('saves a result even if a quizzed word was deleted mid-quiz', async () => {
    await history.saveResult(result('s1', '2026-10-29T10:01:00.000Z', [answer('deleted-word-id')]));
    expect((await history.getResult('s1'))?.answers).toHaveLength(1);
  });

  it('writes nothing when saving fails part-way', async () => {
    const broken = result('s1', '2026-10-29T10:01:00.000Z', [
      answer('a'),
      answer('b', { questionType: 'bogus' as QuizAnswer['questionType'] }),
    ]);
    await expect(history.saveResult(broken)).rejects.toThrow();
    expect(await history.listRecent()).toEqual([]);
  });

  it('returns null for an unknown session', async () => {
    expect(await history.getResult('missing')).toBeNull();
  });
});

describe('listMissedWordIds', () => {
  let db: SqlDatabase;
  let history: SqliteQuizHistoryRepository;
  let words: SqliteVocabularyRepository;

  beforeEach(async () => {
    db = await createMigratedTestDatabase();
    history = new SqliteQuizHistoryRepository(db);
    words = new SqliteVocabularyRepository(db);
  });

  afterEach(() => db.close());

  const add = (word: string, meaning: string) =>
    words.add({ word, meaning, verificationStatus: 'unverified' }).then(w => w.id);
  const wrong = (wordId: string, at: string, timeout = false) =>
    answer(wordId, {
      questionId: `q-${wordId}-${at}`,
      outcome: timeout ? 'timeout' : 'incorrect',
      selectedAnswer: timeout ? null : 'sai',
      points: 0,
      answeredAt: at,
    });
  const right = (wordId: string, at: string) =>
    answer(wordId, { questionId: `q-${wordId}-${at}`, answeredAt: at });

  it('is empty without history', async () => {
    expect(await history.listMissedWordIds()).toEqual([]);
  });

  it('lists words whose latest answer was wrong or timed out, once each', async () => {
    const house = await add('house', 'ngôi nhà');
    const run = await add('run', 'chạy');
    const kem = await add('ice cream', 'kem');
    const fixedLater = await add('river', 'dòng sông');
    await history.saveResult(
      result('s1', '2026-10-29T10:01:00.000Z', [
        wrong(house, '2026-10-29T10:00:01.000Z'),
        wrong(run, '2026-10-29T10:00:02.000Z', true),
        right(kem, '2026-10-29T10:00:03.000Z'),
        wrong(fixedLater, '2026-10-29T10:00:04.000Z'),
      ]),
    );
    await history.saveResult(
      result('s2', '2026-10-30T10:01:00.000Z', [
        wrong(house, '2026-10-30T10:00:01.000Z'),
        right(fixedLater, '2026-10-30T10:00:02.000Z'),
      ]),
    );
    expect((await history.listMissedWordIds()).sort()).toEqual([house, run].sort());
  });

  it('forgets deleted words', async () => {
    const house = await add('house', 'ngôi nhà');
    await history.saveResult(
      result('s1', '2026-10-29T10:01:00.000Z', [wrong(house, '2026-10-29T10:00:01.000Z')]),
    );
    await words.remove(house);
    expect(await history.listMissedWordIds()).toEqual([]);
  });
});
