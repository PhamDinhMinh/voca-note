import React from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Square, SquareCheck } from 'lucide-react-native';
import { colors, radii, spacing } from '../../../app/theme/tokens';
import { AppText } from '../../../shared/components/AppText';
import { Banner } from '../../../shared/components/Banner';
import { Button } from '../../../shared/components/Button';
import { PressableScale } from '../../../shared/components/PressableScale';
import type {
  DictionaryDefinition,
  DictionaryErrorReason,
  DictionaryMeaning,
} from '../../../data/dictionary/types';
import type { LookupState } from '../hooks/useDictionaryLookup';

const ERROR_COPY: Record<DictionaryErrorReason, { title: string; message: string }> = {
  network: {
    title: "Can't reach the dictionary",
    message: 'You may be offline. You can still type the meaning yourself and save it.',
  },
  timeout: {
    title: 'The dictionary is taking too long',
    message: 'Try again, or type the meaning yourself.',
  },
  rate_limited: {
    title: 'Too many lookups',
    message: 'The dictionary asked us to slow down. Wait a moment, or type the meaning yourself.',
  },
  server: {
    title: 'The dictionary is unavailable',
    message: 'Try again later, or type the meaning yourself.',
  },
  malformed: {
    title: 'Unexpected dictionary response',
    message: "We couldn't read the dictionary's answer. Type the meaning yourself instead.",
  },
};

/**
 * How a suggestion compares with the notebook:
 * - saved: the word already has it (same meaning and word class); can't be picked;
 * - unclassified: the word has the meaning without a word class; picking it
 *   lets the user give the saved entry this one.
 */
export type SuggestionState = 'saved' | 'unclassified' | null;

export interface LookupPanelProps {
  state: LookupState;
  isPicked: (meaning: DictionaryMeaning) => boolean;
  stateOf: (meaning: DictionaryMeaning) => SuggestionState;
  onToggleMeaning: (meaning: DictionaryMeaning) => void;
  onRetry: () => void;
}

/** One dictionary meaning as a checkbox row. */
export function Suggestion({
  meaning,
  picked,
  state,
  onToggle,
  testIDPrefix = 'suggestion',
}: {
  meaning: DictionaryMeaning;
  picked: boolean;
  state: SuggestionState;
  onToggle: () => void;
  /** Rows are `${testIDPrefix}-${text}`, notes `${testIDPrefix}-note-${text}`. */
  testIDPrefix?: string;
}) {
  const saved = state === 'saved';
  const Icon = picked ? SquareCheck : Square;
  const note = saved
    ? 'Already saved'
    : state === 'unclassified'
      ? 'Saved without a part of speech'
      : null;
  return (
    <PressableScale
      accessibilityRole="checkbox"
      accessibilityState={{ checked: picked, disabled: saved }}
      accessibilityLabel={[meaning.text, meaning.partOfSpeech, note].filter(Boolean).join(', ')}
      disabled={saved}
      onPress={onToggle}
      pressedScale={0.98}
      style={[styles.suggestion, picked && styles.suggestionPicked, saved && styles.suggestionSaved]}
      testID={`${testIDPrefix}-${meaning.text}`}
    >
      <Icon size={22} color={saved ? colors.inkFaint : colors.brand} />
      <View style={styles.suggestionTexts}>
        <AppText color={saved ? colors.inkMuted : colors.ink}>{meaning.text}</AppText>
        <AppText variant="caption" color={colors.inkMuted} testID={`${testIDPrefix}-note-${meaning.text}`}>
          {[meaning.partOfSpeech, note].filter(Boolean).join(' · ') || 'No part of speech given'}
        </AppText>
      </View>
    </PressableScale>
  );
}

