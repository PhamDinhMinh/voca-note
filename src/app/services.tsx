import React, { createContext, useContext } from 'react';
import type { VocabularyRepository } from '../data/repositories/VocabularyRepository';
import type { QuizHistoryRepository } from '../data/repositories/QuizHistoryRepository';
import type { DictionaryClient } from '../data/dictionary/types';

/** Everything screens need from the outside world, injected for testability. */
export interface AppServices {
  vocabulary: VocabularyRepository;
  quizHistory: QuizHistoryRepository;
  dictionary: DictionaryClient;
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
