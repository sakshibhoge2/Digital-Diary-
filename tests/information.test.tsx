import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { InformationPage, NotFoundPage } from '../src/information/InformationPage';
import { informationLinks } from '../src/information/links';

afterEach(cleanup);

it.each(informationLinks)('renders accessible information for $path', ({ path, title }) => {
  render(<MemoryRouter><InformationPage path={path} /></MemoryRouter>);
  expect(screen.getByRole('heading', { level: 1, name: title })).toBeTruthy();
  expect(screen.getByRole('navigation', { name: 'Information pages' }).querySelectorAll('a')).toHaveLength(4);
  expect(screen.getByRole('link', { name: '← Dear Diary home' }).getAttribute('href')).toBe('/');
});

it('offers a route home from an unknown page', () => {
  render(<MemoryRouter><NotFoundPage /></MemoryRouter>);
  expect(screen.getByRole('heading', { name: 'Page not found' })).toBeTruthy();
  expect(screen.getByRole('link', { name: '← Dear Diary home' }).getAttribute('href')).toBe('/');
});
