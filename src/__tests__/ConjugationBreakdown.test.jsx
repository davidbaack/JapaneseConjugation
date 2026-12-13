// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ConjugationBreakdown } from '../components/ConjugationBreakdown.jsx';
import { getConjugationDebugInfo } from '../utils/conjugatorExplain.js';

afterEach(cleanup);

const KAKU = { dict: '書く', reading: 'かく', meaning: 'to write', group: 'godan' };
const IKU = { dict: '行く', reading: 'いく', meaning: 'to go', group: 'godan' };
const KAERU = { dict: '帰る', reading: 'かえる', meaning: 'to return home', group: 'godan' };
const TORU = { dict: '取る', reading: 'とる', meaning: 'to take', group: 'godan' };
const YOMU = { dict: '読む', reading: 'よむ', meaning: 'to read', group: 'godan' };
const TABERU = { dict: '食べる', reading: 'たべる', meaning: 'to eat', group: 'ichidan' };
const BENKYOU = { dict: '勉強する', reading: 'べんきょうする', meaning: 'to study', group: 'suru' };
const KURU = { dict: '来る', reading: 'くる', meaning: 'to come', group: 'kuru' };
const II = {
  dict: 'いい',
  reading: 'いい',
  meaning: 'good',
  group: 'i-adjective',
  irregular: true,
};
const TAKAI = {
  dict: '高い',
  reading: 'たかい',
  meaning: 'expensive / tall',
  group: 'i-adjective',
};
const SHIZUKA = { dict: '静か', reading: 'しずか', meaning: 'quiet', group: 'na-adjective' };
const GAKUSEI = { dict: '学生', reading: 'がくせい', meaning: 'student', group: 'noun' };

