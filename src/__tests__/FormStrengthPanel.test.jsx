// @vitest-environment jsdom
import React, { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import FormStrengthPanel from '../views/study/FormStrengthPanel.jsx';
import { ALL_CARD_TYPES } from '../data/conjugationTypes.js';
import { buildFormStrengthRows } from '../utils/formStrength.js';
import {
  defaultPracticeSelection,
  practiceSelectionForTypeIds,
  setPracticeFilterSelection,
  togglePracticeTypeSelection,
} from '../utils/practiceSelection.js';

afterEach(cleanup);

const rows = [
  { typeId: 'plain-past', label: 'Plain Past', score: 50, attempted: 0, statusLabel: 'New' },
  {
    typeId: 'plain-negative',
    label: 'Plain Negative',
    score: 32,
    attempted: 1,
    statusLabel: 'First attempt',
  },
  { typeId: 'te-form', label: 'Te-form', score: 61, attempted: 2, statusLabel: 'Early estimate' },
];

const catalogRows = buildFormStrengthRows();

function LiveFormList({ initial = defaultPracticeSelection() }) {
  const [selection, setSelection] = useState(initial);
  return (
    <FormStrengthPanel
      rows={catalogRows}
      selection={selection}
      onToggleType={(id) => setSelection((current) => togglePracticeTypeSelection(current, id))}
    />
  );
}

describe('FormStrengthPanel', () => {
  it('names each exact-form meter and labels sparse evidence honestly', () => {
    render(<FormStrengthPanel rows={rows} currentTypeId="plain-negative" />);
    expect(
      screen.getAllByRole('meter').map((meter) => meter.getAttribute('aria-valuenow')),
    ).toEqual(['50', '32', '61']);
    expect(
      screen.getByRole('meter', { name: 'Plain Past' }).getAttribute('aria-valuetext'),
    ).toContain('New');
    expect(screen.getByRole('meter', { name: 'Te-form' }).getAttribute('aria-valuetext')).toContain(
      'Early estimate',
    );
    expect(screen.getByText('Now').closest('[data-form-type]').getAttribute('data-form-type')).toBe(
      'plain-negative',
    );
    expect(screen.getByRole('status', { name: 'Strength update' }).textContent).toBe('');
  });

  it('shows the graded delta without reordering meters or moving the rail', () => {
    const { rerender } = render(<FormStrengthPanel rows={rows} currentTypeId="plain-negative" />);
    const list = screen.getByRole('group', { name: 'Practice forms' });
    list.scrollTop = 72;
    const updated = rows.map((row) =>
      row.typeId === 'plain-negative' ? { ...row, score: 48.2, attempted: 2 } : row,
    );
    rerender(
      <FormStrengthPanel
        rows={updated}
        currentTypeId="plain-negative"
        feedback={{ typeId: 'plain-negative', beforeScore: 32, afterScore: 48.2 }}
      />,
    );
    expect(list.scrollTop).toBe(72);
    expect(screen.getByText('+16.2')).toBeTruthy();
    expect(screen.getByRole('status', { name: 'Strength update' }).textContent).toBe(
      'Plain Negative strength increased to 48 out of 100.',
    );
    expect(
      [...list.querySelectorAll('[data-form-type]')].map((item) => item.dataset.formType),
    ).toEqual(rows.map((row) => row.typeId));
  });

  it('moves the Now marker without changing checked forms or moving the list', () => {
    const { rerender } = render(<FormStrengthPanel rows={rows} currentTypeId="plain-past" />);
    const list = screen.getByRole('group', { name: 'Practice forms' });
    list.scrollTop = 72;
    rerender(<FormStrengthPanel rows={rows} currentTypeId="te-form" />);
    expect(list.scrollTop).toBe(72);
    const current = screen.getByRole('checkbox', { name: 'Te-form' });
    expect(current.closest('[aria-current="true"]')).not.toBeNull();
    expect(current.checked).toBe(false);
  });

  it('offers every exact form and searches names, meanings, and Japanese examples without editing', () => {
    render(<LiveFormList />);
    expect(screen.getAllByRole('checkbox')).toHaveLength(ALL_CARD_TYPES.length);
    expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(8);
    const search = screen.getByRole('searchbox', { name: 'Find a form' });
    for (const query of ['CAN', 'potential', '書ける', 'かける']) {
      fireEvent.change(search, { target: { value: query } });
      expect(screen.getByRole('checkbox', { name: 'Potential', exact: true }).checked).toBe(false);
    }
    fireEvent.change(search, { target: { value: 'no-such-form' } });
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(screen.getByText(/No forms found/)).toBeTruthy();
    fireEvent.change(search, { target: { value: '' } });
    expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(8);
  });

  it('keeps an unchecked form visible and keeps the final checked form selected', () => {
    render(<LiveFormList initial={practiceSelectionForTypeIds(['potential', 'te-form'])} />);
    const potential = screen.getByRole('checkbox', { name: 'Potential', exact: true });
    const teForm = screen.getByRole('checkbox', { name: 'Te-form', exact: true });
    fireEvent.click(potential.closest('label'));
    expect(potential.checked).toBe(false);
    fireEvent.click(teForm);
    expect(teForm.checked).toBe(true);
    expect(screen.getByText('1 selected', { exact: true })).toBeTruthy();
  });

  it('shows effective forms from an existing filtered selection and clears filters on edit', () => {
    render(
      <LiveFormList
        initial={setPracticeFilterSelection(defaultPracticeSelection(), 'time', 'past')}
      />,
    );
    const plainPresent = screen.getByRole('checkbox', { name: 'Plain Present', exact: true });
    expect(plainPresent.checked).toBe(false);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Te-form', exact: true }));
    expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(5);
    expect(plainPresent.checked).toBe(false);
  });
});
