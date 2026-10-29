import type {
  QuestionType,
  QuizConfig,
  QuizGenerationResult,
  QuizQuestion,
  QuizVocabularyItem,
} from './types';
import { RandomSource, shuffle } from './random';
import { normalizeMeaning, normalizeWord } from '../vocabulary/validation';
import { uuidv4 } from '../../shared/utils/uuid';

/**
 * Removes duplicate words and items with empty fields so the engine can trust
 * its input regardless of where it came from.
 */
function sanitize(items: QuizVocabularyItem[]): QuizVocabularyItem[] {
  const seen = new Set<string>();
  const result: QuizVocabularyItem[] = [];
  for (const item of items) {
    const key = normalizeWord(item.word);
    if (!key || !normalizeMeaning(item.meaning) || seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(item);
  }
  return result;
}

/** Number of distinct meanings; two words sharing a meaning count once. */
export function countDistinctMeanings(items: QuizVocabularyItem[]): number {
  return new Set(sanitize(items).map(i => normalizeMeaning(i.meaning))).size;
}

/**
 * How many questions a quiz can have. Valid questions need `optionCount`
 * distinct meanings across the library; otherwise a distractor could be a
 * second correct answer.
 */
export function playableQuestionCount(
  items: QuizVocabularyItem[],
  config: Pick<QuizConfig, 'questionCount' | 'optionCount'>,
): number {
  const clean = sanitize(items);
  if (countDistinctMeanings(clean) < config.optionCount) {
    return 0;
  }
  return Math.min(config.questionCount, clean.length);
}

function answerText(item: QuizVocabularyItem, type: QuestionType): string {
  return type === 'en_to_vi' ? item.meaning.trim() : item.word.trim();
}

function answerKey(text: string, type: QuestionType): string {
  return type === 'en_to_vi' ? normalizeMeaning(text) : normalizeWord(text);
}

/**
 * Picks distractors whose meaning differs from the target's (so none of them
 * is also correct) and whose displayed text is unique among the options.
 * Prefers answers of similar length so they look plausible.
 */
function pickDistractors(
  target: QuizVocabularyItem,
  pool: QuizVocabularyItem[],
  type: QuestionType,
  count: number,
  random: RandomSource,
): string[] | null {
  const targetMeaning = normalizeMeaning(target.meaning);
  const targetText = answerText(target, type);
  const usedKeys = new Set([answerKey(targetText, type)]);
  const usedMeanings = new Set([targetMeaning]);

  const ranked = shuffle(pool, random)
    .filter(candidate => candidate.id !== target.id)
    .map(candidate => ({
      candidate,
      score: Math.abs(answerText(candidate, type).length - targetText.length) + random() * 6,
    }))
    .sort((a, b) => a.score - b.score);

  const picked: string[] = [];
  for (const { candidate } of ranked) {
    const meaning = normalizeMeaning(candidate.meaning);
    const text = answerText(candidate, type);
    const key = answerKey(text, type);
    if (usedMeanings.has(meaning) || usedKeys.has(key)) {
      continue;
    }
    usedMeanings.add(meaning);
    usedKeys.add(key);
    picked.push(text);
    if (picked.length === count) {
      return picked;
    }
  }
  return null;
}

function questionTypes(mode: QuizConfig['mode'], count: number, random: RandomSource) {
  if (mode !== 'mixed') {
    return Array.from({ length: count }, () => mode);
  }
  const half = Math.ceil(count / 2);
  const types: QuestionType[] = Array.from({ length: count }, (_, i) =>
    i < half ? 'en_to_vi' : 'vi_to_en',
  );
  return shuffle(types, random);
}

/**
 * Builds a quiz from vocabulary. Pure apart from the injected randomness and
 * id factory, and independent of storage, so a server can reuse it.
 */
export function generateQuiz(
  items: QuizVocabularyItem[],
  config: QuizConfig,
  random: RandomSource = Math.random,
  createId: () => string = uuidv4,
): QuizGenerationResult {
  const pool = sanitize(items);
  const total = playableQuestionCount(pool, config);
  if (total === 0) {
    return {
      ok: false,
      reason: 'insufficient_vocabulary',
      available: countDistinctMeanings(pool),
      required: config.optionCount,
    };
  }

  const targets = shuffle(pool, random).slice(0, total);
  const types = questionTypes(config.mode, total, random);
  const questions: QuizQuestion[] = [];

  targets.forEach((target, index) => {
    const type = types[index];
    const distractors = pickDistractors(target, pool, type, config.optionCount - 1, random);
    if (!distractors) {
      return;
    }
    const correct = answerText(target, type);
    const options = shuffle([correct, ...distractors], random);
    questions.push({
      id: createId(),
      wordId: target.id,
      type,
      prompt: type === 'en_to_vi' ? target.word.trim() : target.meaning.trim(),
      options,
      correctIndex: options.indexOf(correct),
    });
  });

  return { ok: true, questions };
}

/**
 * True when exactly one option answers the question, judged against the
 * whole vocabulary (a distractor sharing the target's meaning would also be
 * correct).
 */
export function isUnambiguous(question: QuizQuestion, items: QuizVocabularyItem[]): boolean {
  const target = items.find(i => i.id === question.wordId);
  if (!target) {
    return false;
  }
  const keys = question.options.map(o => answerKey(o, question.type));
  if (new Set(keys).size !== keys.length) {
    return false;
  }
  const targetMeaning = normalizeMeaning(target.meaning);
  const correctOptions = question.options.filter(option => {
    if (question.type === 'en_to_vi') {
      return normalizeMeaning(option) === targetMeaning;
    }
    const item = items.find(i => normalizeWord(i.word) === normalizeWord(option));
    return item !== undefined && normalizeMeaning(item.meaning) === targetMeaning;
  });
  return (
    correctOptions.length === 1 &&
    answerKey(question.options[question.correctIndex], question.type) ===
      answerKey(answerText(target, question.type), question.type)
  );
}
