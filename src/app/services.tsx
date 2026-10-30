import React, { createContext, useContext } from 'react';
import type { VocabularyRepository } from '../data/repositories/VocabularyRepository';
import type { QuizHistoryRepository } from '../data/repositories/QuizHistoryRepository';
import type { DictionaryClient } from '../data/dictionary/types';
import type { BackupService } from '../data/sync/CloudBackup';

/** Everything screens need from the outside world, injected for testability. */
export interface AppServices {
  vocabulary: VocabularyRepository;
  quizHistory: QuizHistoryRepository;
  dictionary: DictionaryClient;
  /** Cloud backup, or null when no Supabase project is configured. */
  backup: BackupService | null;
}

const ServicesContext = createContext<AppServices | null>(null);

export function ServicesProvider({
  services,
  children,
}: {
  services: AppServices;
  children: React.ReactNode;
}) {
  return <ServicesContext.Provider value={services}>{children}</ServicesContext.Provider>;
}

export function useServices(): AppServices {
  const services = useContext(ServicesContext);
  if (!services) {
    throw new Error('useServices must be used inside ServicesProvider');
  }
  return services;
}
