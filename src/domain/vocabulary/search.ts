import type { Vocabulary } from './types';

/** Lower-cases and strips diacritics so "nha" matches "nhà". */
export function foldForSearch(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

export function filterVocabulary(words: Vocabulary[], query: string): Vocabulary[] {
  const needle = foldForSearch(query);
  if (!needle) {
    return words;
  }
  return words.filter(
    w => foldForSearch(w.word).includes(needle) || foldForSearch(w.meaning).includes(needle),
  );
}
