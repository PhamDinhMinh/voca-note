import React from 'react';
import { NavigationContainer, DefaultTheme, Theme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { colors } from '../theme/tokens';
import type { RootStackParamList } from './types';
import { LibraryScreen } from '../../features/vocabulary/screens/LibraryScreen';
import { AddWordScreen } from '../../features/vocabulary/screens/AddWordScreen';
import { EditWordScreen } from '../../features/vocabulary/screens/EditWordScreen';
import { QuizSetupScreen } from '../../features/quiz/screens/QuizSetupScreen';
import { QuizWordPickerScreen } from '../../features/quiz/screens/QuizWordPickerScreen';
import { QuizPlayScreen } from '../../features/quiz/screens/QuizPlayScreen';
import { QuizResultsScreen } from '../../features/results/screens/QuizResultsScreen';
import { ReviewScreen } from '../../features/results/screens/ReviewScreen';
import { BackupScreen } from '../../features/backup/screens/BackupScreen';

const Stack = createNativeStackNavigator<RootStackParamList>();

const navigationTheme: Theme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    primary: colors.brand,
    background: colors.paper,
    card: colors.paper,
    text: colors.ink,
    border: colors.line,
  },
};

export function RootNavigator() {
  return (
    <NavigationContainer theme={navigationTheme}>
      <Stack.Navigator
        initialRouteName="Library"
        screenOptions={{
          headerShown: false,
          orientation: 'portrait_up',
          contentStyle: { backgroundColor: colors.paper },
        }}
      >
        <Stack.Screen name="Library" component={LibraryScreen} />
        <Stack.Screen name="AddWord" component={AddWordScreen} />
        <Stack.Screen name="EditWord" component={EditWordScreen} />
        <Stack.Screen name="QuizSetup" component={QuizSetupScreen} />
        <Stack.Screen name="QuizWordPicker" component={QuizWordPickerScreen} />
        <Stack.Screen
          name="QuizPlay"
          component={QuizPlayScreen}
          options={{
            gestureEnabled: false,
            animation: 'fade',
            contentStyle: { backgroundColor: colors.stage },
          }}
        />
        <Stack.Screen
          name="QuizResults"
          component={QuizResultsScreen}
          options={{ gestureEnabled: false, animation: 'fade' }}
        />
        <Stack.Screen name="Review" component={ReviewScreen} />
        <Stack.Screen name="Backup" component={BackupScreen} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