describe('ConjugationBreakdown', () => {
  it.each(['humble', 'humble-polite', 'honorific', 'honorific-polite'])(
    'renders %s as a special replacement without inventing a source row',
    (type) => {
      const { container } = render(
        <ConjugationBreakdown word={IKU} type={type} userAnswer="いきます" />,
      );
      const text = container.textContent;
      expect(text).toContain('godan');
      expect(text).toMatch(/special.*replacement/i);
      expect(text).toContain(type.startsWith('humble') ? 'まいる' : 'いらっしゃる');
      expect(text).not.toMatch(/uses the .* row for (humble|honorific)/);
      expect(text).not.toMatch(/い \+ まい|く -> ま \+|く -> ら \+ っしゃ/);
      expect(text).not.toContain('行らっしゃ');
      expect(screen.queryByText('Row visual')).toBeNull();
      expect(screen.queryByText('Sound-change visual')).toBeNull();
      expect(screen.queryByRole('tab', { name: 'ます form' })).toBeNull();
    },
  );

  it('keeps the special-target explanation visible when the short rule is promoted elsewhere', () => {
    const { container } = render(
      <ConjugationBreakdown word={IKU} type="humble-polite" suppressRuleSummary />,
    );
    expect(container.textContent).toMatch(/special.*replacement/i);
    expect(container.textContent).not.toContain('ま row');
  });

  it('renders a mobile-readable visual rule path and inferred wrong pattern', () => {
    const openLearn = vi.fn();
    render(
      <ConjugationBreakdown
        word={KAKU}
        type="te-form"
        userAnswer="かって"
        practicePrefs={{ displayScripts: { kanji: true, kana: true, romaji: true } }}
        onOpenLearn={openLearn}
      />,
    );

    expect(screen.getByText('Visual Rule Path')).toBeTruthy();
    expect(screen.getByText('1. What category is this and why?')).toBeTruthy();
    expect(screen.getByText('godan / u-verb')).toBeTruthy();
    expect(screen.getByText('It ends in く, a godan ending.')).toBeTruthy();
    expect(screen.getByText('2. Apply the rule')).toBeTruthy();
    expect(screen.queryByText('From dictionary/plain form')).toBeNull();
    expect(screen.queryByText('From polite/masu stem')).toBeNull();
    expect(screen.getByRole('tab', { name: 'Dictionary form', selected: true })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'ます form', selected: false })).toBeTruthy();
    expect(screen.getByText('か + いて = かいて')).toBeTruthy();
    expect(screen.getAllByText(/う\/つ\/る -> って/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/く -> いて/).length).toBeGreaterThan(0);
    expect(screen.getByText(/kaku -> kaite/)).toBeTruthy();
    expect(screen.getByText('Sound-change visual')).toBeTruthy();
    expect(
      screen.getByText(
        (_, node) => node?.textContent === 'Final く takes the いて sound-change ending.',
      ),
    ).toBeTruthy();
    expect(screen.queryByText('Row visual')).toBeNull();
    expect(screen.queryByText('Full godan row table')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'ます form' }));
    expect(screen.getByRole('tab', { name: 'ます form', selected: true })).toBeTruthy();
    expect(screen.getByText('書きます -> 書き -> 書いて')).toBeTruthy();
    expect(screen.getByText('ます stem final')).toBeTruthy();
    expect(screen.getAllByText('き').length).toBeGreaterThan(0);
    expect(screen.getAllByText('いて').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'See Learn table' }));
    expect(openLearn).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Pattern you used')).toBeTruthy();
    expect(screen.getByText('Pattern to use')).toBeTruthy();
  });

  it('explains a godan row-shift miss as the learner action versus the target action', () => {
    render(<ConjugationBreakdown word={YOMU} type="plain-negative" userAnswer="よむない" />);

    expect(screen.getByText('Pattern you used')).toBeTruthy();
    expect(screen.getByText('Kept dictionary ending む + ない')).toBeTruthy();
    expect(screen.getByText('Pattern to use')).toBeTruthy();
    expect(screen.getAllByText('む -> ま + ない').length).toBeGreaterThan(0);
    expect(screen.getByText(/change む to ま first, then add ない: よまない/)).toBeTruthy();
    expect(screen.getByText('Row visual')).toBeTruthy();
    expect(screen.getByText(/moves to the a-row/)).toBeTruthy();
    expect(screen.getByText('よ + ま + ない = よまない')).toBeTruthy();

    const inlineTable = screen.getByText('Full godan row table').closest('details');
    expect(inlineTable).toBeTruthy();
    expect(inlineTable.open).toBe(false);
    const rowMap = within(inlineTable).getByRole('table', { name: 'Godan row map' });
    expect(rowMap.parentElement.className).toContain('overflow-x-auto');
    expect(rowMap.className).toContain('min-w-[38rem]');
    expect(within(inlineTable).getByTestId('godan-row-む-a-row').getAttribute('aria-current')).toBe(
      'true',
    );

    fireEvent.click(inlineTable.querySelector('summary'));
    expect(inlineTable.open).toBe(true);
    expect(within(inlineTable).getByText('Hide')).toBeTruthy();
  });

  it('labels ichidan as ichidan / ru-verb and bridges ta-form from masu stem', () => {
    render(<ConjugationBreakdown word={TABERU} type="plain-past" />);

    expect(screen.getByText('ichidan / ru-verb')).toBeTruthy();
    expect(screen.getByText('Ichidan verbs end in -iru or -eru (i or e before る).')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'ます form' }));
    expect(screen.getByText('食べます -> 食べ -> 食べた')).toBeTruthy();
  });

  it('shows one category cue for a godan verb with an ichidan-like ending', () => {
    render(<ConjugationBreakdown word={KAERU} type="plain-past" />);

    const category = within(
      screen.getByText('1. What category is this and why?').closest('section'),
    );
    expect(category.getByText('godan / u-verb')).toBeTruthy();
    expect(
      category.getByText('It looks ichidan (-iru or -eru). Final る becomes ら in 帰らない.'),
    ).toBeTruthy();
    expect(category.queryByRole('list')).toBeNull();
    const masuTab = screen.getByRole('tab', { name: 'ます form' });
    fireEvent.keyDown(masuTab, { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: 'ます form', selected: true })).toBeTruthy();
    expect(screen.getByText(/り -> った \(ri -> tta\)/)).toBeTruthy();
    expect(screen.getByText('帰ります -> 帰り -> 帰った')).toBeTruthy();
  });

  it('gives other る-ending godan verbs the ordinary godan cue', () => {
    render(<ConjugationBreakdown word={TORU} type="plain-past" />);

    expect(screen.getByText('godan / u-verb')).toBeTruthy();
    expect(screen.getByText('The final kana changes when it conjugates.')).toBeTruthy();
    expect(screen.queryByText(/looks ichidan/)).toBeNull();
  });

  it('keeps suru and kuru style verbs in one learner-facing irregular bucket', () => {
    render(<ConjugationBreakdown word={BENKYOU} type="plain-past" />);

    expect(screen.getByText('irregular')).toBeTruthy();
    expect(screen.getByText('The する ending becomes しない in the negative.')).toBeTruthy();

    cleanup();
    render(<ConjugationBreakdown word={KURU} type="plain-past" />);

    expect(screen.getByText('irregular')).toBeTruthy();
    expect(
      screen.getByText('来る changes its reading from くる to こない in the negative.'),
    ).toBeTruthy();
  });

  it('explains adjective category mechanics with the same concise pattern', () => {
    render(<ConjugationBreakdown word={TAKAI} type="adj-plain-past" />);

    expect(screen.getByText('い-adjective')).toBeTruthy();
    expect(screen.getByText(/高い is an い-adjective, not a verb/)).toBeTruthy();
    expect(screen.getByText(/The final い is the part that changes/)).toBeTruthy();
    expect(screen.getByText(/Tell-tale sign: it ends in い and describes a thing/)).toBeTruthy();
    expect(
      screen.getByText(/Before a noun, the dictionary form stays as-is: 高い \+ noun/),
    ).toBeTruthy();

    cleanup();
    render(<ConjugationBreakdown word={SHIZUKA} type="adj-polite-present" />);

    expect(screen.getByText('な-adjective')).toBeTruthy();
    expect(
      screen.getByText(/静か uses the な-adjective pattern: its base stays the same/),
    ).toBeTruthy();
    expect(screen.getByText(/its noun-modifying form is 静かな/)).toBeTruthy();
    expect(
      screen.getByText(/It uses 静かな before a noun and です \/ だ to act as a predicate/),
    ).toBeTruthy();
  });

  it('explains irregular adjectives and noun category boundaries', () => {
    render(<ConjugationBreakdown word={II} type="adj-plain-negative" />);

    expect(screen.getByText('irregular')).toBeTruthy();
    expect(screen.getByText(/the visible いい is not the stem most forms use/)).toBeTruthy();
    expect(screen.getByText(/Recognize いい \(and かっこいい\) as exceptions/)).toBeTruthy();

    const nounCategory = getConjugationDebugInfo(GAKUSEI, 'adj-polite-present').category;

    expect(nounCategory.label).toBe('noun');
    expect(nounCategory.why).toContain('the noun itself does not conjugate');
    expect(nounCategory.checks).toContain('Do not force a noun into ichidan or godan rules.');
  });

  it('connects group choice to the conjugation rule', () => {
    const openLearn = vi.fn();
    render(<ConjugationBreakdown word={KAKU} type="plain-negative" onOpenLearn={openLearn} />);

    expect(
      screen.getByText(
        'Because this is godan: row-shift, 書く uses the か row for negative: 書かない.',
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'See Learn table' }));
    expect(openLearn).toHaveBeenCalledTimes(1);
  });

  it('sends row-shift visual data to the Formation keys opener', () => {
    const openFormationKeys = vi.fn();
    const openLearn = vi.fn();
    render(
      <ConjugationBreakdown
        word={YOMU}
        type="plain-negative"
        userAnswer="よむない"
        onOpenFormationKeys={openFormationKeys}
        onOpenLearn={openLearn}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'See Learn table' }));

    expect(openLearn).not.toHaveBeenCalled();
    expect(openFormationKeys).toHaveBeenCalledTimes(1);
    expect(openFormationKeys.mock.calls[0][0]).toMatchObject({
      ending: 'む',
      targetRow: 'a-row',
      shiftedKana: 'ま',
    });
  });
});
