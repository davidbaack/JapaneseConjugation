import React, { useState, useEffect, useRef, useMemo } from 'react';
import { IconFlame } from '../components/Icons.jsx';
import ScriptDisplay from '../components/ScriptDisplay.jsx';
import KanaProgressMeter from '../components/KanaProgressMeter.jsx';
import StickyAction from '../components/StickyAction.jsx';
import { kanaCoachCells } from '../utils/kanaCoach.js';
import {
  practiceTypesForItem,
  pickPromptType,
  conjugateItem,
  getTypeInfo,
  wordKey,
} from '../utils/conjugator.js';
import { filterWordsForStudyScope } from '../utils/vocabularyProgression.js';
import { GROUP_NAMES } from '../utils/conjugatorExplain.js';
import { defaultState } from '../utils/storage.js';
import { promptDisplay, shuffled } from '../utils/display.js';
import { exerciseMeaningForWord } from '../utils/exerciseMeaning.js';
import { kanaMatchDisplayForPrefs } from '../utils/practicePrefs.js';
import { toKanaInputValue } from '../utils/romaji.js';
import {
  isRushAnswerCorrect,
  normalizeRushAnswer,
  rushLimitForWave,
  rushWaveForCleared,
} from '../utils/rush.js';
import { useApp } from '../state/AppStateContext.jsx';
import { ANSWER_OUTCOME, answerResultCopy } from '../utils/answerFeedbackCopy.js';

