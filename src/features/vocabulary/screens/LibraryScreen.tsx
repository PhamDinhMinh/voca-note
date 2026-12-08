import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  FlatList,
  StyleSheet,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import {
  CloudCheck,
  CloudDownload,
  NotebookPen,
  Play,
  Plus,
  Search,
  SearchX,
  X,
} from 'lucide-react-native';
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
import { HomeWebView } from '../components/HomeWebView';
import { homeWebViewUrl } from '../../../app/webviewConfig';

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; words: Vocabulary[] }
  | { status: 'error' };

function BrandTitle({
  count,
  right,
}: {
  count: number | null;
  right?: React.ReactNode;
}) {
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
      {right}
    </View>
  );
}

export function LibraryScreen({ navigation }: RootScreenProps<'Library'>) {
  const { vocabulary, backup } = useServices();
  const insets = useSafeAreaInsets();
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [query, setQuery] = useState('');
  const [codeUnsaved, setCodeUnsaved] = useState(false);
  const [webExpanded, setWebExpanded] = useState(false);
  const toggleWebExpanded = useCallback(() => setWebExpanded(v => !v), []);

  // Android back leaves full screen before leaving the app.
  useEffect(() => {
    if (!webExpanded) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setWebExpanded(false);
      return true;
    });
    return () => sub.remove();
  }, [webExpanded]);

  const load = useCallback(() => {
    let active = true;
    vocabulary
      .list()
      .then(words => active && setState({ status: 'ready', words }))
      .catch(() => active && setState({ status: 'error' }));
    backup
      ?.getStatus()
      .then(
        status =>
          active &&
          setCodeUnsaved(!!status.recoveryCode && !status.recoveryCodeSaved),
      )
      // The reminder is optional; the library works without it.
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [vocabulary, backup]);
  const openBackup = useCallback(
    () => navigation.navigate('Backup'),
    [navigation],
  );

  useFocusEffect(load);
  // Words restored or pulled in the background show up without leaving the screen.
  useEffect(() => backup?.onDataChanged(() => load()), [backup, load]);

  const words = useMemo(
    () => (state.status === 'ready' ? state.words : []),
    [state],
  );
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
          action={
            <Button label="Try again" variant="ghost" compact onPress={load} />
          }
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
          action={
            backup ? (
              <Button
                label="Restore a backup"
                icon={CloudDownload}
                variant="ghost"
                compact
                onPress={openBackup}
                testID="library-restore"
              />
            ) : null
          }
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
      {webExpanded ? null : (
        <BrandTitle
          count={state.status === 'ready' ? words.length : null}
          right={
            backup ? (
              <IconButton
                icon={CloudCheck}
                label="Backup and restore"
                onPress={openBackup}
                testID="library-backup"
              />
            ) : null
          }
        />
      )}
      {homeWebViewUrl ? (
        <HomeWebView
          url={homeWebViewUrl}
          expanded={webExpanded}
          onToggleExpanded={toggleWebExpanded}
          bottomInset={insets.bottom}
        />
      ) : null}
      {codeUnsaved && words.length > 0 && !webExpanded ? (
        <View style={styles.reminder}>
          <Banner
            tone="info"
            title="Keep your words safe"
            message="Save your recovery code so you can bring this notebook back if you reinstall the app."
            action={
              <Button
                label="View recovery code"
                variant="ghost"
                compact
                onPress={openBackup}
                style={styles.inlineAction}
                testID="library-save-code"
              />
            }
            testID="library-code-reminder"
          />
        </View>
      ) : null}
      {words.length > 0 && !webExpanded ? (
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
                <IconButton
                  icon={X}
                  label="Clear search"
                  onPress={() => setQuery('')}
                />
              ) : null
            }
          />
        </View>
      ) : null}
      {webExpanded ? null : <View style={styles.body}>{renderBody()}</View>}
      {webExpanded ? null : (
        <View
          style={[
            styles.actions,
            { paddingBottom: Math.max(insets.bottom, spacing.lg) },
          ]}
        >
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
      )}
    </Screen>
  );
}

function Separator() {
  return <View style={styles.separator} />;
}

const styles = StyleSheet.create({
  brand: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingTop: spacing.lg,
    paddingBottom: spacing.lg,
  },
  reminder: {
    paddingBottom: spacing.md,
  },
  inlineAction: {
    alignSelf: 'flex-start',
    paddingHorizontal: 0,
    minHeight: 40,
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
