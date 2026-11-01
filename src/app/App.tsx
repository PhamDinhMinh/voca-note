import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, AppState, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { DatabaseZap } from 'lucide-react-native';
import { RootNavigator } from './navigation/RootNavigator';
import { AppServices, ServicesProvider } from './services';
import { isSyncConfigured, SUPABASE_ANON_KEY, SUPABASE_URL } from './syncConfig';
import { colors, spacing } from './theme/tokens';
import { openAppDatabase } from '../data/database/opSqliteDatabase';
import { SqliteVocabularyRepository } from '../data/repositories/VocabularyRepository';
import { SqliteQuizHistoryRepository } from '../data/repositories/QuizHistoryRepository';
import { FreeDictionaryClient } from '../data/dictionary/freeDictionaryClient';
import { runApprovedVocabularyImport } from '../data/import/importApprovedVocabulary';
import { CloudBackup } from '../data/sync/CloudBackup';
import { AuthSessionManager, SupabaseAuthClient } from '../data/sync/supabaseAuth';
import { SupabaseSyncApi } from '../data/sync/supabaseSyncApi';
import { SyncEngine } from '../data/sync/SyncEngine';
import { SyncMetaStore } from '../data/sync/syncMetaStore';
import { KeychainSecureStore } from '../data/sync/secureStore';
import { SyncScheduler } from '../data/sync/SyncScheduler';
import {
  SyncedQuizHistoryRepository,
  SyncedVocabularyRepository,
} from '../data/sync/syncedRepositories';
import { AppText } from '../shared/components/AppText';
import { Button } from '../shared/components/Button';
import { EmptyState } from '../shared/components/EmptyState';

function logSyncError(error: unknown) {
  if (__DEV__) {
    console.warn('[sync]', error);
  }
}

function logImportError(error: unknown) {
  if (__DEV__) {
    console.warn('[import]', error);
  }
}

async function createDefaultServices(): Promise<AppServices> {
  const db = await openAppDatabase();
  const local = {
    vocabulary: new SqliteVocabularyRepository(db),
    quizHistory: new SqliteQuizHistoryRepository(db),
    dictionary: new FreeDictionaryClient(),
    backup: null,
  };
  // Before the first backup, so the new words go up with it. A failure rolls
  // back its batch and is retried on the next launch.
  await runApprovedVocabularyImport(db, local.vocabulary).catch(logImportError);
  if (!isSyncConfigured) {
    return local;
  }

  const meta = new SyncMetaStore(db);
  const secure = new KeychainSecureStore();
  const sessions = new AuthSessionManager(
    secure,
    new SupabaseAuthClient({ url: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY }),
  );
  const api = new SupabaseSyncApi({
    url: SUPABASE_URL,
    anonKey: SUPABASE_ANON_KEY,
    getAccessToken: async () => (await sessions.getSession()).accessToken,
    refreshAccessToken: async rejected => (await sessions.refreshNow(rejected)).accessToken,
  });
  const backup = new CloudBackup(new SyncEngine(db, api), sessions, api, meta, secure);
  const scheduler = new SyncScheduler(backup, logSyncError);
  backup.attach(scheduler);

  // Offline launches must not wait for the network: sync in the background.
  scheduler.syncNow();
  AppState.addEventListener('change', state => {
    if (state === 'active') {
      scheduler.syncNow();
    }
  });

  const onWrite = () => scheduler.requestPush();
  return {
    ...local,
    vocabulary: new SyncedVocabularyRepository(local.vocabulary, onWrite),
    quizHistory: new SyncedQuizHistoryRepository(local.quizHistory, onWrite),
    backup,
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
