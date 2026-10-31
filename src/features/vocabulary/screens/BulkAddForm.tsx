import React, { useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { BookSearch, Check, RotateCw } from 'lucide-react-native';
import { useServices } from '../../../app/services';
import { colors, spacing } from '../../../app/theme/tokens';
import type { DictionaryMeaning } from '../../../data/dictionary/types';
import { MAX_BULK_WORDS, parseBulkWords } from '../../../domain/vocabulary/bulkInput';
import {
  DuplicateWordError,
  MeaningBatchError,
  SimilarEntryError,
  Vocabulary,
} from '../../../domain/vocabulary/types';
import { cleanMeaning, normalizeWord, validateMeaning } from '../../../domain/vocabulary/validation';
import { AppText } from '../../../shared/components/AppText';
import { Banner } from '../../../shared/components/Banner';
import { Button } from '../../../shared/components/Button';
import { FormLayout } from '../../../shared/components/FormLayout';
import { Screen } from '../../../shared/components/Screen';
import { ScreenHeader } from '../../../shared/components/ScreenHeader';
import { TextField } from '../../../shared/components/TextField';
import { BulkWordCard } from '../components/BulkWordCard';
import type { DraftIssue } from '../components/MeaningDraftCard';
import { BulkLookup, useBulkLookup } from '../hooks/useBulkLookup';
import {
  Draft,
  draftFromSuggestion,
  isBlank,
  issueFor,
  verificationFor,
} from '../meaningDrafts';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

interface SaveSummary {
  added: number;
  classified: number;
  alreadySaved: number;
  /** Words not saved because their lookup failed and no meaning was typed. */
  failed: number;
}

function summaryText({ added, classified, alreadySaved, failed }: SaveSummary): string {
  return [
    `${plural(added, 'new meaning', 'new meanings')} saved`,
    classified ? `${plural(classified, 'saved entry', 'saved entries')} given a part of speech` : null,
    `${alreadySaved} already in your notebook`,
    `${failed} failed`,
  ]
    .filter(Boolean)
    .join(' · ');
}

const isFailed = (lookup: BulkLookup | undefined) => lookup?.status === 'failed';

export interface BulkAddFormProps {
  onBack: () => void;
  modeSwitch: React.ReactNode;
}

/**
 * Adds up to MAX_BULK_WORDS words at once: look them all up, pick or type
 * meanings for each, then save everything picked in one transaction.
 */
export function BulkAddForm({ onBack, modeSwitch }: BulkAddFormProps) {
  const { vocabulary } = useServices();
  const { lookupOf, lookUp } = useBulkLookup();
  const nextKey = useRef(0);
  const newKey = () => `bulk-draft-${nextKey.current++}`;
  // Guards against a second tap on Save before the first one finishes.
  const savingRef = useRef(false);

  const [text, setText] = useState('');
  /** Words shown below, as cleaned when "Look up all" was pressed. */
  const [listed, setListed] = useState<string[]>([]);
  const [senses, setSenses] = useState<Record<string, Vocabulary[]>>({});
  const [drafts, setDrafts] = useState<Record<string, Draft[]>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [issues, setIssues] = useState<Record<string, DraftIssue>>({});
  const [blocked, setBlocked] = useState<string | null>(null);
  const [summary, setSummary] = useState<SaveSummary | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const parsed = useMemo(() => parseBulkWords(text), [text]);
  const keyOf = normalizeWord;
  const draftsOf = (word: string) => drafts[keyOf(word)] ?? [];
  const selectedCount = listed.reduce(
    (n, word) => n + draftsOf(word).filter(d => !isBlank(d)).length,
    0,
  );
  const failedWords = listed.filter(word => isFailed(lookupOf(word)));
  const anyLoading = listed.some(word => lookupOf(word)?.status === 'loading');

  const clearFeedback = () => {
    setIssues({});
    setBlocked(null);
    setSaveError(null);
  };

  const setWordDrafts = (word: string, next: Draft[]) => {
    setDrafts(previous => ({ ...previous, [keyOf(word)]: next }));
    clearFeedback();
  };

  const loadSenses = async (words: string[]) => {
    const entries = await Promise.all(
      words.map(async word => [keyOf(word), await vocabulary.findSenses(word)] as const),
    );
    setSenses(previous => ({ ...previous, ...Object.fromEntries(entries) }));
  };

  const onLookUpAll = async () => {
    if (parsed.words.length === 0 || parsed.tooMany) {
      return;
    }
    setSummary(null);
    clearFeedback();
    setListed(parsed.words);
    await loadSenses(parsed.words);
    // Words already looked up keep their results; only the rest are fetched.
    const pending = parsed.words.filter(word => {
      const lookup = lookupOf(word);
      return !lookup || lookup.status === 'failed';
    });
    await lookUp(pending);
  };

  const ensureManualDraft = (word: string, lookup: BulkLookup | undefined) => {
    // Without suggestions, open a box to type a meaning straight away.
    const noSuggestions =
      lookup?.status === 'failed' ||
      (lookup?.status === 'done' &&
        (lookup.result.status === 'not_found' || lookup.result.meanings.length === 0));
    if (noSuggestions && draftsOf(word).length === 0) {
      setWordDrafts(word, [{ key: newKey(), suggestion: null, text: '', partOfSpeech: null }]);
    }
  };

  const toggleExpanded = (word: string) => {
    const open = !expanded[keyOf(word)];
    setExpanded(previous => ({ ...previous, [keyOf(word)]: open }));
    if (open) {
      ensureManualDraft(word, lookupOf(word));
    }
  };

  const toggleSuggestion = (word: string, meaning: DictionaryMeaning) => {
    const current = draftsOf(word);
    setWordDrafts(
      word,
      current.some(d => d.suggestion?.text === meaning.text)
        ? current.filter(d => d.suggestion?.text !== meaning.text)
        : [...current.filter(d => !(d.suggestion === null && isBlank(d))), draftFromSuggestion(newKey(), meaning)],
    );
  };

  const changeDraft = (word: string, key: string, patch: Partial<Draft>) =>
    // Any edit invalidates an earlier answer to a near-duplicate question.
    setWordDrafts(
      word,
      draftsOf(word).map(d => (d.key === key ? { ...d, ...patch, resolution: undefined } : d)),
    );

  const foundLookup = (word: string) => {
    const lookup = lookupOf(word);
    return lookup?.status === 'done' ? { word, result: lookup.result } : null;
  };

  const save = async (current: Record<string, Draft[]> = drafts) => {
    if (savingRef.current) {
      return;
    }
    const groups = listed
      .map(word => ({ word, drafts: (current[keyOf(word)] ?? []).filter(d => !isBlank(d)) }))
      .filter(group => group.drafts.length > 0);
    if (groups.length === 0) {
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    setSummary(null);
    try {
      const problems: Record<string, DraftIssue> = {};
      for (const group of groups) {
        for (const draft of group.drafts) {
          const result = validateMeaning(draft.text);
          if (!result.ok) {
            problems[draft.key] = { kind: 'error', message: result.error };
          }
        }
      }
      // Already saved meanings are left out and counted, not treated as errors.
      const existing = new Set<string>();
      if (Object.keys(problems).length === 0) {
        for (const group of groups) {
          const all = current[keyOf(group.word)] ?? [];
          const checks = await vocabulary.checkMeanings(
            group.word,
            group.drafts.map(d => ({ meaning: cleanMeaning(d.text), partOfSpeech: d.partOfSpeech })),
          );
          checks.forEach((check, i) => {
            const draft = group.drafts[i];
            if (check?.kind === 'exact') {
              existing.add(draft.key);
              problems[draft.key] = { kind: 'notice', message: 'Already saved; it will be skipped.' };
              return;
            }
            const issue = issueFor(check, draft, all, group.drafts);
            if (issue) {
              problems[draft.key] = issue;
            }
          });
        }
      }
      const blocking = Object.entries(problems).filter(([, issue]) => issue.kind !== 'notice');
      if (blocking.length > 0) {
        setIssues(problems);
        setBlocked(`Fix ${plural(blocking.length, 'meaning', 'meanings')} marked below before saving.`);
        // Open every word that needs attention.
        const open: Record<string, boolean> = {};
        groups.forEach(g => {
          if (g.drafts.some(d => problems[d.key] && problems[d.key].kind !== 'notice')) {
            open[keyOf(g.word)] = true;
          }
        });
        setExpanded(previous => ({ ...previous, ...open }));
        return;
      }

      const toSave = groups
        .map(g => ({ ...g, drafts: g.drafts.filter(d => !existing.has(d.key)) }))
        .filter(g => g.drafts.length > 0);
      const saved = await vocabulary.addEntries(
        toSave.map(g => {
          const lookup = foundLookup(g.word);
          return {
            word: g.word,
            phonetic: verificationFor(lookup, g.word, g.drafts[0].text).phonetic,
            meanings: g.drafts.map(d => ({
              meaning: cleanMeaning(d.text),
              partOfSpeech: d.partOfSpeech,
              verificationStatus: verificationFor(lookup, g.word, d.text).status,
              resolution: d.resolution,
            })),
          };
        }),
        // A meaning saved since the check (e.g. a second tap) is skipped, never duplicated.
        { skipExisting: true },
      );

      const savedWords = new Set(groups.map(g => keyOf(g.word)));
      const remaining = listed.filter(word => !savedWords.has(keyOf(word)));
      setSummary({
        added: saved.added.length,
        classified: saved.classified.length,
        alreadySaved: existing.size + saved.skipped.length,
        failed: remaining.filter(word => isFailed(lookupOf(word))).length,
      });
      setListed(remaining);
      setText(remaining.join('\n'));
      setDrafts(previous => {
        const next = { ...previous };
        savedWords.forEach(key => delete next[key]);
        return next;
      });
      setIssues({});
    } catch (error) {
      if (error instanceof MeaningBatchError) {
        // Something changed since the check; nothing was saved.
        const group = groups[error.group];
        const draft = group?.drafts[error.index];
        if (draft) {
          const { cause } = error;
          const issue: DraftIssue =
            cause instanceof SimilarEntryError
              ? issueFor({ kind: cause.kind, existing: cause.existing }, draft, current[keyOf(group.word)] ?? [], group.drafts) ?? { kind: 'error', message: cause.message }
              : cause instanceof DuplicateWordError
                ? { kind: 'error', message: 'Listed twice, or already saved.' }
                : { kind: 'error', message: cause.message };
          setIssues({ [draft.key]: issue });
          setExpanded(previous => ({ ...previous, [keyOf(group.word)]: true }));
        }
        setBlocked('Nothing was saved. Fix the meaning marked below and try again.');
      } else {
        setSaveError("Couldn't save. Nothing was saved; please try again.");
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };
  const resolve = (word: string, key: string, resolution: NonNullable<Draft['resolution']>) => {
    const next = {
      ...drafts,
      [keyOf(word)]: draftsOf(word).map(d => (d.key === key ? { ...d, resolution } : d)),
    };
    setDrafts(next);
    const rest = { ...issues };
    delete rest[key];
    setIssues(rest);
    // Answering the last open question saves, as tapping Save would.
    if (!Object.values(rest).some(issue => issue.kind !== 'notice')) {
      save(next);
    }
  };

  return (
    <Screen testID="bulk-add-screen">
      <FormLayout
        header={<ScreenHeader title="Add several words" onBack={onBack} />}
        footer={
          <Button
            label={
              selectedCount > 0
                ? `Save selected meanings (${selectedCount})`
                : 'Save selected meanings'
            }
            icon={Check}
            onPress={() => save()}
            loading={saving}
            disabled={selectedCount === 0}
            accessibilityHint="Saves every picked and typed meaning together"
            testID="bulk-save"
          />
        }
      >
        {modeSwitch}

        {summary ? (
          <Banner tone="success" title="Saved" message={summaryText(summary)} testID="bulk-summary" />
        ) : null}

        <TextField
          label="English words"
          placeholder={'run\nbook\napple'}
          value={text}
          onChangeText={value => {
            setText(value);
            setSummary(null);
          }}
          hint={`One per line, or separated by commas or semicolons. Up to ${MAX_BULK_WORDS} at a time.`}
          multiline
          // A long list scrolls inside the box instead of pushing the words off screen.
          style={styles.wordsInput}
          autoCapitalize="none"
          autoCorrect={false}
          testID="bulk-input"
        />

        <View style={styles.parse}>
          <AppText variant="label" testID="bulk-count">
            {parsed.tooMany
              ? `${parsed.words.length} words — look up at most ${MAX_BULK_WORDS} at a time`
              : `${plural(parsed.words.length, 'word', 'words')} ready to look up`}
          </AppText>
          {parsed.duplicates.length > 0 ? (
            <AppText variant="caption" color={colors.inkMuted} testID="bulk-duplicates">
              Repeats left out: {parsed.duplicates.join(', ')}
            </AppText>
          ) : null}
          {parsed.invalid.length > 0 ? (
            <AppText variant="caption" color={colors.danger} testID="bulk-invalid">
              Not looked up: {parsed.invalid.map(i => `“${i.text}” (${i.error})`).join('; ')}
            </AppText>
          ) : null}
        </View>

        <Button
          label={anyLoading ? 'Looking up…' : 'Look up all'}
          icon={BookSearch}
          variant="secondary"
          compact
          onPress={onLookUpAll}
          disabled={parsed.words.length === 0 || parsed.tooMany || anyLoading}
          testID="bulk-lookup-all"
        />

        {failedWords.length > 0 && !anyLoading ? (
          <Banner
            tone="warning"
            testID="bulk-failed"
            title={`${plural(failedWords.length, 'word', 'words')} could not be looked up`}
            message="Their other results are kept. Retry them, or type meanings yourself."
            action={
              <Button
                label="Retry failed"
                icon={RotateCw}
                variant="ghost"
                compact
                style={styles.inlineAction}
                onPress={() => lookUp(failedWords)}
                testID="bulk-retry-failed"
              />
            }
          />
        ) : null}

        {blocked ? <Banner tone="error" message={blocked} testID="bulk-blocked" /> : null}
        {saveError ? <Banner tone="error" message={saveError} testID="bulk-save-error" /> : null}

        {listed.map(word => {
          const key = keyOf(word);
          return (
            <BulkWordCard
              key={key}
              word={word}
              lookup={lookupOf(word)}
              senses={senses[key] ?? []}
              drafts={draftsOf(word)}
              issues={issues}
              expanded={!!expanded[key]}
              onToggleExpanded={() => toggleExpanded(word)}
              onRetry={() => lookUp([word])}
              onToggleSuggestion={meaning => toggleSuggestion(word, meaning)}
              onAddManual={() =>
                setWordDrafts(word, [
                  ...draftsOf(word),
                  { key: newKey(), suggestion: null, text: '', partOfSpeech: null },
                ])
              }
              onChangeDraft={(draftKey, patch) => changeDraft(word, draftKey, patch)}
              onRemoveDraft={draftKey =>
                setWordDrafts(word, draftsOf(word).filter(d => d.key !== draftKey))
              }
              onResolve={(draftKey, resolution) => resolve(word, draftKey, resolution)}
            />
          );
        })}
      </FormLayout>
    </Screen>
  );
}

const styles = StyleSheet.create({
  wordsInput: {
    maxHeight: 160,
  },
  parse: {
    gap: spacing.xs,
  },
  inlineAction: {
    alignSelf: 'flex-start',
    paddingHorizontal: 0,
    minHeight: 40,
  },
});
