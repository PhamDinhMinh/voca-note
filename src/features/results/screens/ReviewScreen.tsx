import React from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { Clock3, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { RootScreenProps } from '../../../app/navigation/types';
import { colors, radii, spacing } from '../../../app/theme/tokens';
import type { QuizAnswer } from '../../../domain/quiz/types';
import { AppText } from '../../../shared/components/AppText';
import { Button } from '../../../shared/components/Button';
import { Screen } from '../../../shared/components/Screen';
import { ScreenHeader } from '../../../shared/components/ScreenHeader';
import { wordPair } from '../resultSummary';

function ReviewCard({ answer }: { answer: QuizAnswer }) {
  const pair = wordPair(answer);
  return (
    <View style={styles.card} testID={`review-${pair.word}`}>
      <View style={styles.pair}>
        <AppText variant="heading">{pair.word}</AppText>
        <AppText color={colors.inkMuted}>{pair.meaning}</AppText>
      </View>
      <View style={styles.line}>
        {answer.outcome === 'timeout' ? (
          <>
            <Clock3 size={16} color={colors.warning} strokeWidth={3} />
            <AppText variant="caption" color={colors.warning} style={styles.flex}>
              Time ran out
            </AppText>
          </>
        ) : (
          <>
            <X size={16} color={colors.danger} strokeWidth={3} />
            <AppText variant="caption" color={colors.ink} style={styles.flex}>
              You chose: <AppText variant="caption" color={colors.danger}>{answer.selectedAnswer}</AppText>
            </AppText>
          </>
        )}
      </View>
    </View>
  );
}

export function ReviewScreen({ navigation, route }: RootScreenProps<'Review'>) {
  const { answers } = route.params;
  const insets = useSafeAreaInsets();
  const count = answers.length;
  return (
    <Screen edges={['top', 'left', 'right']} testID="review-screen">
      <ScreenHeader
        title="Review"
        subtitle={count === 1 ? '1 word to practise' : `${count} words to practise`}
        onBack={() => navigation.goBack()}
      />
      <FlatList
        data={answers}
        keyExtractor={item => item.questionId}
        renderItem={({ item }) => <ReviewCard answer={item} />}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
      />
      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, spacing.lg) }]}>
        <Button label="Back to results" variant="secondary" onPress={() => navigation.goBack()} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: {
    gap: spacing.md,
    paddingBottom: spacing.xl,
  },
  card: {
    gap: spacing.sm,
    padding: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.line,
  },
  pair: {
    gap: spacing.xxs,
    paddingBottom: spacing.xs,
  },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  flex: {
    flex: 1,
  },
  footer: {
    paddingTop: spacing.md,
  },
});
