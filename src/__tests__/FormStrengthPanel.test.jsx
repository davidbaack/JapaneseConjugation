// @vitest-environment jsdom
import React, { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import FormStrengthPanel from '../views/study/FormStrengthPanel.jsx';
import { buildCategoryStrengthRows, buildFormStrengthRows } from '../utils/formStrength.js';
import {
  defaultPracticeSelection,
  togglePracticeCategorySelection,
} from '../utils/practiceSelection.js';

afterEach(cleanup);

const rows = buildCategoryStrengthRows(buildFormStrengthRows());
function Chooser() {
  const [selection, setSelection] = useState(defaultPracticeSelection);
  return (
    <FormStrengthPanel
      rows={rows}
      selection={selection}
      onToggleCategory={(id) =>
        setSelection((current) => togglePracticeCategorySelection(current, id))
      }
    />
  );
}

describe('Form strength categories', () => {
  it('shows a meter and checkbox for each of the nine categories', () => {
    render(<Chooser />);
    expect(screen.getAllByRole('meter')).toHaveLength(9);
    expect(screen.getAllByRole('checkbox')).toHaveLength(9);
    expect(screen.getAllByRole('checkbox', { checked: true })).toEqual([
      screen.getByRole('checkbox', { name: 'Verb basics' }),
    ]);
    expect(
      screen.getByRole('meter', { name: 'Connecting forms' }).getAttribute('aria-valuetext'),
    ).toBe('50 out of 100, New');
  });

  it('keeps the final category selected', () => {
    render(<Chooser />);
    const basics = screen.getByRole('checkbox', { name: 'Verb basics' });
    const potential = screen.getByRole('checkbox', { name: 'Potential' });
    fireEvent.click(potential);
    fireEvent.click(basics);
    expect(basics.checked).toBe(false);
    fireEvent.click(potential);
    expect(potential.checked).toBe(true);
    expect(screen.getByText('1 selected')).toBeTruthy();
  });

  it('announces a category strength change and keeps meter order and scroll position', () => {
    const { rerender } = render(<FormStrengthPanel rows={rows} currentCategoryId="potential" />);
    const list = screen.getByRole('group', { name: 'Practice categories' });
    list.scrollTop = 72;
    const updated = rows.map((row) =>
      row.categoryId === 'potential'
        ? { ...row, score: 68, attempted: 1, statusLabel: 'First attempt' }
        : row,
    );
    rerender(
      <FormStrengthPanel
        rows={updated}
        currentCategoryId="potential"
        feedback={{ categoryId: 'potential', beforeScore: 50, afterScore: 68 }}
      />,
    );
    expect(list.scrollTop).toBe(72);
    expect(
      screen.getByText('Now').closest('[data-practice-category]').dataset.practiceCategory,
    ).toBe('potential');
    expect(screen.getByText('+18')).toBeTruthy();
    expect(screen.getByRole('status', { name: 'Strength update' }).textContent).toBe(
      'Potential strength increased to 68 out of 100.',
    );
    expect(
      [...list.querySelectorAll('[data-practice-category]')].map(
        (row) => row.dataset.practiceCategory,
      ),
    ).toEqual(rows.map((row) => row.categoryId));
  });
});
