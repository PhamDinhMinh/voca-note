import React from 'react';
import { render, screen } from '@testing-library/react-native';
import App from '../src/app/App';

test('renders the library as the home screen', async () => {
  await render(<App />);
  expect(await screen.findByText('VocaNote')).toBeTruthy();
});
