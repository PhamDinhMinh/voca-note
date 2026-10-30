import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { QuizAnswer, QuizMode, QuizResult } from '../../domain/quiz/types';

export type RootStackParamList = {
  Library: undefined;
  AddWord: undefined;
  EditWord: { wordId: string };
  QuizSetup: undefined;
  /** `questionCount` is an upper bound; short notebooks get fewer questions. */
  QuizPlay: { mode: QuizMode; questionCount: number };
  QuizResults: { result: QuizResult; saved: boolean };
  Review: { answers: QuizAnswer[] };
  Backup: undefined;
};

export type RootScreenProps<T extends keyof RootStackParamList> = NativeStackScreenProps<
  RootStackParamList,
  T
>;
