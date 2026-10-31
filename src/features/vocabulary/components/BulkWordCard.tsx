import React from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { ChevronDown, ChevronUp, Plus, RotateCw } from 'lucide-react-native';
import { colors, radii, spacing } from '../../../app/theme/tokens';
import type { DictionaryErrorReason, DictionaryMeaning } from '../../../data/dictionary/types';
import type { PartOfSpeech, Vocabulary } from '../../../domain/vocabulary/types';
import { AppText } from '../../../shared/components/AppText';
import { Button } from '../../../shared/components/Button';
import { PressableScale } from '../../../shared/components/PressableScale';
import type { BulkLookup } from '../hooks/useBulkLookup';
import { Draft, describeEntry, isBlank, suggestionState } from '../meaningDrafts';
import { Definitions, Suggestion } from './LookupPanel';
import { DraftIssue, MeaningDraftCard } from './MeaningDraftCard';

const FAILURE_COPY: Record<DictionaryErrorReason, string> = {
  network: "Couldn't reach the dictionary",
  timeout: 'The dictionary took too long',
  rate_limited: 'Too many lookups for now',
  server: 'The dictionary is unavailable',
  malformed: 'Unexpected dictionary response',
};

function statusLine(lookup: BulkLookup | undefined, picked: number): string {
  if (!lookup) {
    return 'Not looked up yet';
  }
  if (lookup.status === 'loading') {
    return 'Looking up…';
  }
  if (lookup.status === 'failed') {
    return `${FAILURE_COPY[lookup.reason]} · type your own or retry`;
  }
  const { result } = lookup;
  const selected = picked ? ` · ${picked} selected` : '';
  if (result.status === 'not_found') {
    return `Not in the dictionary · type your own${selected}`;
  }
  if (result.meanings.length === 0) {
    return `No Vietnamese meaning · type your own${selected}`;
  }
  const count = result.meanings.length;
  return `${count} ${count === 1 ? 'suggestion' : 'suggestions'}${selected}`;
}

export interface BulkWordCardProps {
  word: string;
  lookup: BulkLookup | undefined;
  /** Meanings of this word already in the notebook. */
  senses: Vocabulary[];
  drafts: Draft[];
  issues: Record<string, DraftIssue>;
  expanded: boolean;
  onToggleExpanded: () => void;
  onRetry: () => void;
  onToggleSuggestion: (meaning: DictionaryMeaning) => void;
  onAddManual: () => void;
  onChangeDraft: (key: string, patch: Partial<Draft>) => void;
  onRemoveDraft: (key: string) => void;
  onResolve: (key: string, resolution: 'classify_existing' | 'separate') => void;
}

/** One word of a bulk add: its lookup state, suggestions and the meanings to save. */
export function BulkWordCard({
  word,
  lookup,
  senses,
  drafts,
  issues,
  expanded,
  onToggleExpanded,
  onRetry,
  onToggleSuggestion,
  onAddManual,
  onChangeDraft,
  onRemoveDraft,
  onResolve,
}: BulkWordCardProps) {
  const picked = drafts.filter(d => !isBlank(d)).length;
  const hasIssue = drafts.some(d => issues[d.key] && issues[d.key].kind !== 'notice');
  const Chevron = expanded ? ChevronUp : ChevronDown;
  const found = lookup?.status === 'done' && lookup.result.status === 'found' ? lookup.result : null;
  const id = (suffix: string) => `bulk-${word}${suffix}`;

  return (
    <View style={[styles.card, hasIssue && styles.cardIssue]} testID={id('')}>
      <View style={styles.header}>
        <PressableScale
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          accessibilityLabel={`${word}, ${statusLine(lookup, picked)}`}
          accessibilityHint={expanded ? 'Hides its meanings' : 'Shows its meanings'}
          onPress={onToggleExpanded}
          pressedScale={0.99}
          style={styles.headerMain}
          testID={id('-toggle')}
        >
          <View style={styles.headerTexts}>
            <AppText variant="heading">{word}</AppText>
            <AppText
              variant="caption"
              color={lookup?.status === 'failed' ? colors.danger : colors.inkMuted}
              testID={id('-status')}
            >
              {statusLine(lookup, picked)}
            </AppText>
          </View>
          {lookup?.status === 'loading' ? <ActivityIndicator color={colors.brand} /> : null}
          <Chevron size={20} color={colors.inkMuted} />
        </PressableScale>
        {lookup?.status === 'failed' ? (
          <Button
            label="Retry"
            icon={RotateCw}
            variant="ghost"
            compact
            onPress={onRetry}
            style={styles.retry}
            testID={id('-retry')}
          />
        ) : null}
      </View>

      {expanded ? (
        <View style={styles.body}>
          {senses.length > 0 ? (
            <AppText variant="caption" color={colors.inkMuted} testID={id('-saved')}>
              Already in your notebook: {senses.map(describeEntry).join('; ')}
            </AppText>
          ) : null}
          {found && found.meanings.length > 0 ? (
            <View style={styles.suggestions}>
              {found.meanings.map(meaning => (
                <Suggestion
                  key={meaning.text}
                  meaning={meaning}
                  picked={drafts.some(d => d.suggestion?.text === meaning.text)}
                  state={suggestionState(meaning, senses)}
                  onToggle={() => onToggleSuggestion(meaning)}
                  testIDPrefix={id('-suggestion')}
                />
              ))}
            </View>
          ) : null}
          {found && found.meanings.length === 0 ? (
            <View style={styles.definitions}>
              <AppText variant="caption" color={colors.inkMuted}>
                The dictionary has no Vietnamese meaning for it, and none is made up for you.
                Type your own; the English definitions may help.
              </AppText>
              <Definitions items={found.definitions} />
            </View>
          ) : null}
          {drafts.map((draft, index) => (
            <MeaningDraftCard
              key={draft.key}
              index={index}
              sourceLabel={draft.suggestion ? 'from the dictionary' : 'your own'}
              text={draft.text}
              partOfSpeech={draft.partOfSpeech}
              issue={issues[draft.key] ?? null}
              onRemove={() => onRemoveDraft(draft.key)}
              onChangeText={text => onChangeDraft(draft.key, { text })}
              onChangePartOfSpeech={(partOfSpeech: PartOfSpeech | null) =>
                onChangeDraft(draft.key, { partOfSpeech })
              }
              onResolve={resolution => onResolve(draft.key, resolution)}
              testIDPrefix={id('-meaning')}
            />
          ))}
          <Button
            label="Add a meaning yourself"
            icon={Plus}
            variant="ghost"
            compact
            onPress={onAddManual}
            style={styles.inlineAction}
            testID={id('-add-manual')}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    padding: spacing.md,
    gap: spacing.sm,
  },
  cardIssue: {
    borderColor: colors.danger,
  },
  header: {
    gap: spacing.xs,
  },
  headerMain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 44,
  },
  headerTexts: {
    flex: 1,
  },
  retry: {
    alignSelf: 'flex-start',
    paddingHorizontal: 0,
    minHeight: 40,
  },
  body: {
    gap: spacing.md,
  },
  suggestions: {
    gap: spacing.xs,
  },
  definitions: {
    gap: spacing.sm,
  },
  inlineAction: {
    alignSelf: 'flex-start',
    paddingHorizontal: 0,
    minHeight: 44,
  },
});