export function Definitions({ items }: { items: DictionaryDefinition[] }) {
  if (items.length === 0) {
    return null;
  }
  return (
    <View style={styles.definitions}>
      <AppText variant="label" color={colors.inkMuted}>
        English definitions (for reference)
      </AppText>
      {items.map((item, index) => (
        <AppText key={index} variant="caption" color={colors.ink}>
          {item.partOfSpeech ? (
            <AppText variant="caption" color={colors.brand}>
              {item.partOfSpeech}{' '}
            </AppText>
          ) : null}
          {item.definition}
        </AppText>
      ))}
    </View>
  );
}

export function LookupPanel({ state, isPicked, stateOf, onToggleMeaning, onRetry }: LookupPanelProps) {
  if (state.status === 'idle') {
    return (
      <AppText variant="caption" color={colors.inkMuted} testID="lookup-idle">
        Look the word up for Vietnamese suggestions, or just type your own meaning.
      </AppText>
    );
  }

  if (state.status === 'loading') {
    return (
      <View style={styles.loading} testID="lookup-loading" accessibilityLiveRegion="polite">
        <ActivityIndicator color={colors.brand} />
        <AppText variant="caption" color={colors.inkMuted}>
          Looking up “{state.word}”…
        </AppText>
      </View>
    );
  }

  const { result } = state;

  if (result.status === 'error') {
    const copy = ERROR_COPY[result.reason];
    const message =
      result.reason === 'rate_limited' && result.retryAfterSeconds
        ? `Please wait ${result.retryAfterSeconds}s before looking up again. You can still type the meaning yourself.`
        : copy.message;
    return (
      <Banner
        testID={`lookup-error-${result.reason}`}
        tone={result.reason === 'network' ? 'offline' : 'warning'}
        title={copy.title}
        message={message}
        action={<Button label="Try again" variant="ghost" compact onPress={onRetry} style={styles.retry} />}
      />
    );
  }

  if (result.status === 'not_found') {
    return (
      <Banner
        testID="lookup-not-found"
        tone="warning"
        title={`“${result.word}” isn't in the dictionary`}
        message="Check the spelling, or save it with your own meaning."
      />
    );
  }

  if (result.meanings.length === 0) {
    return (
      <View style={styles.card} testID="lookup-no-translation">
        <Banner
          tone="info"
          title="No Vietnamese translation found"
          message="The word exists, but the dictionary has no Vietnamese meaning for it, and none is made up for you. Type your own below; the English definitions may help."
        />
        {result.phonetic ? (
          <AppText variant="caption" color={colors.inkMuted}>
            Pronunciation: {result.phonetic}
          </AppText>
        ) : null}
        <Definitions items={result.definitions} />
      </View>
    );
  }

  return (
    <View style={styles.card} testID="lookup-found">
      <View style={styles.cardHeader}>
        <AppText variant="label">Pick one or more meanings</AppText>
        {result.phonetic ? (
          <AppText variant="caption" color={colors.inkMuted}>
            {result.phonetic}
          </AppText>
        ) : null}
      </View>
      <View style={styles.suggestions}>
        {result.meanings.map(meaning => (
          <Suggestion
            key={meaning.text}
            meaning={meaning}
            picked={isPicked(meaning)}
            state={stateOf(meaning)}
            onToggle={() => onToggleMeaning(meaning)}
          />
        ))}
      </View>
      <AppText variant="caption" color={colors.inkMuted}>
        Suggestions come from Wiktionary via Free Dictionary API and may not be exact. Check before
        saving — you can edit each picked meaning below.
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  loading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  card: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radii.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  suggestions: {
    gap: spacing.xs,
  },
  suggestion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 48,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.line,
  },
  suggestionPicked: {
    borderColor: colors.brand,
    backgroundColor: colors.brandSoft,
  },
  suggestionSaved: {
    opacity: 0.7,
  },
  suggestionTexts: {
    flex: 1,
  },
  definitions: {
    gap: spacing.xs,
  },
  retry: {
    alignSelf: 'flex-start',
    paddingHorizontal: 0,
    minHeight: 40,
  },
});
