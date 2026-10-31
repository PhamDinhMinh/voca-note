import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ChevronDown, ChevronUp, X } from 'lucide-react-native';
import { colors, radii, spacing } from '../../../app/theme/tokens';
import type { PartOfSpeech } from '../../../domain/vocabulary/partOfSpeech';
import { partOfSpeechLabel } from '../../../domain/vocabulary/partOfSpeech';
import { AppText } from '../../../shared/components/AppText';
import { Banner } from '../../../shared/components/Banner';
import { Button } from '../../../shared/components/Button';
import { IconButton } from '../../../shared/components/IconButton';
import { PressableScale } from '../../../shared/components/PressableScale';
import { TextField } from '../../../shared/components/TextField';
import { PartOfSpeechPicker } from './PartOfSpeechPicker';

/** What the last save check said about this meaning; see AddWordScreen. */
export type DraftIssue =
  | { kind: 'error'; message: string }
  /** Informational; does not stop saving. */
  | { kind: 'notice'; message: string }
  | { kind: 'choose_classify'; title: string; message: string }
  | { kind: 'choose_separate'; title: string; message: string };

export interface MeaningDraftCardProps {
  index: number;
  /** "From the dictionary" or "Your own". */
  sourceLabel: string;
  text: string;
  partOfSpeech: PartOfSpeech | null;
  issue: DraftIssue | null;
  /** Hidden when this is the only meaning. */
  onRemove?: () => void;
  onChangeText: (text: string) => void;
  onChangePartOfSpeech: (value: PartOfSpeech | null) => void;
  /** Answers a choose_* issue. */
  onResolve: (resolution: 'classify_existing' | 'separate') => void;
  onSubmitEditing?: () => void;
  /** Prefix of every test ID, so several words' cards can share a screen. */
  testIDPrefix?: string;
}

/** One meaning to be saved: editable text and an optional word class. */
export function MeaningDraftCard({
  index,
  sourceLabel,
  text,
  partOfSpeech,
  issue,
  onRemove,
  onChangeText,
  onChangePartOfSpeech,
  onResolve,
  onSubmitEditing,
  testIDPrefix = 'meaning',
}: MeaningDraftCardProps) {
  const id = (suffix: string) => `${testIDPrefix}${suffix}`;
  // The ten word classes take several rows on a small phone; show them on demand.
  const [picking, setPicking] = useState(false);
  const Chevron = picking ? ChevronUp : ChevronDown;

  return (
    <View style={styles.card} testID={id(`-${index}`)}>
      <View style={styles.header}>
        <AppText variant="label" color={colors.inkMuted} style={styles.title}>
          Vietnamese meaning {index + 1} · {sourceLabel}
        </AppText>
        {onRemove ? (
          <IconButton
            icon={X}
            label={`Remove meaning ${index + 1}`}
            onPress={onRemove}
            testID={id(`-remove-${index}`)}
          />
        ) : null}
      </View>
      <TextField
        placeholder="e.g. kiên cường"
        accessibilityLabel={`Vietnamese meaning ${index + 1}`}
        value={text}
        onChangeText={onChangeText}
        error={issue?.kind === 'error' ? issue.message : null}
        maxLength={200}
        returnKeyType="done"
        onSubmitEditing={onSubmitEditing}
        testID={id(`-input-${index}`)}
      />
      <PressableScale
        accessibilityRole="button"
        accessibilityState={{ expanded: picking }}
        accessibilityLabel={`Part of speech: ${partOfSpeechLabel(partOfSpeech)}`}
        accessibilityHint="Shows the word classes to choose from"
        onPress={() => setPicking(p => !p)}
        style={styles.posToggle}
        testID={id(`-pos-${index}`)}
      >
        <AppText variant="caption" color={colors.inkMuted}>
          Part of speech:
        </AppText>
        <AppText
          variant="label"
          color={partOfSpeech ? colors.brand : colors.inkMuted}
          testID={id(`-pos-value-${index}`)}
        >
          {partOfSpeechLabel(partOfSpeech)}
        </AppText>
        <Chevron size={18} color={colors.inkMuted} />
      </PressableScale>
      {picking ? (
        <PartOfSpeechPicker
          value={partOfSpeech}
          onChange={onChangePartOfSpeech}
          testIDPrefix={id(`-${index}-pos`)}
          showLabel={false}
        />
      ) : null}
      {issue?.kind === 'notice' ? (
        <Banner tone="info" message={issue.message} testID={id(`-notice-${index}`)} />
      ) : null}
      {issue && (issue.kind === 'choose_classify' || issue.kind === 'choose_separate') ? (
        <Banner
          tone="info"
          testID={id(`-issue-${index}`)}
          title={issue.title}
          message={issue.message}
          action={
            <View style={styles.actions}>
              {issue.kind === 'choose_classify' ? (
                <Button
                  label={`Mark it as ${partOfSpeech}`}
                  variant="ghost"
                  compact
                  style={styles.inlineAction}
                  onPress={() => onResolve('classify_existing')}
                  testID={id(`-classify-${index}`)}
                />
              ) : null}
              <Button
                label={issue.kind === 'choose_classify' ? 'Save as a separate entry' : 'Save anyway'}
                variant="ghost"
                compact
                style={styles.inlineAction}
                onPress={() => onResolve('separate')}
                testID={id(`-separate-${index}`)}
              />
            </View>
          }
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  title: {
    flex: 1,
  },
  posToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.xs,
    minHeight: 44,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: spacing.lg,
  },
  inlineAction: {
    alignSelf: 'flex-start',
    paddingHorizontal: 0,
    minHeight: 40,
    marginTop: spacing.xs,
  },
});
