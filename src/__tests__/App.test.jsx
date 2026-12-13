// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../utils/supabase.js', () => ({
  getSupabaseClientState: () => ({
    configured: false,
    status: 'unconfigured',
    error: null,
    client: null,
  }),
  subscribeSupabaseClient: () => () => {},
  shouldRestoreSupabaseSession: () => false,
}));

import App from '../App.jsx';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.location.hash = '';
  window.Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function renderApp() {
  await act(async () => {
    render(<App />);
  });
  await screen.findByRole('textbox', { name: 'Answer' });
}

describe('App shell', () => {
  it('opens directly into Practice with nine category checkboxes', async () => {
    await renderApp();
    expect(screen.getByRole('tab', { name: 'Practice' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(screen.getAllByRole('checkbox', { checked: true })).toEqual([
      screen.getByRole('checkbox', { name: 'Verb basics' }),
    ]);
    expect(screen.queryByRole('button', { name: 'Choose forms' })).toBeNull();
    expect(screen.getAllByRole('checkbox')).toHaveLength(9);
    expect(screen.getByRole('group', { name: 'Practice categories' })).toBeTruthy();
    expect(screen.queryByRole('radiogroup', { name: 'Time' })).toBeNull();
    expect(screen.queryByText(/Mixed practice/)).toBeNull();
    expect(screen.queryByText('Practice run')).toBeNull();
  });

  it('adds one category without selecting other categories', async () => {
    await renderApp();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Potential', exact: true }));
    expect(await screen.findByText('Potential added to Practice.')).toBeTruthy();
    expect(screen.getByText('2 selected', { exact: true })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Te-form & requests' }).checked).toBe(false);
  });

  it('shows lifetime and trend-oriented Stats without review scheduling', async () => {
    await renderApp();
    fireEvent.click(screen.getByRole('tab', { name: 'Stats' }));

    expect(await screen.findByText('See what is getting easier.')).toBeTruthy();
    expect(screen.getByText('Accuracy over the last 14 days')).toBeTruthy();
    expect(screen.getByText('Lifetime strength by topic')).toBeTruthy();
    expect(screen.queryByText('Upcoming reviews')).toBeNull();
  });

  it('teaches Volitional and Wanting as separate lessons', async () => {
    await renderApp();
    fireEvent.click(screen.getByRole('tab', { name: 'Learn' }));

    await waitFor(() => expect(screen.getByText('Guided lesson tracks')).toBeTruthy());
    expect(screen.getAllByText('Volitional').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Wanting with 〜たい').length).toBeGreaterThan(0);
  });
});
