import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { QuizAnswer, QuizMode, QuizResult } from '../../domain/quiz/types';

export type RootStackParamList = {
  Library: undefined;
  AddWord: undefined;
  EditWord: { wordId: string };
  QuizSetup: undefined;
  QuizPlay: { mode: QuizMode };
  QuizResults: { result: QuizResult; saved: boolean };
  Review: { answers: QuizAnswer[] };
};

export type RootScreenProps<T extends keyof RootStackParamList> = NativeStackScreenProps<
  RootStackParamList,
  T
>;
