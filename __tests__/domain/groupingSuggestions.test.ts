import {
  GroupingEntry,
  GroupingReport,
  GroupingSuggestion,
  suggestGroups,
} from '../../src/domain/vocabulary/groupingSuggestions';
import type { PartOfSpeech } from '../../src/domain/vocabulary/partOfSpeech';
import { normalizeWord } from '../../src/domain/vocabulary/validation';

let next = 0;
function entry(word: string, meaning: string, partOfSpeech: PartOfSpeech | null = null, id?: string): GroupingEntry {
  next++;
  return { id: id ?? `id-${next}-${word}`, word, normalizedWord: normalizeWord(word), meaning, partOfSpeech };
}

function find(report: GroupingReport, member: GroupingEntry): GroupingSuggestion | undefined {
  return report.suggestions.find(s => s.memberId === member.id);
}

describe('suggestGroups: the agreed examples', () => {
  const dish = entry('dish', 'đĩa; món ăn', 'noun');
  const dishes = entry('dishes', 'các đĩa; các món ăn', 'noun');
  const shelf = entry('shelf', 'kệ; giá đỡ', 'noun');
  const shelves = entry('shelves', 'các kệ', 'noun');
  const lookAt = entry('look at', 'nhìn vào', 'phrase');
  const lookingAt = entry('looking at', 'đang nhìn vào', 'phrase');
  const shakeHands = entry('shake hands', 'bắt tay', 'phrase');
  const shakingHands = entry('shaking hands', 'đang bắt tay', 'phrase');
  const cut = entry('cut', 'cắt', 'verb');
  const cutting = entry('cutting', 'đang cắt');
  const repair = entry('repair', 'sửa chữa', 'verb');
  const repairing = entry('repairing', 'đang sửa chữa');
  const report = suggestGroups([dish, dishes, shelf, shelves, lookAt, lookingAt, shakeHands, shakingHands, cut, cutting, repair, repairing]);

  it.each([
    [dishes, dish, 'plural'],
    [shelves, shelf, 'plural'],
    [lookingAt, lookAt, 'present_participle'],
    [shakingHands, shakeHands, 'present_participle'],
    [cutting, cut, 'present_participle'],
    [repairing, repair, 'present_participle'],
  ] as const)('%# %p is a safe %s variant', (member, head, form) => {
    expect(find(report, member)).toMatchObject({
      headId: head.id,
      linkType: 'variant',
      formType: form,
      confidence: 'safe',
    });
  });

  it('never suggests a head as a member', () => {
    for (const head of [dish, shelf, lookAt, shakeHands, cut, repair]) {
      expect(find(report, head)).toBeUndefined();
    }
  });
});

describe('suggestGroups: what is not a grammatical form', () => {
  it('calls a misspelling a misspelling, never a variant', () => {
    const deadline = entry('deadline', 'hạn chót', 'noun');
    const dealine = entry('dealine', 'hạn chót');
    expect(find(suggestGroups([deadline, dealine]), dealine)).toMatchObject({
      headId: deadline.id,
      linkType: 'misspelling',
      formType: null,
      confidence: 'review',
    });
  });

  it('calls the plural of an uncountable noun a misspelling', () => {
    const equipment = entry('equipment', 'thiết bị (không đếm được)', 'noun');
    const equipments = entry('equipments', 'thiết bị');
    expect(find(suggestGroups([equipment, equipments]), equipments)).toMatchObject({
      linkType: 'misspelling',
      formType: null,
      reasons: expect.arrayContaining(['plural_of_uncountable']),
    });
  });

  it('calls an older unclassified copy a duplicate to review', () => {
    const classified = entry('approval', 'sự phê duyệt; chấp thuận', 'noun');
    const old = entry('approval', 'sự phê duyệt');
    expect(find(suggestGroups([classified, old]), old)).toMatchObject({
      headId: classified.id,
      linkType: 'duplicate',
      confidence: 'review',
    });
  });

  it('tolerates a typo in an old copy of the meaning', () => {
    const classified = entry('cooperation', 'sự hợp tác', 'noun');
    const old = entry('cooperation', 'sựu hợp tác');
    expect(find(suggestGroups([classified, old]), old)?.linkType).toBe('duplicate');
  });

  it('keeps a word whose spelling looks like a form but means something else (clear / clearing)', () => {
    const clear = entry('clear', 'rõ ràng', 'adjective');
    const clearing = entry('clearing', 'đang dọn dẹp');
    const report = suggestGroups([clear, clearing]);
    expect(report.suggestions).toEqual([]);
    expect(report.notes).toContainEqual({ reason: 'lookalike', ids: [clearing.id, clear.id], lemma: 'clear' });
  });

  it('keeps several word classes of one word as senses, not variants', () => {
    const noun = entry('effect', 'tác động; hiệu ứng', 'noun');
    const verb = entry('effect', 'tạo ra; mang lại', 'verb');
    const report = suggestGroups([noun, verb]);
    expect(report.suggestions).toEqual([]);
    expect(report.notes).toContainEqual({ reason: 'senses_of_one_word', ids: [noun.id, verb.id].sort() });
  });

  it('does not treat an unrelated unclassified meaning of the same word as a duplicate', () => {
    const verb = entry('produce', 'sản xuất; tạo ra', 'verb');
    const noun = entry('produce', 'nông sản; rau củ quả (danh từ)');
    expect(suggestGroups([verb, noun]).suggestions).toEqual([]);
  });

  it('keeps phrasal verbs and collocations apart from their verb', () => {
    const look = entry('look', 'nhìn', 'verb');
    const lookAt = entry('look at', 'nhìn vào', 'phrase');
    const hold = entry('hold', 'cầm; giữ', 'verb');
    const holdingAPen = entry('holding a pen', 'đang cầm bút', 'phrase');
    const cutDownOn = entry('cut down on', 'cắt giảm', 'phrase');
    const cut = entry('cut', 'cắt', 'verb');
    expect(suggestGroups([look, lookAt, hold, holdingAPen, cutDownOn, cut]).suggestions).toEqual([]);
  });

  it('does not suggest anything when the base word is not saved', () => {
    const bushes = entry('bushes', 'bụi cây', 'noun');
    const lifting = entry('lifting', 'đang nâng');
    expect(suggestGroups([bushes, lifting]).suggestions).toEqual([]);
  });

  it('notes forms of an unsaved word without inventing a head', () => {
    const hanging = entry('hanging on', 'đang treo trên', 'phrase');
    const hung = entry('hung on', 'treo trên; được treo trên', 'phrase');
    const report = suggestGroups([hanging, hung]);
    expect(report.suggestions).toEqual([]);
    expect(report.notes).toContainEqual({ reason: 'same_lemma_no_base', ids: [hanging.id, hung.id].sort(), lemma: 'hang on' });
  });
});

