import React from 'react';
import { render, screen } from '@testing-library/react-native';
import App from '../src/app/App';
import { createTestServices } from '../src/test-utils/testServices';

test('renders the library as the home screen', async () => {
  const services = await createTestServices();
  await render(<App createServices={async () => services} />);
  expect(await screen.findByText('Voca')).toBeTruthy();
  expect(screen.getByTestId('library-screen')).toBeTruthy();
});
