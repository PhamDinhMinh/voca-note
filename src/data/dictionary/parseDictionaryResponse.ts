import type { DictionaryDefinition, DictionaryMeaning } from './types';

const MAX_MEANINGS = 12;
const MAX_DEFINITIONS = 3;
const MAX_SENSE_DEPTH = 3;
const MAX_TEXT_LENGTH = 200;

export interface ParsedEntry {
  phonetic: string | null;
  meanings: DictionaryMeaning[];
  definitions: DictionaryDefinition[];
}

export class MalformedResponseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MalformedResponseError';
  }
}

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function cleanText(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const text = value.normalize('NFC').replace(/\s+/g, ' ').trim();
  return text && text.length <= MAX_TEXT_LENGTH ? text : null;
}

function isVietnamese(translation: UnknownRecord): boolean {
  const language = translation.language;
  if (isRecord(language)) {
    return language.code === 'vi';
  }
  return translation.language === 'vi';
}

/**
 * Extracts Vietnamese translations, a phonetic and a few English definitions
 * from a freedictionaryapi.com v1 response. Unknown or missing fields are
 * skipped rather than trusted. Returns null when the payload has no entries
 * (the API answers 200 with `entries: []` for unknown words).
 */
export function parseDictionaryResponse(payload: unknown): ParsedEntry | null {
  if (!isRecord(payload) || !Array.isArray(payload.entries)) {
    throw new MalformedResponseError('Response has no entries array');
  }
  const entries = payload.entries.filter(isRecord).filter(entry => {
    const language = entry.language;
    return !isRecord(language) || language.code === undefined || language.code === 'en';
  });
  if (entries.length === 0) {
    return null;
  }

  let phonetic: string | null = null;
  const meanings: DictionaryMeaning[] = [];
  const seenMeanings = new Set<string>();
  const definitions: DictionaryDefinition[] = [];

  const collectSenses = (senses: unknown[], partOfSpeech: string | null, depth: number) => {
    if (depth > MAX_SENSE_DEPTH) {
      return;
    }
    for (const sense of senses) {
      if (!isRecord(sense)) {
        continue;
      }
      const definition = cleanText(sense.definition);
      if (definition && definitions.length < MAX_DEFINITIONS && depth === 0) {
        definitions.push({ partOfSpeech, definition });
      }
      for (const translation of asArray(sense.translations)) {
        if (!isRecord(translation) || !isVietnamese(translation)) {
          continue;
        }
        const text = cleanText(translation.word);
        const key = text?.toLowerCase();
        if (text && key && !seenMeanings.has(key) && meanings.length < MAX_MEANINGS) {
          seenMeanings.add(key);
          meanings.push({ text, partOfSpeech });
        }
      }
      collectSenses(asArray(sense.subsenses), partOfSpeech, depth + 1);
    }
  };

  for (const entry of entries) {
    const partOfSpeech = cleanText(entry.partOfSpeech);
    if (!phonetic) {
      for (const pronunciation of asArray(entry.pronunciations)) {
        if (isRecord(pronunciation) && (pronunciation.type ?? 'ipa') === 'ipa') {
          phonetic = cleanText(pronunciation.text);
          if (phonetic) {
            break;
          }
        }
      }
    }
    collectSenses(asArray(entry.senses), partOfSpeech, 0);
  }

  return { phonetic, meanings, definitions };
}
