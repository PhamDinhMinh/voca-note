import type {
  QuestionType,
  QuizConfig,
  QuizGenerationResult,
  QuizMode,
  QuizQuestion,
  QuizVocabularyItem,
} from './types';
import { RandomSource, shuffle } from './random';
import { normalizeMeaning, normalizeWord } from '../vocabulary/validation';
import { uuidv4 } from '../../shared/utils/uuid';

/**
 * Removes blank items and repeats of the same word with the same meaning (the
 * same question twice), so the engine can trust its input regardless of where
 * it came from. Other meanings of a word stay: each is a question of its own.
 */
function sanitize(items: QuizVocabularyItem[]): QuizVocabularyItem[] {
  const seen = new Set<string>();
  const result: QuizVocabularyItem[] = [];
  for (const item of items) {
    const word = normalizeWord(item.word);
    const meaning = normalizeMeaning(item.meaning);
    const key = `${word}\u0000${meaning}`;
    if (!word || !meaning || seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(item);
  }
  return result;
}

/**
 * Puts the chosen targets first, so when one of them and an unchosen entry
 * are the same word and meaning, sanitize keeps the chosen one.
 */
function chosenFirst(
  items: QuizVocabularyItem[],
  targetIds: readonly string[] | undefined,
): QuizVocabularyItem[] {
  if (!targetIds) {
    return items;
  }
  const chosen = new Set(targetIds);
  return [...items.filter(i => chosen.has(i.id)), ...items.filter(i => !chosen.has(i.id))];
}

/** The pool items a round may ask about. */
function targetsIn(
  pool: QuizVocabularyItem[],
  targetIds: readonly string[] | undefined,
): QuizVocabularyItem[] {
  if (!targetIds) {
    return pool;
  }
  const chosen = new Set(targetIds);
  return pool.filter(i => chosen.has(i.id));
}

/**
 * Which meanings each word has and which words share each meaning, across the
 * whole pool. An option is a valid answer exactly when this says so, which is
 * what keeps every question to one correct option:
 * - en_to_vi: any meaning of the prompt word would be correct, so none of the
 *   word's other meanings may be a distractor;
 * - vi_to_en: any word with the prompted meaning would be correct, so no word
 *   with that meaning (in any of its senses) may be a distractor.
 */
interface VocabularyIndex {
  meaningsByWord: Map<string, Set<string>>;
  wordsByMeaning: Map<string, Set<string>>;
}

function addTo(map: Map<string, Set<string>>, key: string, value: string) {
  const set = map.get(key);
  if (set) {
    set.add(value);
  } else {
    map.set(key, new Set([value]));
  }
}

function buildIndex(pool: QuizVocabularyItem[]): VocabularyIndex {
  const index: VocabularyIndex = { meaningsByWord: new Map(), wordsByMeaning: new Map() };
  for (const item of pool) {
    const word = normalizeWord(item.word);
    const meaning = normalizeMeaning(item.meaning);
    addTo(index.meaningsByWord, word, meaning);
    addTo(index.wordsByMeaning, meaning, word);
  }
  return index;
}

/** Number of distinct meanings; two words sharing a meaning count once. */
export function countDistinctMeanings(items: QuizVocabularyItem[]): number {
  return new Set(sanitize(items).map(i => normalizeMeaning(i.meaning))).size;
}

function answerText(item: QuizVocabularyItem, type: QuestionType): string {
  return type === 'en_to_vi' ? item.meaning.trim() : item.word.trim();
}

function answerKey(text: string, type: QuestionType): string {
  return type === 'en_to_vi' ? normalizeMeaning(text) : normalizeWord(text);
}

/** True when `answer` (an option's text) correctly answers a question about `target`. */
function isCorrectAnswer(
  target: QuizVocabularyItem,
  answer: string,
  type: QuestionType,
  index: VocabularyIndex,
): boolean {
  return type === 'en_to_vi'
    ? index.meaningsByWord.get(normalizeWord(target.word))?.has(normalizeMeaning(answer)) === true
    : index.wordsByMeaning.get(normalizeMeaning(target.meaning))?.has(normalizeWord(answer)) ===
        true;
}

/**
 * How many different wrong answers the pool offers for `target`: every
 * distinct meaning (or word) except those that would also be correct.
 */
function distractorSupply(
  target: QuizVocabularyItem,
  type: QuestionType,
  index: VocabularyIndex,
): number {
  return type === 'en_to_vi'
    ? index.wordsByMeaning.size - index.meaningsByWord.get(normalizeWord(target.word))!.size
    : index.meaningsByWord.size - index.wordsByMeaning.get(normalizeMeaning(target.meaning))!.size;
}

function playableTypes(
  target: QuizVocabularyItem,
  mode: QuizMode,
  optionCount: number,
  index: VocabularyIndex,
): QuestionType[] {
  const wanted: QuestionType[] = mode === 'mixed' ? ['en_to_vi', 'vi_to_en'] : [mode];
  return wanted.filter(type => distractorSupply(target, type, index) >= optionCount - 1);
}

/**
 * How many questions a quiz can have: one per word-and-meaning that can get
 * `optionCount - 1` wrong answers, none of which is also correct.
 */
export function playableQuestionCount(
  items: QuizVocabularyItem[],
  config: Pick<QuizConfig, 'questionCount' | 'optionCount' | 'targetIds'> & { mode?: QuizMode },
): number {
  const pool = sanitize(chosenFirst(items, config.targetIds));
  const index = buildIndex(pool);
  const playable = targetsIn(pool, config.targetIds).filter(
    item => playableTypes(item, config.mode ?? 'mixed', config.optionCount, index).length > 0,
  );
  return Math.min(config.questionCount, playable.length);
}

/**
 * Picks distractors that are not also correct (see VocabularyIndex) and whose
 * displayed text is unique among the options. Prefers answers of similar
 * length so they look plausible.
 */
function pickDistractors(
  target: QuizVocabularyItem,
  pool: QuizVocabularyItem[],
  type: QuestionType,
  count: number,
  random: RandomSource,
  index: VocabularyIndex,
): string[] | null {
  const targetText = answerText(target, type);
  const usedKeys = new Set([answerKey(targetText, type)]);

  const ranked = shuffle(pool, random)
    .filter(candidate => candidate.id !== target.id)
    .map(candidate => ({
      candidate,
      score: Math.abs(answerText(candidate, type).length - targetText.length) + random() * 6,
    }))
    .sort((a, b) => a.score - b.score);

  const picked: string[] = [];
  for (const { candidate } of ranked) {
    const text = answerText(candidate, type);
    const key = answerKey(text, type);
    if (usedKeys.has(key) || isCorrectAnswer(target, text, type, index)) {
      continue;
    }
    usedKeys.add(key);
    picked.push(text);
    if (picked.length === count) {
      return picked;
    }
  }
  return null;
}

/**
 * Gives each target a question type it can be played with. Mixed mode splits
 * the round in half where it can; a target that only works one way gets that
 * way.
 */
function assignTypes(
  targetTypes: QuestionType[][],
  mode: QuizMode,
  random: RandomSource,
): QuestionType[] {
  if (mode !== 'mixed') {
    return targetTypes.map(() => mode);
  }
  const types = targetTypes.map(options => (options.length === 1 ? options[0] : null));
  let enToVi = Math.ceil(types.length / 2) - types.filter(t => t === 'en_to_vi').length;
  const flexible = shuffle(
    types.flatMap((t, i) => (t === null ? [i] : [])),
    random,
  );
  for (const i of flexible) {
    types[i] = enToVi-- > 0 ? 'en_to_vi' : 'vi_to_en';
  }
  return types as QuestionType[];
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
  const pool = sanitize(chosenFirst(items, config.targetIds));
  const index = buildIndex(pool);
  const playable = shuffle(targetsIn(pool, config.targetIds), random)
    .map(item => ({ item, types: playableTypes(item, config.mode, config.optionCount, index) }))
    .filter(entry => entry.types.length > 0)
    .slice(0, Math.max(0, config.questionCount));
  if (playable.length === 0) {
    return {
      ok: false,
      reason: 'insufficient_vocabulary',
      available: countDistinctMeanings(pool),
      required: config.optionCount,
    };
  }

  const types = assignTypes(
    playable.map(entry => entry.types),
    config.mode,
    random,
  );
  const questions: QuizQuestion[] = [];

  playable.forEach(({ item: target }, i) => {
    const type = types[i];
    const distractors = pickDistractors(
      target,
      pool,
      type,
      config.optionCount - 1,
      random,
      index,
    );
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
      partOfSpeech: target.partOfSpeech ?? null,
      options,
      correctIndex: options.indexOf(correct),
    });
  });

  return { ok: true, questions };
}

/**
 * True when exactly one option answers the question, judged against the
 * whole vocabulary: another meaning of the prompted word (en_to_vi), or
 * another word with the prompted meaning (vi_to_en), would also be correct.
 */
export function isUnambiguous(question: QuizQuestion, items: QuizVocabularyItem[]): boolean {
  const target = items.find(i => i.id === question.wordId);
  if (!target) {
    return false;
  }
  const index = buildIndex(sanitize(items));
  const keys = question.options.map(o => answerKey(o, question.type));
  if (new Set(keys).size !== keys.length) {
    return false;
  }
  const promptKey =
    question.type === 'en_to_vi' ? normalizeWord(question.prompt) : normalizeMeaning(question.prompt);
  const targetPromptKey =
    question.type === 'en_to_vi' ? normalizeWord(target.word) : normalizeMeaning(target.meaning);
  const correct = question.options.flatMap((option, i) =>
    isCorrectAnswer(target, option, question.type, index) ? [i] : [],
  );
  return promptKey === targetPromptKey && correct.length === 1 && correct[0] === question.correctIndex;
}
