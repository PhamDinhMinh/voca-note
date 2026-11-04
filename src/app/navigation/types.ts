import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { QuizAnswer, QuizMode, QuizResult } from '../../domain/quiz/types';
import type { QuizSource } from '../../features/quiz/quizSource';

export type RootStackParamList = {
  Library: undefined;
  AddWord: undefined;
  EditWord: { wordId: string };
  /** `chosenWordIds` comes back from QuizWordPicker. */
  QuizSetup: { chosenWordIds?: string[] } | undefined;
  QuizWordPicker: { selectedIds: string[] };
  /**
   * `questionCount` is an upper bound; short notebooks get fewer questions.
   * `source` defaults to every word.
   */
  QuizPlay: { mode: QuizMode; questionCount: number; source?: QuizSource };
  /** `source` is what "Play again" replays. */
  QuizResults: { result: QuizResult; saved: boolean; source?: QuizSource };
  Review: { answers: QuizAnswer[] };
  Backup: undefined;
};

export type RootScreenProps<T extends keyof RootStackParamList> = NativeStackScreenProps<
  RootStackParamList,
  T
>;
