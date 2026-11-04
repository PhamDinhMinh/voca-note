import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, View } from 'react-native';
import { Check, ListChecks, Search, SearchX, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { RootScreenProps } from '../../../app/navigation/types';
import { useServices } from '../../../app/services';
import { colors, radii, spacing } from '../../../app/theme/tokens';
import { partOfSpeechLabel } from '../../../domain/vocabulary/partOfSpeech';
import { filterVocabulary } from '../../../domain/vocabulary/search';
import type { Vocabulary } from '../../../domain/vocabulary/types';
import { AppText } from '../../../shared/components/AppText';
import { Banner } from '../../../shared/components/Banner';
import { Button } from '../../../shared/components/Button';
import { EmptyState } from '../../../shared/components/EmptyState';
import { IconButton } from '../../../shared/components/IconButton';
import { PressableScale } from '../../../shared/components/PressableScale';
import { Screen } from '../../../shared/components/Screen';
import { ScreenHeader } from '../../../shared/components/ScreenHeader';
import { TextField } from '../../../shared/components/TextField';

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; words: Vocabulary[] }
  | { status: 'error' };

const wordCount = (n: number) => (n === 1 ? '1 word' : `${n} words`);

interface PickRowProps {
  item: Vocabulary;
  checked: boolean;
  onToggle: (id: string) => void;
}

const PickRow = React.memo(function PickRowItem({ item, checked, onToggle }: PickRowProps) {
  return (
    <PressableScale
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={`${item.word}, ${partOfSpeechLabel(item.partOfSpeech)}, ${item.meaning}`}
      onPress={() => onToggle(item.id)}
      pressedScale={0.98}
      style={[styles.row, checked && styles.rowChecked]}
      testID={`pick-${item.id}`}
    >
      <View style={[styles.box, checked && styles.boxChecked]}>
        {checked ? <Check size={16} color={colors.white} strokeWidth={3} /> : null}
      </View>
      <View style={styles.texts}>
        <AppText variant="bodyStrong" numberOfLines={1}>
          {item.word}
        </AppText>
        <AppText variant="caption" color={item.partOfSpeech ? colors.brand : colors.inkFaint}>
          {partOfSpeechLabel(item.partOfSpeech)}
        </AppText>
        <AppText color={colors.inkMuted} numberOfLines={2}>
          {item.meaning}
        </AppText>
      </View>
    </PressableScale>
  );
});

/** Lets the player tick the words a quiz asks about; Done hands them to QuizSetup. */
export function QuizWordPickerScreen({ navigation, route }: RootScreenProps<'QuizWordPicker'>) {
  const { vocabulary } = useServices();
  const insets = useSafeAreaInsets();
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [selected, setSelected] = useState<ReadonlySet<string>>(
    () => new Set(route.params.selectedIds),
  );
  const [query, setQuery] = useState('');

  useEffect(() => {
    let active = true;
    vocabulary
      .list()
      .then(words => {
        if (!active) {
          return;
        }
        setState({ status: 'ready', words });
        // Forget picks of words deleted since.
        const present = new Set(words.map(w => w.id));
        setSelected(current => new Set([...current].filter(id => present.has(id))));
      })
      .catch(() => active && setState({ status: 'error' }));
    return () => {
      active = false;
    };
  }, [vocabulary]);

  const words = useMemo(() => (state.status === 'ready' ? state.words : []), [state]);
  const visible = useMemo(() => filterVocabulary(words, query), [words, query]);
  const searching = query.trim() !== '';
  const visibleSelected = useMemo(
    () => visible.filter(w => selected.has(w.id)).length,
    [visible, selected],
  );

  const toggle = useCallback((id: string) => {
    setSelected(current => {
      const next = new Set(current);
      if (!next.delete(id)) {
        next.add(id);
      }
      return next;
    });
  }, []);

  // Both act on the words shown, so a search narrows what they change.
  const selectShown = () =>
    setSelected(current => new Set([...current, ...visible.map(w => w.id)]));
  const clearShown = () => {
    const shown = new Set(visible.map(w => w.id));
    setSelected(current => new Set([...current].filter(id => !shown.has(id))));
  };

  const done = () =>
    navigation.popTo('QuizSetup', { chosenWordIds: [...selected] }, { merge: true });

  const renderEmpty = () => {
    if (state.status === 'loading') {
      return <ActivityIndicator color={colors.brand} style={styles.loading} />;
    }
    if (state.status === 'error') {
      return (
        <Banner tone="error" title="Couldn't load your words" message="Please go back and try again." />
      );
    }
    return words.length === 0 ? (
      <EmptyState
        icon={ListChecks}
        title="No words yet"
        message="Add words to your library, then pick the ones to practise."
        testID="pick-empty"
      />
    ) : (
      <EmptyState
        icon={SearchX}
        title="No matches"
        message={`Nothing in your library matches "${query.trim()}".`}
        testID="pick-no-matches"
      />
    );
  };

  return (
    <Screen edges={['top', 'left', 'right']} testID="quiz-word-picker">
      <ScreenHeader
        title="Choose words"
        subtitle={`${selected.size} of ${wordCount(words.length)} selected`}
        onBack={() => navigation.goBack()}
      />
      <View style={styles.tools}>
        <TextField
          icon={Search}
          placeholder="Search words or meanings"
          accessibilityLabel="Search words or meanings"
          value={query}
          onChangeText={setQuery}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          testID="pick-search"
          trailing={
            searching ? (
              <IconButton icon={X} label="Clear search" onPress={() => setQuery('')} />
            ) : null
          }
        />
        <View style={styles.bulk}>
          <Button
            label="Select all"
            variant="secondary"
            compact
            disabled={visible.length === 0 || visibleSelected === visible.length}
            onPress={selectShown}
            style={styles.flex}
            testID="pick-select-all"
          />
          <Button
            label="Deselect all"
            variant="ghost"
            compact
            disabled={visibleSelected === 0}
            onPress={clearShown}
            style={styles.flex}
            testID="pick-clear-all"
          />
        </View>
        {searching && visible.length > 0 ? (
          <AppText variant="caption" color={colors.inkMuted} testID="pick-scope">
            {visibleSelected} of the {wordCount(visible.length)} shown are selected. Select all and
            Deselect all change only these.
          </AppText>
        ) : null}
      </View>
      <FlatList
        data={visible}
        keyExtractor={item => item.id}
        renderItem={({ item }) => (
          <PickRow item={item} checked={selected.has(item.id)} onToggle={toggle} />
        )}
        extraData={selected}
        ListEmptyComponent={renderEmpty}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        testID="pick-list"
      />
      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, spacing.lg) }]}>
        <Button
          label={selected.size > 0 ? `Use ${wordCount(selected.size)}` : 'Done'}
          icon={Check}
          disabled={state.status !== 'ready'}
          onPress={done}
          testID="pick-done"
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  tools: {
    gap: spacing.sm,
    paddingBottom: spacing.md,
  },
  bulk: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  flex: {
    flex: 1,
  },
  list: {
    gap: spacing.sm,
    paddingBottom: spacing.xl,
    flexGrow: 1,
  },
  loading: {
    marginTop: spacing.xxl,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1.5,
    borderColor: colors.line,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  rowChecked: {
    borderColor: colors.brand,
    backgroundColor: colors.brandSoft,
  },
  box: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: colors.inkFaint,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  boxChecked: {
    borderColor: colors.brand,
    backgroundColor: colors.brand,
  },
  texts: {
    flex: 1,
    gap: spacing.xxs,
  },
  footer: {
    paddingTop: spacing.md,
  },
});
