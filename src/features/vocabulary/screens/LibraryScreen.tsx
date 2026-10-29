import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { NotebookPen, Play, Plus, Search, SearchX, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { RootScreenProps } from '../../../app/navigation/types';
import { useServices } from '../../../app/services';
import { colors, spacing } from '../../../app/theme/tokens';
import type { Vocabulary } from '../../../domain/vocabulary/types';
import { filterVocabulary } from '../../../domain/vocabulary/search';
import { AppText } from '../../../shared/components/AppText';
import { Banner } from '../../../shared/components/Banner';
import { Button } from '../../../shared/components/Button';
import { EmptyState } from '../../../shared/components/EmptyState';
import { IconButton } from '../../../shared/components/IconButton';
import { Screen } from '../../../shared/components/Screen';
import { TextField } from '../../../shared/components/TextField';
import { WordRow } from '../components/WordRow';

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; words: Vocabulary[] }
  | { status: 'error' };

function BrandTitle({ count }: { count: number | null }) {
  return (
    <View style={styles.brand}>
      <View>
        <View style={styles.brandMark}>
          <AppText variant="display" accessibilityRole="header">
            Voca
          </AppText>
          <View>
            <View style={styles.brandHighlight} />
            <AppText variant="display">Note</AppText>
          </View>
        </View>
        <AppText variant="caption" color={colors.inkMuted}>
          {count === null
            ? 'Your personal word notebook'
            : count === 1
              ? '1 word in your notebook'
              : `${count} words in your notebook`}
        </AppText>
      </View>
    </View>
  );
}

export function LibraryScreen({ navigation }: RootScreenProps<'Library'>) {
  const { vocabulary } = useServices();
  const insets = useSafeAreaInsets();
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [query, setQuery] = useState('');

  const load = useCallback(() => {
    let active = true;
    vocabulary
      .list()
      .then(words => active && setState({ status: 'ready', words }))
      .catch(() => active && setState({ status: 'error' }));
    return () => {
      active = false;
    };
  }, [vocabulary]);

  useFocusEffect(load);

  const words = useMemo(() => (state.status === 'ready' ? state.words : []), [state]);
  const visible = useMemo(() => filterVocabulary(words, query), [words, query]);
  const openWord = useCallback(
    (item: Vocabulary) => navigation.navigate('EditWord', { wordId: item.id }),
    [navigation],
  );

  const renderBody = () => {
    if (state.status === 'loading') {
      return (
        <View style={styles.center} testID="library-loading">
          <ActivityIndicator size="large" color={colors.brand} />
        </View>
      );
    }
    if (state.status === 'error') {
      return (
        <Banner
          tone="error"
          title="Couldn't load your words"
          message="Something went wrong reading your notebook on this device."
          action={<Button label="Try again" variant="ghost" compact onPress={load} />}
          testID="library-error"
        />
      );
    }
    if (words.length === 0) {
      return (
        <EmptyState
          testID="library-empty"
          icon={NotebookPen}
          title="Your notebook is empty"
          message="Save unfamiliar English words with their Vietnamese meaning, then quiz yourself any time — even offline."
        />
      );
    }
    return (
      <FlatList
        data={visible}
        keyExtractor={item => item.id}
        renderItem={({ item }) => <WordRow item={item} onPress={openWord} />}
        ItemSeparatorComponent={Separator}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <EmptyState
            testID="library-no-results"
            icon={SearchX}
            title="No matches"
            message={`Nothing in your notebook matches “${query.trim()}”.`}
          />
        }
      />
    );
  };

  return (
    <Screen edges={['top', 'left', 'right']} testID="library-screen">
      <BrandTitle count={state.status === 'ready' ? words.length : null} />
      {words.length > 0 ? (
        <View style={styles.search}>
          <TextField
            icon={Search}
            placeholder="Search words or meanings"
            accessibilityLabel="Search words or meanings"
            value={query}
            onChangeText={setQuery}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            testID="library-search"
            trailing={
              query ? (
                <IconButton icon={X} label="Clear search" onPress={() => setQuery('')} />
              ) : null
            }
          />
        </View>
      ) : null}
      <View style={styles.body}>{renderBody()}</View>
      <View style={[styles.actions, { paddingBottom: Math.max(insets.bottom, spacing.lg) }]}>
        <Button
          label="Add word"
          icon={Plus}
          variant="secondary"
          onPress={() => navigation.navigate('AddWord')}
          style={styles.actionButton}
          testID="library-add"
        />
        <Button
          label="Play quiz"
          icon={Play}
          onPress={() => navigation.navigate('QuizSetup')}
          style={styles.actionButton}
          testID="library-quiz"
        />
      </View>
    </Screen>
  );
}

function Separator() {
  return <View style={styles.separator} />;
}

const styles = StyleSheet.create({
  brand: {
    paddingTop: spacing.lg,
    paddingBottom: spacing.lg,
  },
  brandMark: {
    flexDirection: 'row',
  },
  brandHighlight: {
    position: 'absolute',
    left: -2,
    right: -4,
    bottom: 6,
    height: 14,
    borderRadius: 4,
    backgroundColor: colors.highlight,
    transform: [{ rotate: '-1.5deg' }],
  },
  search: {
    paddingBottom: spacing.md,
  },
  body: {
    flex: 1,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: {
    paddingBottom: spacing.xl,
  },
  separator: {
    height: spacing.sm,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.md,
    paddingTop: spacing.md,
  },
  actionButton: {
    flex: 1,
  },
});
