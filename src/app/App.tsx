import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { DatabaseZap } from 'lucide-react-native';
import { RootNavigator } from './navigation/RootNavigator';
import { AppServices, ServicesProvider } from './services';
import { colors, spacing } from './theme/tokens';
import { openAppDatabase } from '../data/database/opSqliteDatabase';
import { SqliteVocabularyRepository } from '../data/repositories/VocabularyRepository';
import { SqliteQuizHistoryRepository } from '../data/repositories/QuizHistoryRepository';
import { FreeDictionaryClient } from '../data/dictionary/freeDictionaryClient';
import { AppText } from '../shared/components/AppText';
import { Button } from '../shared/components/Button';
import { EmptyState } from '../shared/components/EmptyState';

async function createDefaultServices(): Promise<AppServices> {
  const db = await openAppDatabase();
  return {
    vocabulary: new SqliteVocabularyRepository(db),
    quizHistory: new SqliteQuizHistoryRepository(db),
    dictionary: new FreeDictionaryClient(),
  };
}

export interface AppProps {
  /** Overrides the on-device services (used by tests). */
  createServices?: () => Promise<AppServices>;
}

type BootState =
  | { status: 'loading' }
  | { status: 'ready'; services: AppServices }
  | { status: 'error'; message: string };

export default function App({ createServices = createDefaultServices }: AppProps) {
  const [state, setState] = useState<BootState>({ status: 'loading' });

  const boot = useCallback(() => {
    setState({ status: 'loading' });
    createServices()
      .then(services => setState({ status: 'ready', services }))
      .catch((error: unknown) =>
        setState({ status: 'error', message: String((error as Error)?.message ?? error) }),
      );
  }, [createServices]);

  useEffect(boot, [boot]);

  return (
    <SafeAreaProvider>
      {state.status === 'ready' ? (
        <ServicesProvider services={state.services}>
          <RootNavigator />
        </ServicesProvider>
      ) : state.status === 'loading' ? (
        <View style={styles.center} testID="app-loading">
          <ActivityIndicator size="large" color={colors.brand} />
          <AppText color={colors.inkMuted}>Opening your notebook…</AppText>
        </View>
      ) : (
        <View style={styles.center} testID="app-error">
          <EmptyState
            icon={DatabaseZap}
            title="Couldn't open your notebook"
            message={`Your words are stored on this device, but the database failed to open. ${state.message}`}
            action={<Button label="Try again" onPress={boot} />}
          />
        </View>
      )}
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.lg,
    padding: spacing.xl,
    backgroundColor: colors.paper,
  },
});