describe('suggestGroups: confidence', () => {
  it('needs a form marker in the meaning to be safe', () => {
    const point = entry('point at', 'chỉ vào', 'phrase');
    const pointing = entry('pointing at', 'chỉ');
    expect(find(suggestGroups([point, pointing]), pointing)).toMatchObject({
      confidence: 'review',
      reasons: expect.arrayContaining(['no_form_marker']),
    });
  });

  it('asks for review when the word class differs (V3 saved as an adjective)', () => {
    const plant = entry('plant', 'trồng', 'verb');
    const planted = entry('planted', 'được trồng (dạng V3)', 'adjective');
    expect(find(suggestGroups([plant, planted]), planted)).toMatchObject({
      formType: 'past_participle',
      confidence: 'review',
      reasons: expect.arrayContaining(['word_class_differs', 'form_marker']),
    });
  });

  it('asks for review when the head is unclassified', () => {
    const repair = entry('repair', 'sửa chữa');
    const repairing = entry('repairing', 'đang sửa chữa');
    expect(find(suggestGroups([repair, repairing]), repairing)?.confidence).toBe('review');
  });

  it('never calls a third-person form safe (Vietnamese has no marker for it)', () => {
    const work = entry('work', 'làm việc', 'verb');
    const works = entry('works', 'làm việc', 'verb');
    expect(find(suggestGroups([work, works]), works)).toMatchObject({ formType: 'third_person', confidence: 'review' });
  });

  it('recognises comparative and superlative forms', () => {
    const good = entry('good', 'tốt', 'adjective');
    const better = entry('better', 'tốt hơn', 'adjective');
    const best = entry('best', 'tốt nhất', 'adjective');
    const report = suggestGroups([good, better, best]);
    expect(find(report, better)).toMatchObject({ headId: good.id, formType: 'comparative', confidence: 'safe' });
    expect(find(report, best)).toMatchObject({ headId: good.id, formType: 'superlative', confidence: 'safe' });
  });
});

describe('suggestGroups: links stay one level deep', () => {
  it('points a duplicate of a variant at the variant’s head', () => {
    const lookAt = entry('look at', 'nhìn vào', 'phrase');
    const lookingAt = entry('looking at', 'đang nhìn vào', 'phrase');
    const oldLookingAt = entry('looking at', 'nhìn');
    const report = suggestGroups([lookAt, lookingAt, oldLookingAt]);
    expect(find(report, lookingAt)?.headId).toBe(lookAt.id);
    expect(find(report, oldLookingAt)).toMatchObject({ headId: lookAt.id, linkType: 'duplicate' });
  });

  it('does not change, link or delete its input', () => {
    const input = Object.freeze([
      Object.freeze(entry('dish', 'đĩa', 'noun')),
      Object.freeze(entry('dishes', 'các đĩa', 'noun')),
    ]);
    const copy = JSON.parse(JSON.stringify(input));
    suggestGroups(input);
    expect(input).toEqual(copy);
  });

  it('gives the same answer whatever the order of the entries', () => {
    const items = [
      entry('dish', 'đĩa', 'noun', 'a'),
      entry('dishes', 'các đĩa', 'noun', 'b'),
      entry('cut', 'cắt', 'verb', 'c'),
      entry('cutting', 'đang cắt', null, 'd'),
    ];
    expect(suggestGroups([...items].reverse())).toEqual(suggestGroups(items));
  });
});