export default function RushView() {
  const {
    state,
    setState,
    setTab,
    openToolsTab,
    allWords: verbs,
    builtInWords,
    practicePrefs,
    wordLists,
  } = useApp();
  const gameWords = useMemo(
    () =>
      filterWordsForStudyScope(
        verbs,
        { cards: state.cards, reviewScope: state.reviewScope },
        practicePrefs,
        wordLists,
        {
          builtInWords,
        },
      ),
    [verbs, state.cards, state.reviewScope, practicePrefs, wordLists, builtInWords],
  );
  const eligible = useMemo(
    () =>
      gameWords.filter((w) => practiceTypesForItem(w, state.enabledTypes, practicePrefs).length),
    [gameWords, state.enabledTypes, practicePrefs],
  );
  const game = state.game || defaultState().game;
  const [active, setActive] = useState(false);
  const [paused, setPaused] = useState(false);
  const [round, setRound] = useState(null);
  const [answer, setAnswer] = useState('');
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [cleared, setCleared] = useState(0);
  const [wave, setWave] = useState(1);
  const [deadline, setDeadline] = useState(0);
  const [timeLeft, setTimeLeft] = useState(0);
  const [feedback, setFeedback] = useState(null);
  const [recent, setRecent] = useState([]);
  const advanceRef = useRef(null);
  const pendingAdvanceRef = useRef(null);
  const pausedRemainingRef = useRef(0);
  const activeRef = useRef(false);
  const inputRef = useRef(null);
  const compositionRef = useRef(false);
  const resolvingRef = useRef(false);

  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  useEffect(() => {
    return () => {
      if (advanceRef.current) clearTimeout(advanceRef.current);
    };
  }, []);

  useEffect(() => {
    if (!active || paused || !round) return;
    const id = setInterval(() => {
      const left = Math.max(0, deadline - Date.now());
      setTimeLeft(left);
      if (left <= 0) resolveRound(false, 'timeout');
    }, 100);
    return () => clearInterval(id);
    // resolveRound is defined inline without useCallback — adding it would reset the timer on every render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, paused, round, deadline]);

  function focusInput() {
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    } else {
      inputRef.current?.focus();
    }
  }

  function buildRound() {
    if (!eligible.length) return null;
    const item = shuffled(eligible)[0];
    const types = practiceTypesForItem(item, state.enabledTypes, practicePrefs);
    if (!types.length) return null;
    const type = shuffled(types)[0];
    const promptType = pickPromptType(item, type.id, practicePrefs);
    const prompt = promptDisplay(item, promptType, practicePrefs);
    return {
      item,
      type,
      promptType,
      prompt,
      expected: conjugateItem(item, type.id),
      key: `${item.dict}-${type.id}-${Date.now()}-${Math.random()}`,
    };
  }

  function launchRound(nextCleared = cleared) {
    pendingAdvanceRef.current = null;
    const next = buildRound();
    if (!next) {
      setActive(false);
      setRound(null);
      setFeedback({
        kind: 'bad',
        title: 'No cards available',
        detail: 'Current filters have no enabled conjugation cards.',
      });
      return;
    }
    const nextWave = rushWaveForCleared(nextCleared);
    const limit = rushLimitForWave(nextWave);
    resolvingRef.current = false;
    setWave(nextWave);
    setRound({ ...next, limit });
    setAnswer('');
    setFeedback(null);
    setDeadline(Date.now() + limit);
    setTimeLeft(limit);
    focusInput();
  }

  function startGame() {
    if (!eligible.length) {
      setFeedback({
        kind: 'bad',
        title: 'No cards available',
        detail: 'Current filters have no enabled conjugation cards.',
      });
      return;
    }
    if (advanceRef.current) clearTimeout(advanceRef.current);
    pendingAdvanceRef.current = null;
    pausedRemainingRef.current = 0;
    setScore(0);
    setCombo(0);
    setCleared(0);
    setRecent([]);
    setPaused(false);
    setActive(true);
    activeRef.current = true;
    setState((s) => {
      const prev = s.game || defaultState().game;
      return { ...s, game: { ...prev, played: (prev.played || 0) + 1 } };
    });
    launchRound(0);
  }

  function togglePause() {
    if (!active) return;
    if (!paused) {
      if (round) {
        const remaining = Math.max(0, deadline - Date.now());
        pausedRemainingRef.current = remaining;
        setTimeLeft(remaining);
      }
      if (advanceRef.current) {
        clearTimeout(advanceRef.current);
        advanceRef.current = null;
      }
      setPaused(true);
    } else {
      setPaused(false);
      if (round) {
        const remaining = pausedRemainingRef.current || timeLeft || round.limit;
        setDeadline(Date.now() + remaining);
        setTimeLeft(remaining);
        focusInput();
      } else if (pendingAdvanceRef.current) {
        const { nextCleared } = pendingAdvanceRef.current;
        pendingAdvanceRef.current = null;
        launchRound(nextCleared);
      }
    }
  }

  function endGame() {
    if (advanceRef.current) clearTimeout(advanceRef.current);
    pendingAdvanceRef.current = null;
    pausedRemainingRef.current = 0;
    setActive(false);
    activeRef.current = false;
    setPaused(false);
    setRound(null);
    setFeedback(null);
    setAnswer('');
  }

  function recordRushAttempt(current, ok, nextScore, nextCombo) {
    setState((s) => {
      const prevGame = s.game || defaultState().game;
      const now = Date.now();
      const bump = (bucket = {}) => ({
        attempted: (bucket.attempted || 0) + 1,
        correct: (bucket.correct || 0) + (ok ? 1 : 0),
        incorrect: (bucket.incorrect || 0) + (ok ? 0 : 1),
        lastAt: now,
      });
      const key = wordKey(current.item);
      const wordStats = bump(prevGame.byWord?.[key]);
      return {
        ...s,
        game: {
          ...prevGame,
          bestScore: Math.max(prevGame.bestScore || 0, nextScore),
          bestCombo: Math.max(prevGame.bestCombo || 0, nextCombo),
          byType: {
            ...(prevGame.byType || {}),
            [current.type.id]: bump(prevGame.byType?.[current.type.id]),
          },
          byWord: {
            ...(prevGame.byWord || {}),
            [key]: {
              ...wordStats,
              dict: current.item.dict,
              reading: current.item.reading,
              meaning: current.item.meaning,
              group: current.item.group,
            },
          },
        },
      };
    });
  }

  function resolveRound(ok, reason = 'answer', rawOverride = answer) {
    if (resolvingRef.current) return;
    if (!round) return;
    resolvingRef.current = true;
    const current = round;
    const raw = String(rawOverride || '').trim();
    setRound(null);
    if (ok) {
      const left = Math.max(0, deadline - Date.now());
      const nextCombo = combo + 1;
      const gained = 100 + Math.round((left / current.limit) * 90) + nextCombo * 12 + wave * 5;
      const nextScore = score + gained;
      const nextCleared = cleared + 1;
      setScore(nextScore);
      setCombo(nextCombo);
      setCleared(nextCleared);
      setFeedback({
        kind: 'ok',
        title: `+${gained}`,
        detail: `${current.expected} · combo ${nextCombo}`,
      });
      setRecent((r) =>
        [
          {
            id: `${current.key}-ok`,
            ok: true,
            prompt: current.prompt.main,
            type: current.type.label,
            expected: current.expected,
            answer: normalizeRushAnswer(raw),
          },
          ...r,
        ].slice(0, 5),
      );
      recordRushAttempt(current, true, nextScore, nextCombo);
      pendingAdvanceRef.current = { nextCleared };
      advanceRef.current = setTimeout(() => {
        if (activeRef.current) launchRound(nextCleared);
      }, 520);
    } else {
      setCombo(0);
      const resultCopy = answerResultCopy({
        outcome: reason === 'timeout' ? ANSWER_OUTCOME.timeout : ANSWER_OUTCOME.missed,
        submitted: normalizeRushAnswer(raw),
        expected: current.expected,
      });
      setFeedback({
        kind: 'bad',
        title: resultCopy.headline,
        detail:
          reason === 'timeout'
            ? `${resultCopy.expected}: ${resultCopy.expectedValue} · ${current.type.label}`
            : `${resultCopy.submitted}: ${resultCopy.submittedValue} · ${resultCopy.expected}: ${resultCopy.expectedValue}`,
      });
      setRecent((r) =>
        [
          {
            id: `${current.key}-miss`,
            ok: false,
            prompt: current.prompt.main,
            type: current.type.label,
            expected: current.expected,
            answer: raw ? normalizeRushAnswer(raw) : '--',
          },
          ...r,
        ].slice(0, 5),
      );
      recordRushAttempt(current, false, score, 0);
      pendingAdvanceRef.current = { nextCleared: cleared };
      advanceRef.current = setTimeout(() => {
        if (activeRef.current) launchRound(cleared);
      }, 900);
    }
  }

  function maybeAutoSubmit(nextAnswer) {
    if (!active || paused || !round || resolvingRef.current) return;
    if (isRushAnswerCorrect(nextAnswer, round.expected)) {
      resolveRound(true, 'answer', nextAnswer);
    }
  }

  function submit() {
    if (!round || paused) return;
    const ok = isRushAnswerCorrect(answer, round.expected);
    resolveRound(ok, ok ? 'answer' : 'wrong', answer);
  }

  const pct = round ? Math.max(0, Math.min(100, Math.round((timeLeft / round.limit) * 100))) : 0;
  const fall = round ? Math.min(72, Math.round((1 - timeLeft / round.limit) * 72)) : 0;
  const promptLabel = round
    ? round.promptType
      ? getTypeInfo(round.promptType).label
      : 'Dictionary form'
    : '';
  const showEnglishMeaning = practicePrefs.englishHints !== 'hidden';
  const kanaMatchDisplay = kanaMatchDisplayForPrefs(practicePrefs);
  const answerPreview = normalizeRushAnswer(answer);
  const rushKanaCells =
    round?.expected && answerPreview && kanaMatchDisplay !== 'none'
      ? kanaCoachCells(round.expected, answer, 0, active && !paused)
      : [];
  const rushWrongIndex = rushKanaCells.findIndex(
    (cell) => cell.state === 'wrong' || cell.state === 'extra',
  );
  const rushKanaStatus =
    rushWrongIndex >= 0
      ? rushKanaCells[rushWrongIndex].state === 'extra'
        ? 'Extra kana after the answer.'
        : `Kana ${rushWrongIndex + 1} does not match yet.`
      : round?.expected && answerPreview === round.expected
        ? 'Complete match.'
        : '';
  const rushKanaTone =
    rushWrongIndex >= 0
      ? 'error'
      : round?.expected && answerPreview === round.expected
        ? 'success'
        : 'neutral';
  const inputLocked = !round || paused;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_260px]">
        <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 p-5">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="font-medium flex items-center gap-2 text-stone-950 dark:text-stone-50">
                <IconFlame className="w-4 h-4 text-amber-500" />
                Kotoba Rush
              </h3>
              <p className="text-xs text-stone-600 dark:text-stone-400 tabular-nums">
                {eligible.length} filtered cards · best combo {game.bestCombo || 0}
              </p>
            </div>
            <div className="flex gap-2">
              {!active ? (
                <button
                  type="button"
                  onClick={startGame}
                  disabled={eligible.length === 0}
                  className="px-3 py-2 bg-stone-800 hover:bg-stone-900 dark:bg-stone-200 dark:hover:bg-stone-100 disabled:opacity-40 text-white dark:text-stone-900 rounded-lg text-sm font-medium transition"
                >
                  Start
                </button>
              ) : (
                <button
                  type="button"
                  onClick={togglePause}
                  className="px-3 py-2 border border-stone-200 dark:border-stone-800 hover:bg-stone-50 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-300 rounded-lg text-sm transition"
                >
                  {paused ? 'Resume' : 'Pause'}
                </button>
              )}
              {active && (
                <button
                  type="button"
                  onClick={endGame}
                  className="px-3 py-2 border border-stone-200 dark:border-stone-800 hover:bg-stone-50 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-300 rounded-lg text-sm transition"
                >
                  End
                </button>
              )}
            </div>
          </div>
          <div
            role="progressbar"
            aria-label="Time remaining"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
            className="h-2 bg-stone-100 dark:bg-stone-950 rounded-full overflow-hidden mb-4"
          >
            <div
              className={`h-full transition-all duration-100 ${pct > 35 ? 'bg-emerald-500' : pct > 15 ? 'bg-amber-500' : 'bg-rose-500'}`}
              style={{ width: pct + '%' }}
            />
          </div>
          <div className="relative min-h-48 rounded-2xl bg-stone-900 border border-stone-800 text-white sm:h-80 sm:overflow-hidden">
            <div className="absolute inset-x-5 bottom-10 hidden h-px bg-rose-400/70 sm:block" />
            {round && (
              <div
                role="group"
                aria-label="Rush prompt"
                className="relative p-3 max-sm:transform-none! motion-reduce:transform-none! sm:absolute sm:left-5 sm:right-5 sm:p-0 sm:transition-transform sm:duration-100"
                style={{ transform: `translateY(${fall}px)` }}
              >
                <div className="rounded-2xl bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xl p-5 border border-stone-200 dark:border-stone-800">
                  <div className="flex items-center justify-between gap-3 text-xs text-stone-600 dark:text-stone-400 mb-3">
                    <span>
                      {promptLabel} → {round.type.label}
                    </span>
                    <span className="tabular-nums">Wave {wave}</span>
                  </div>
                  <ScriptDisplay
                    view={round.prompt}
                    className="text-3xl sm:text-4xl font-semibold leading-relaxed"
                    subClassName="mt-1 text-sm text-stone-600 dark:text-stone-400"
                  />
                  {showEnglishMeaning && (
                    <div className="mt-2 text-sm text-stone-600 dark:text-stone-400">
                      {exerciseMeaningForWord(round.item)}
                    </div>
                  )}
                  {practicePrefs.showWordCategory && (
                    <div className="mt-1 text-xs text-stone-600 dark:text-stone-400">
                      {GROUP_NAMES[round.item.group]}
                    </div>
                  )}
                </div>
              </div>
            )}
            {!round && (
              <div className="absolute inset-0 flex items-center justify-center p-6 text-center">
                {feedback ? (
                  <div
                    className={`rounded-2xl px-5 py-4 border ${
                      feedback.kind === 'ok'
                        ? 'bg-emerald-50 dark:bg-emerald-950/20 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900/50'
                        : 'bg-rose-50 dark:bg-rose-950/20 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-900/50'
                    }`}
                  >
                    <span role="status" aria-live="polite" className="sr-only">
                      {feedback.title}. {feedback.detail}
                    </span>
                    <div className="text-2xl font-semibold tabular-nums">{feedback.title}</div>
                    <div className="text-sm mt-1">{feedback.detail}</div>
                    {feedback.title === 'No cards available' && (
                      <div className="mt-3 flex flex-wrap justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => (openToolsTab ? openToolsTab('words') : setTab('tools'))}
                          className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-sm rounded-lg transition"
                        >
                          Manage words in Tools
                        </button>
                        <button
                          type="button"
                          onClick={() => setTab('practice')}
                          className="px-4 py-1.5 border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 text-sm rounded-lg transition"
                        >
                          Open Practice
                        </button>
                      </div>
                    )}
                  </div>
                ) : eligible.length === 0 ? (
                  <div>
                    <div className="text-xl font-semibold">No cards available</div>
                    <div className="text-sm text-stone-300 mt-2">
                      Enable forms in Practice or restore words in Tools to play Rush.
                    </div>
                    <div className="mt-3 flex flex-wrap justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => (openToolsTab ? openToolsTab('words') : setTab('tools'))}
                        className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-sm rounded-lg transition"
                      >
                        Open Tools
                      </button>
                      <button
                        type="button"
                        onClick={() => setTab('practice')}
                        className="px-4 py-1.5 border border-stone-600 hover:bg-stone-800 text-stone-100 text-sm rounded-lg transition"
                      >
                        Open Practice
                      </button>
                    </div>
                  </div>
                ) : (
                  <div>
                    <div className="text-3xl font-semibold">Kotoba Rush</div>
                    <div className="text-sm text-stone-300 mt-2 tabular-nums">
                      Score {game.bestScore || 0} to beat.
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
          <StickyAction pad="-mx-5 px-5" className="mt-4" flowOnMobile>
            <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] gap-2">
              <input
                ref={inputRef}
                value={answer}
                onChange={(e) => {
                  if (inputLocked) return;
                  const rawValue = e.target.value;
                  const nextAnswer =
                    compositionRef.current || e.nativeEvent?.isComposing
                      ? rawValue
                      : toKanaInputValue(rawValue);
                  setAnswer(nextAnswer);
                  if (!compositionRef.current && !e.nativeEvent?.isComposing) {
                    maybeAutoSubmit(nextAnswer);
                  }
                }}
                onCompositionStart={() => {
                  compositionRef.current = true;
                }}
                onCompositionEnd={(e) => {
                  compositionRef.current = false;
                  if (inputLocked) return;
                  const nextAnswer = toKanaInputValue(e.currentTarget.value);
                  setAnswer(nextAnswer);
                  maybeAutoSubmit(nextAnswer);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !inputLocked) {
                    e.preventDefault();
                    submit();
                  }
                }}
                readOnly={inputLocked}
                aria-disabled={inputLocked}
                placeholder="Type answer"
                aria-label={
                  round ? `Answer: ${round.type.label} of ${round.item.dict}` : 'Type answer'
                }
                lang="ja"
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                enterKeyHint="done"
                spellCheck="false"
                className={`w-full min-w-0 px-4 py-3 text-xl border-2 border-stone-200 dark:border-stone-800 text-stone-900 dark:text-stone-100 rounded-xl focus:border-indigo-500 focus-visible:ring-2 focus-visible:ring-indigo-500/40 focus:outline-none transition ${
                  inputLocked
                    ? 'bg-stone-50 dark:bg-stone-900 text-stone-500 dark:text-stone-500'
                    : 'bg-white dark:bg-stone-950'
                }`}
              />
              <button
                type="button"
                onClick={submit}
                disabled={inputLocked}
                className="px-5 py-3 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white rounded-xl font-medium shadow-lg transition"
              >
                Submit
              </button>
            </div>
            <KanaProgressMeter
              cells={rushKanaCells}
              mode={kanaMatchDisplay}
              status={kanaMatchDisplay === 'color-count' ? rushKanaStatus : ''}
              statusTone={rushKanaTone}
              size="sm"
              className="mt-3"
              ariaLabel="Rush kana progress"
            />
          </StickyAction>
        </div>
        <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 p-5">
          <h3 className="font-medium mb-3 text-stone-950 dark:text-stone-50">Rush log</h3>
          {!recent.length ? (
            <div className="text-sm text-stone-600 dark:text-stone-400 py-8 text-center">
              No attempts yet.
            </div>
          ) : (
            <div className="space-y-2">
              {recent.map((r) => (
                <div
                  key={r.id}
                  className={`rounded-xl border px-3 py-2 ${
                    r.ok
                      ? 'border-emerald-200 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-950/20 text-stone-800 dark:text-stone-200'
                      : 'border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/20 text-stone-800 dark:text-stone-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-stone-600 dark:text-stone-400">{r.type}</span>
                    <span
                      className={`text-xs font-semibold ${r.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}
                    >
                      {r.ok ? 'Correct' : 'Not quite'}
                    </span>
                  </div>
                  <div className="mt-1 text-sm" lang="ja">
                    {r.prompt} → {r.expected}
                  </div>
                  <div className="text-xs text-stone-600 dark:text-stone-400 mt-1">
                    Your answer: <span lang="ja">{r.answer}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="Rush results">
        <div className="bg-white dark:bg-stone-900 rounded-xl border border-stone-200 dark:border-stone-800 p-4">
          <div className="text-2xl font-semibold tabular-nums text-stone-950 dark:text-stone-50">
            {score}
          </div>
          <div className="text-xs text-stone-600 dark:text-stone-400">Score</div>
        </div>
        <div className="bg-white dark:bg-stone-900 rounded-xl border border-stone-200 dark:border-stone-800 p-4">
          <div className="text-2xl font-semibold tabular-nums text-stone-950 dark:text-stone-50">
            {combo}
          </div>
          <div className="text-xs text-stone-600 dark:text-stone-400">Combo</div>
        </div>
        <div className="bg-white dark:bg-stone-900 rounded-xl border border-stone-200 dark:border-stone-800 p-4">
          <div className="text-2xl font-semibold tabular-nums text-stone-950 dark:text-stone-50">
            {wave}
          </div>
          <div className="text-xs text-stone-600 dark:text-stone-400">Wave</div>
        </div>
        <div className="bg-white dark:bg-stone-900 rounded-xl border border-stone-200 dark:border-stone-800 p-4">
          <div className="text-2xl font-semibold tabular-nums text-stone-950 dark:text-stone-50">
            {game.bestScore || 0}
          </div>
          <div className="text-xs text-stone-600 dark:text-stone-400">Best</div>
        </div>
      </section>
    </div>
  );
}
