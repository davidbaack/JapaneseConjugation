import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { IconCheck, IconRefresh, IconSpark, IconX } from '../components/Icons.jsx';
import ScriptDisplay from '../components/ScriptDisplay.jsx';
import { ALL_CARD_TYPES, EVERYDAY_TYPE_IDS, getTypeInfo } from '../data/conjugationTypes.js';
import { DEFAULT_PREFS } from '../data/defaults.js';
import { useApp } from '../state/AppStateContext.jsx';
import { filterWordsForStudyScope } from '../utils/vocabularyProgression.js';
import {
  GUIDE_STEP_IDS,
  GUIDE_SESSION_TARGET,
  applyGuideAttemptToState,
  buildGuideCard,
  buildGuideDiagnosticInsight,
  gradeGuideStep,
  guideResultFromSteps,
  guideGroupOptions,
} from '../utils/guidePractice.js';
import { formDisplay } from '../utils/display.js';
import { exerciseMeaningForWord } from '../utils/exerciseMeaning.js';
import { conjugateItem, isTypeCompatible, wordKey } from '../utils/conjugator.js';
import { stepCoachHint } from '../utils/conjugatorExplain.js';
import { ANSWER_OUTCOME, answerOutcomeCopy } from '../utils/answerFeedbackCopy.js';
import { groupDisplayLabel, groupRecognitionClue, groupTrapText } from '../utils/groupDisplay.js';
import { toKanaInputValue } from '../utils/romaji.js';
import { createSyncEventId } from '../utils/syncMetadata.js';

function pct(correct, attempted) {
  return attempted ? Math.round((correct / attempted) * 100) : 0;
}

const GUIDE_STEP_META = {
  base: { number: '1', shortLabel: 'Plain form', nextLabel: 'Continue to group' },
  group: { number: '2', shortLabel: 'Group', nextLabel: 'Continue to answer' },
  answer: { number: '3', shortLabel: 'Answer', nextLabel: 'Finish card' },
};

const GROUP_CHOICE_LABELS = {
  godan: 'godan / u-verb',
  ichidan: 'ichidan / ru-verb',
  suru: 'irregular',
  kuru: 'irregular',
  'irregular-adjective': 'irregular',
  irregular: 'irregular',
  'i-adjective': 'i-adjective',
  'na-adjective': 'na-adjective',
};

function formatGuideGroupLabel(groupId, fallbackLabel = '') {
  const choiceLabel = GROUP_CHOICE_LABELS[groupId];
  const detail = fallbackLabel || groupDisplayLabel(groupId);
  if (choiceLabel && detail && !detail.toLowerCase().includes(choiceLabel.toLowerCase())) {
    return `${choiceLabel} (${detail})`;
  }
  return choiceLabel || detail || String(groupId || 'No answer');
}

export function StepResult({ step, announce = false, resolved = true }) {
  const ok = step.correct;
  const submitted =
    step.id === 'group'
      ? step.submitted
        ? formatGuideGroupLabel(step.submitted)
        : 'No answer'
      : String(step.submitted || '').trim() || 'No answer';
  const expected =
    step.id === 'group'
      ? formatGuideGroupLabel(step.expected, step.expectedLabel)
      : step.expectedLabel || step.expected;
  const valueLang = step.id === 'group' ? undefined : 'ja';
  return (
    <div
      role={announce ? 'status' : undefined}
      aria-live={announce ? 'polite' : undefined}
      className={`rounded-lg border px-3 py-2 ${
        ok
          ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/25 dark:text-emerald-200'
          : step.revealed
            ? 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/25 dark:text-amber-200'
            : 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/25 dark:text-rose-200'
      }`}
    >
      <div className="flex items-start gap-2">
        {ok ? <IconCheck className="mt-0.5 h-4 w-4" /> : <IconX className="mt-0.5 h-4 w-4" />}
        <div className="min-w-0">
          <div className="text-sm font-semibold">{step.label}</div>
          <div className="mt-0.5 space-y-0.5 text-xs opacity-90">
            {ok && !step.assisted && <div>{answerOutcomeCopy(ANSWER_OUTCOME.correct)}</div>}
            {ok && step.assisted && <div>Completed with help.</div>}
            {!ok && step.revealed && (
              <>
                <div>
                  {resolved
                    ? 'Answer revealed — recorded as missed.'
                    : 'Answer revealed. Enter it below to continue.'}
                </div>
                <div>
                  Correct answer: <span lang={valueLang}>{expected}</span>
                </div>
              </>
            )}
            {!ok && !step.revealed && (
              <>
                <div>
                  Your answer:{' '}
                  <span lang={submitted === 'No answer' ? undefined : valueLang}>{submitted}</span>
                </div>
                <div>
                  Correct answer: <span lang={valueLang}>{expected}</span>
                </div>
                {step.assisted && <div>Hint used.</div>}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function HintText({ stepId, card }) {
  if (stepId === 'base') {
    const readingStart = Array.from(card.word?.reading || '')[0];
    return readingStart
      ? `Dictionary reading starts with「${readingStart}」.`
      : `Base starts with ${Array.from(card.expectedBase || '')[0] || 'the same word'}.`;
  }
  if (stepId === 'group') {
    const clue = groupRecognitionClue(card.word);
    const trap = groupTrapText(card.word);
    return (
      [clue, trap].filter(Boolean).join(' ') || 'Check the dictionary ending and verb pattern.'
    );
  }
  const coach = stepCoachHint(card.word, card.typeId, '', false);
  return (
    coach?.text ||
    `Answer starts with ${Array.from(card.expectedAnswer || '')[0] || 'the target form'}.`
  );
}

export function FocusedGuideBanner({
  focus,
  card,
  onExit,
  revealWord = true,
  revealExpected = false,
}) {
  const [showExpected, setShowExpected] = useState(false);
  const expectedVisible = revealExpected || showExpected;
  return (
    <section className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 dark:border-indigo-900/70 dark:bg-indigo-950/20">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="text-xs font-semibold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
            Focused Guide
          </div>
          <h2 className="mt-1 text-xl font-semibold text-stone-950 dark:text-stone-50">
            {focus.typeLabel || getTypeInfo(focus.type).label || 'This form'}
          </h2>
          <p className="mt-1 text-sm text-stone-600 dark:text-stone-300">
            {focus.source === 'practice-result'
              ? focus.formToForm
                ? `Form-to-form repair: ${card.sourceLabel} to ${card.targetLabel}.`
                : 'Step through the same form from your Practice answer. Source: Dictionary Form.'
              : 'Step through the same form from the Learn lesson.'}
            {revealWord && focus.word?.dict ? (
              <>
                {' '}
                Current word:{' '}
                <span lang="ja" className="font-semibold text-stone-950 dark:text-stone-50">
                  {focus.word.dict}
                </span>
                .
              </>
            ) : null}
          </p>
          {focus.missed && focus.expectedAnswer ? (
            <div
              className="mt-3 grid gap-2 text-sm sm:grid-cols-2"
              aria-label="Practice miss comparison"
            >
              <div className="rounded-lg border border-rose-200 bg-white/75 px-3 py-2 dark:border-rose-900/70 dark:bg-stone-950/35">
                <div className="text-xs font-semibold uppercase tracking-wide text-rose-700 dark:text-rose-300">
                  Your answer
                </div>
                <div
                  lang={
                    /[\u3040-\u30ff\u3400-\u9fff]/u.test(focus.submittedAnswer || '')
                      ? 'ja'
                      : undefined
                  }
                  className="mt-0.5 font-semibold text-stone-950 dark:text-stone-50"
                >
                  {focus.submittedAnswer || '(empty)'}
                </div>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-white/75 px-3 py-2 dark:border-emerald-900/70 dark:bg-stone-950/35">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
                    Correct answer
                  </span>
                  {!revealExpected && (
                    <button
                      type="button"
                      onClick={() => setShowExpected((open) => !open)}
                      aria-expanded={expectedVisible}
                      className="text-xs font-semibold text-emerald-700 underline-offset-2 hover:underline dark:text-emerald-300"
                    >
                      {expectedVisible ? 'Hide' : 'Peek'}
                    </button>
                  )}
                </div>
                {expectedVisible ? (
                  <div lang="ja" className="mt-0.5 font-semibold text-stone-950 dark:text-stone-50">
                    {card.expectedAnswer || focus.expectedAnswer}
                  </div>
                ) : (
                  <div className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">
                    Hidden until Step 3 so you can build it yourself.
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </div>
        <button
          type="button"
          onClick={onExit}
          className="inline-flex min-h-10 items-center justify-center rounded-lg border border-indigo-200 bg-white/80 px-3 py-2 text-sm font-semibold text-indigo-700 transition hover:bg-white dark:border-indigo-800 dark:bg-stone-950/40 dark:text-indigo-300 dark:hover:bg-stone-900"
        >
          Exit focus
        </button>
      </div>
    </section>
  );
}

export default function GuideView() {
  const {
    allWords,
    builtInWords,
    clearGuideFocus,
    guideFocus,
    practicePrefs,
    setState,
    setTab,
    state,
    wordLists,
  } = useApp();
  const filteredWords = useMemo(
    () =>
      filterWordsForStudyScope(
        allWords,
        { cards: state.cards, reviewScope: state.reviewScope },
        practicePrefs,
        wordLists,
        {
          builtInWords,
        },
      ),
    [allWords, builtInWords, practicePrefs, state.cards, state.reviewScope, wordLists],
  );
  const [activeGuideFocus, setActiveGuideFocus] = useState(null);
  const [focusWordConsumed, setFocusWordConsumed] = useState(false);
  const [guideTargetType, setGuideTargetType] = useState('');
  const guideWords = useMemo(() => {
    const focusedWord = activeGuideFocus?.word || guideFocus?.word;
    if (!focusedWord || filteredWords.some((word) => wordKey(word) === wordKey(focusedWord))) {
      return filteredWords;
    }
    return [...filteredWords, focusedWord];
  }, [activeGuideFocus, filteredWords, guideFocus]);
  const [card, setCard] = useState(null);
  const [answers, setAnswers] = useState({ base: '', group: '', answer: '' });
  const [assistedSteps, setAssistedSteps] = useState({});
  const [hintedSteps, setHintedSteps] = useState({});
  const [stepResults, setStepResults] = useState({});
  const [resolvedSteps, setResolvedSteps] = useState({});
  const [correctionErrors, setCorrectionErrors] = useState({});
  const [result, setResult] = useState(null);
  const [activeStep, setActiveStep] = useState('base');
  const [unlockedStepIndex, setUnlockedStepIndex] = useState(0);
  const [completed, setCompleted] = useState(0);
  const [correct, setCorrect] = useState(0);
  const startedAtRef = useRef(0);
  const committedAttemptRef = useRef(null);
  const completedFocusRef = useRef('');
  const textInputRefs = useRef({});
  const groupChoicesRef = useRef(null);
  const continueButtonRef = useRef(null);
  const nextCardButtonRef = useRef(null);
  const reviewingPriorStepRef = useRef(false);
  const composingRef = useRef(false);

  const guideTypeOptions = useMemo(() => {
    const enabledTypes = state.enabledTypes?.length ? state.enabledTypes : EVERYDAY_TYPE_IDS;
    const enabled = new Set(enabledTypes);
    return ALL_CARD_TYPES.filter(
      (type) =>
        enabled.has(type.id) &&
        guideWords.some((word) => isTypeCompatible(word, type.id) && conjugateItem(word, type.id)),
    );
  }, [guideWords, state.enabledTypes]);

  const guideCardOptions = useCallback(
    (options = {}) => {
      const focus = activeGuideFocus || guideFocus;
      if (!focus?.type) {
        return guideTargetType ? { ...options, targetTypeId: guideTargetType } : options;
      }
      const keepFocusedWord = !options.rotateWord && !focusWordConsumed && !!focus.word;
      return {
        ...options,
        ...(keepFocusedWord ? { targetWord: focus.word } : {}),
        targetTypeId: focus.type,
        ...(focus.sourceTypeId ? { sourceTypeId: focus.sourceTypeId } : {}),
        ...(keepFocusedWord && focus.sourceForm ? { sourceForm: focus.sourceForm } : {}),
      };
    },
    [activeGuideFocus, focusWordConsumed, guideFocus, guideTargetType],
  );

  function resetForCard(nextCard) {
    committedAttemptRef.current = null;
    setCard(nextCard);
    setAnswers({ base: '', group: '', answer: '' });
    setAssistedSteps({});
    setHintedSteps({});
    setStepResults({});
    setResolvedSteps({});
    setCorrectionErrors({});
    setResult(null);
    setActiveStep('base');
    setUnlockedStepIndex(0);
    startedAtRef.current = Date.now();
  }

  useEffect(() => {
    const focusKey =
      guideFocus?.word && guideFocus?.type
        ? [
            wordKey(guideFocus.word),
            guideFocus.type,
            guideFocus.sourceTypeId || '',
            guideFocus.sourceForm || '',
          ].join('|')
        : '';
    if (focusKey && completedFocusRef.current !== focusKey && guideWords.length) {
      const focusedCard = buildGuideCard(
        guideWords,
        state,
        practicePrefs,
        guideCardOptions({ seed: Date.now() }),
      );
      if (focusedCard) {
        completedFocusRef.current = focusKey;
        setActiveGuideFocus({ ...guideFocus });
        setFocusWordConsumed(false);
        setCompleted(0);
        setCorrect(0);
        resetForCard(focusedCard);
        clearGuideFocus?.();
        return;
      }
    }
    if (!card && guideWords.length && completed < GUIDE_SESSION_TARGET) {
      resetForCard(
        buildGuideCard(guideWords, state, practicePrefs, guideCardOptions({ seed: Date.now() })),
      );
    }
  }, [
    activeGuideFocus,
    card,
    clearGuideFocus,
    completed,
    guideCardOptions,
    guideFocus,
    guideWords,
    practicePrefs,
    state,
  ]);

  const guideStats = state.guide || {};
  const diagnosticInsight = useMemo(() => buildGuideDiagnosticInsight(state.guide), [state.guide]);
  const groupOptions = card ? guideGroupOptions(card.word) : [];
  const activeStepResult = stepResults[activeStep] || null;
  const activeStepResolved = !!resolvedSteps[activeStep];
  const activeStepMeta = GUIDE_STEP_META[activeStep];
  const activeAnswer = answers[activeStep] || '';
  const activeAnswerFilled =
    activeStep === 'group' ? !!activeAnswer : !!String(activeAnswer).trim();
  const sessionDone = completed >= GUIDE_SESSION_TARGET && !result;
  const hideEnglishMeaning =
    (practicePrefs.englishHints || DEFAULT_PREFS.englishHints) === 'hidden' && !result;
  const sourceView = card
    ? formDisplay(card.sourceForm, practicePrefs, card.word, card.sourceTypeId)
    : null;
  const currentCardNumber = Math.min(GUIDE_SESSION_TARGET, result ? completed : completed + 1);

  useEffect(() => {
    if (!card) return;
    if (document.activeElement?.getAttribute('role') === 'tab') return;
    if (result) {
      nextCardButtonRef.current?.focus();
      return;
    }
    if (reviewingPriorStepRef.current) {
      reviewingPriorStepRef.current = false;
      return;
    }
    if (activeStepResult && activeStepResolved) {
      continueButtonRef.current?.focus();
      return;
    }
    if (activeStep === 'group') {
      groupChoicesRef.current?.querySelector('button')?.focus();
      return;
    }
    textInputRefs.current[activeStep]?.focus();
  }, [activeStep, activeStepResolved, activeStepResult, card, result]);

  function markAssisted(stepId) {
    setAssistedSteps((prev) => ({ ...prev, [stepId]: true }));
  }

  function revealHint(stepId) {
    setHintedSteps((prev) => ({ ...prev, [stepId]: true }));
    markAssisted(stepId);
  }

  function revealStep(stepId) {
    if (!card || result || stepResults[stepId]) return;
    const expected =
      stepId === 'base'
        ? card.expectedBase
        : stepId === 'group'
          ? card.expectedGroup
          : card.expectedAnswer;
    const baseResult = gradeGuideStep(card, stepId, expected, true);
    const revealedResult = {
      ...baseResult,
      correct: false,
      submitted: '',
      assisted: true,
      revealed: true,
    };
    markAssisted(stepId);
    setStepResults((prev) => ({ ...prev, [stepId]: revealedResult }));
    setAnswers((prev) => ({ ...prev, [stepId]: '' }));
    setCorrectionErrors((prev) => ({ ...prev, [stepId]: false }));
  }

  function checkActiveStep(e) {
    e.preventDefault();
    if (!card || result || !activeAnswerFilled || activeStepResolved) return;
    const existingResult = stepResults[activeStep];
    if (!existingResult) {
      const gradedStep = gradeGuideStep(card, activeStep, activeAnswer, assistedSteps[activeStep]);
      setStepResults((prev) => ({ ...prev, [activeStep]: gradedStep }));
      setCorrectionErrors((prev) => ({ ...prev, [activeStep]: false }));
      if (gradedStep.correct) {
        setResolvedSteps((prev) => ({ ...prev, [activeStep]: true }));
      } else {
        setAnswers((prev) => ({ ...prev, [activeStep]: '' }));
      }
      return;
    }

    const correctionMatches = gradeGuideStep(card, activeStep, activeAnswer).correct;
    if (correctionMatches) {
      setResolvedSteps((prev) => ({ ...prev, [activeStep]: true }));
      setCorrectionErrors((prev) => ({ ...prev, [activeStep]: false }));
    } else {
      setCorrectionErrors((prev) => ({ ...prev, [activeStep]: true }));
    }
  }

  function completeCard() {
    if (
      !card ||
      result ||
      committedAttemptRef.current ||
      !GUIDE_STEP_IDS.every((id) => stepResults[id])
    )
      return;
    const eventId = createSyncEventId();
    committedAttemptRef.current = eventId;
    const graded = guideResultFromSteps(stepResults);
    const gradedAt = Date.now();
    const responseMs = Math.max(0, gradedAt - startedAtRef.current);
    setResult(graded);
    setCompleted((value) => value + 1);
    setCorrect((value) => value + (graded.correct ? 1 : 0));
    setState((prev) =>
      applyGuideAttemptToState(prev, card, graded, {
        responseMs,
        eventId,
        now: gradedAt,
      }),
    );
  }

  function continueFromStep(stepId) {
    if (!resolvedSteps[stepId]) return;
    const currentIndex = GUIDE_STEP_IDS.indexOf(stepId);
    if (currentIndex === GUIDE_STEP_IDS.length - 1) {
      completeCard();
      return;
    }
    const nextIndex = currentIndex + 1;
    setUnlockedStepIndex((value) => Math.max(value, nextIndex));
    setActiveStep(GUIDE_STEP_IDS[nextIndex]);
  }

  function nextCard() {
    if (!guideWords.length) return;
    if (completed >= GUIDE_SESSION_TARGET) {
      setResult(null);
      return;
    }
    const rotateWord = !!activeGuideFocus;
    if (rotateWord && !focusWordConsumed) setFocusWordConsumed(true);
    resetForCard(
      buildGuideCard(
        guideWords,
        state,
        practicePrefs,
        guideCardOptions({
          rotateWord,
          previousWord: card?.word,
          seed: Date.now(),
        }),
      ),
    );
  }

  function startNewSession() {
    setCompleted(0);
    setCorrect(0);
    resetForCard(
      buildGuideCard(
        guideWords,
        state,
        practicePrefs,
        guideCardOptions({
          previousWord: card?.word,
          seed: Date.now(),
        }),
      ),
    );
  }

  function exitGuideFocus() {
    setActiveGuideFocus(null);
    setFocusWordConsumed(false);
    completedFocusRef.current = '';
    setCompleted(0);
    setCorrect(0);
    resetForCard(
      buildGuideCard(filteredWords, state, practicePrefs, {
        seed: Date.now(),
        ...(guideTargetType ? { targetTypeId: guideTargetType } : {}),
      }),
    );
  }

  function chooseGuideTarget(typeId) {
    setGuideTargetType(typeId);
    setCompleted(0);
    setCorrect(0);
    resetForCard(
      buildGuideCard(guideWords, state, practicePrefs, {
        seed: Date.now(),
        ...(typeId ? { targetTypeId: typeId } : {}),
      }),
    );
  }

  if (!guideWords.length) {
    return (
      <section className="rounded-2xl border border-stone-200 bg-white p-6 text-center text-stone-600 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-300">
        <p className="font-medium text-stone-800 dark:text-stone-100">
          No words or forms are active in the Practice map right now.
        </p>
        <p className="mt-1 text-sm text-stone-600 dark:text-stone-400">
          Enable a category in Practice or restore words in Tools to start a guided walkthrough.
        </p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={() => setTab?.('practice')}
            className="min-h-10 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-indigo-700"
          >
            Open Practice
          </button>
          <button
            type="button"
            onClick={() => setTab?.('tools')}
            className="min-h-10 rounded-xl border border-stone-200 px-4 py-2 text-sm font-semibold text-stone-700 transition hover:bg-stone-50 dark:border-stone-700 dark:text-stone-200 dark:hover:bg-stone-800"
          >
            Open Tools
          </button>
        </div>
      </section>
    );
  }

  if (sessionDone) {
    return (
      <section className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5 dark:border-stone-800 dark:bg-stone-900">
        <div>
          <div className="text-xs uppercase tracking-wider text-stone-500 dark:text-stone-400">
            Guide
          </div>
          <h2 className="mt-1 text-xl font-semibold text-stone-950 dark:text-stone-50">
            Guided set complete.
          </h2>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-stone-200 bg-stone-50 p-3 dark:border-stone-800 dark:bg-stone-950/40">
            <div className="text-xs text-stone-500">Cards</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums">{completed}</div>
          </div>
          <div className="rounded-xl border border-stone-200 bg-stone-50 p-3 dark:border-stone-800 dark:bg-stone-950/40">
            <div className="text-xs text-stone-500">Accuracy</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums">
              {pct(correct, completed)}%
            </div>
            <div className="mt-0.5 text-xs tabular-nums text-stone-500 dark:text-stone-400">
              {correct} right / {completed} {completed === 1 ? 'attempt' : 'attempts'}
            </div>
          </div>
          <div className="rounded-xl border border-stone-200 bg-stone-50 p-3 dark:border-stone-800 dark:bg-stone-950/40">
            <div className="text-xs text-stone-500">All-time Guide</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums">
              {pct(guideStats.correct || 0, guideStats.attempted || 0)}%
            </div>
            <div className="mt-0.5 text-xs tabular-nums text-stone-500 dark:text-stone-400">
              {guideStats.correct || 0} right / {guideStats.attempted || 0}{' '}
              {(guideStats.attempted || 0) === 1 ? 'attempt' : 'attempts'}
            </div>
          </div>
        </div>
        {diagnosticInsight && (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3 text-sm dark:border-indigo-900/60 dark:bg-indigo-950/20">
            <div className="font-semibold text-indigo-900 dark:text-indigo-200">
              {diagnosticInsight.message}
            </div>
            <div className="mt-0.5 text-xs text-stone-600 dark:text-stone-300">
              {diagnosticInsight.detail}
            </div>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={startNewSession}
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-stone-800 px-4 py-2 text-sm font-semibold text-white transition hover:bg-stone-700 dark:bg-indigo-700 dark:hover:bg-indigo-600"
          >
            <IconRefresh className="h-4 w-4" />
            Start new guided set
          </button>
          <button
            type="button"
            onClick={() => setTab?.('practice')}
            className="inline-flex min-h-10 items-center justify-center rounded-xl border border-stone-200 px-4 py-2 text-sm font-semibold text-stone-700 transition hover:bg-stone-50 dark:border-stone-700 dark:text-stone-200 dark:hover:bg-stone-800"
          >
            Back to Practice
          </button>
        </div>
      </section>
    );
  }

  if (!card) return null;
  const promptIsDictionary =
    card.sourceForm === card.word.dict || card.sourceForm === card.expectedBase;
  const showDictionarySubtitle = !!resolvedSteps.base || promptIsDictionary;

  return (
    <div className="space-y-4">
      {activeGuideFocus && (
        <FocusedGuideBanner
          focus={activeGuideFocus}
          card={card}
          onExit={exitGuideFocus}
          revealWord={showDictionarySubtitle}
          revealExpected={!!result || !!stepResults.answer}
        />
      )}
      <section className="rounded-2xl border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="text-xs uppercase tracking-wider text-stone-500 dark:text-stone-400">
              Guide
            </div>
            <h2 className="mt-1 text-xl font-semibold text-stone-950 dark:text-stone-50">
              Build the conjugation step by step.
            </h2>
          </div>
          <div className="flex flex-wrap items-end gap-2 text-xs">
            {!activeGuideFocus && (
              <label className="flex flex-col gap-1 font-semibold text-stone-600 dark:text-stone-300">
                <span>Practice form</span>
                <select
                  aria-label="Practice form"
                  value={guideTargetType}
                  onChange={(event) => chooseGuideTarget(event.target.value)}
                  className="min-h-9 rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1.5 text-sm font-semibold text-stone-800 transition focus:border-indigo-400 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                >
                  <option value="">Mixed from Practice</option>
                  {guideTypeOptions.map((type) => (
                    <option key={type.id} value={type.id}>
                      {type.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <span
              aria-label={`Card ${currentCardNumber} of ${GUIDE_SESSION_TARGET}`}
              role="status"
              className="rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1.5 font-semibold tabular-nums text-stone-600 dark:border-stone-800 dark:bg-stone-950 dark:text-stone-300"
            >
              <span className="sr-only">
                Card {currentCardNumber} of {GUIDE_SESSION_TARGET}
              </span>
              <span aria-hidden="true">
                {currentCardNumber}/{GUIDE_SESSION_TARGET}
              </span>
            </span>
          </div>
        </div>
      </section>

      <form
        onSubmit={checkActiveStep}
        className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm dark:border-stone-800 dark:bg-stone-900 sm:p-5"
      >
        <div className="rounded-xl border border-stone-200 bg-stone-50 p-4 dark:border-stone-800 dark:bg-stone-950/40">
          <div className="text-xs uppercase tracking-wider text-stone-500 dark:text-stone-400">
            Prompt
          </div>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <div className="text-3xl font-semibold text-stone-950 dark:text-stone-50">
                <ScriptDisplay
                  view={sourceView}
                  word={card.word}
                  type={card.sourceTypeId}
                  colorHighlight={!!resolvedSteps.group}
                />
              </div>
              <div className="mt-1 text-sm text-stone-600 dark:text-stone-400">
                {[
                  showDictionarySubtitle && card.word.dict,
                  !hideEnglishMeaning && exerciseMeaningForWord(card.word),
                  card.sourceLabel,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            </div>
            <div className="inline-flex items-center self-start rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-sm font-semibold text-indigo-800 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-indigo-200 sm:self-end">
              Make: {card.targetLabel}
            </div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2" aria-label="Guide steps">
          {GUIDE_STEP_IDS.map((id, index) => {
            const meta = GUIDE_STEP_META[id];
            const enabled = index <= unlockedStepIndex;
            const stepResult = stepResults[id];
            const stepResolved = !!resolvedSteps[id];
            const status = stepResult
              ? !stepResolved
                ? 'Needs correction'
                : stepResult.revealed
                  ? 'Revealed'
                  : stepResult.correct
                    ? 'Correct'
                    : 'Corrected'
              : '';
            return (
              <button
                key={id}
                type="button"
                disabled={!enabled || !!result}
                aria-current={activeStep === id ? 'step' : undefined}
                onClick={() => {
                  if (stepResolved && id !== activeStep) reviewingPriorStepRef.current = true;
                  setActiveStep(id);
                }}
                className={`min-h-11 rounded-lg border px-2.5 py-2 text-left text-xs transition ${
                  activeStep === id
                    ? 'border-indigo-300 bg-indigo-50 text-indigo-900 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-100'
                    : enabled
                      ? 'border-stone-200 text-stone-700 hover:bg-stone-50 dark:border-stone-800 dark:text-stone-300 dark:hover:bg-stone-800'
                      : 'border-stone-200 text-stone-500 opacity-60 dark:border-stone-800 dark:text-stone-500'
                }`}
              >
                <span className="block font-semibold">
                  {meta.number}. {meta.shortLabel}
                </span>
                {status ? (
                  <span className="mt-0.5 block truncate">{status}</span>
                ) : id === 'group' && answers.group ? (
                  <span className="mt-0.5 block truncate">
                    {groupOptions.find((option) => option.id === answers.group)?.label}
                  </span>
                ) : answers[id] ? (
                  <span lang="ja" className="mt-0.5 block truncate">
                    {answers[id]}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {!result ? (
          <section
            className="mt-3 rounded-lg border border-stone-200 p-3 dark:border-stone-800"
            aria-labelledby={`guide-${activeStep}-heading`}
          >
            <h3
              id={`guide-${activeStep}-heading`}
              className="text-sm font-semibold text-stone-900 dark:text-stone-100"
            >
              {activeStepMeta.number}.{' '}
              {activeStep === 'base'
                ? 'Find plain form'
                : activeStep === 'group'
                  ? 'Choose the group'
                  : 'Build the answer'}
            </h3>

            {activeStepResult && (
              <div className="mt-3">
                <StepResult step={activeStepResult} announce resolved={activeStepResolved} />
              </div>
            )}

            {!activeStepResolved && (
              <>
                {activeStepResult && (
                  <p
                    id={`guide-${activeStep}-correction-guidance`}
                    className="mt-3 text-sm font-medium text-stone-700 dark:text-stone-200"
                  >
                    {activeStep === 'group'
                      ? 'Choose the correct group shown above to continue.'
                      : 'Type the correct answer shown above to continue.'}
                  </p>
                )}

                {activeStep === 'group' ? (
                  <div
                    ref={groupChoicesRef}
                    className="mt-3 grid gap-2 sm:grid-cols-3"
                    role="group"
                    aria-label={activeStepResult ? 'Correct the word group' : 'Word group'}
                    aria-describedby={
                      activeStepResult ? `guide-${activeStep}-correction-guidance` : undefined
                    }
                  >
                    {groupOptions.map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        aria-pressed={answers.group === option.id}
                        onClick={() => setAnswers((prev) => ({ ...prev, group: option.id }))}
                        className={`min-h-10 rounded-lg border px-3 py-2 text-sm font-semibold transition ${
                          answers.group === option.id
                            ? 'border-indigo-300 bg-indigo-50 text-indigo-900 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-100'
                            : 'border-stone-200 text-stone-600 hover:bg-stone-50 dark:border-stone-800 dark:text-stone-300 dark:hover:bg-stone-800'
                        }`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                ) : (
                  <label className="mt-3 block">
                    <span className="sr-only">
                      {activeStep === 'base' ? 'Plain form' : 'Final conjugation'}
                    </span>
                    <input
                      ref={(node) => {
                        textInputRefs.current[activeStep] = node;
                      }}
                      value={answers[activeStep]}
                      onCompositionStart={() => {
                        composingRef.current = true;
                      }}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const next =
                          composingRef.current || e.nativeEvent?.isComposing
                            ? raw
                            : toKanaInputValue(raw);
                        setAnswers((prev) => ({ ...prev, [activeStep]: next }));
                      }}
                      onCompositionEnd={(e) => {
                        composingRef.current = false;
                        const next = toKanaInputValue(e.currentTarget.value);
                        setAnswers((prev) => ({ ...prev, [activeStep]: next }));
                      }}
                      aria-label={activeStep === 'base' ? 'Plain form' : 'Final conjugation'}
                      aria-describedby={
                        activeStepResult ? `guide-${activeStep}-correction-guidance` : undefined
                      }
                      placeholder={
                        activeStepResult
                          ? 'Type the correct answer (romaji or kana)...'
                          : activeStep === 'base'
                            ? 'Type dictionary/plain form (romaji or kana)...'
                            : 'Type target conjugation (romaji or kana)...'
                      }
                      lang="ja"
                      autoComplete="off"
                      autoCapitalize="none"
                      autoCorrect="off"
                      enterKeyHint="done"
                      spellCheck={false}
                      className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-lg text-stone-950 transition focus:border-indigo-500 focus-visible:ring-2 focus-visible:ring-indigo-500/40 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-50"
                    />
                  </label>
                )}

                {!activeStepResult && (
                  <div className="mt-2.5 flex gap-2">
                    <button
                      type="button"
                      onClick={() => revealHint(activeStep)}
                      aria-label={`Hint for ${
                        activeStep === 'group'
                          ? 'word group'
                          : activeStep === 'answer'
                            ? 'final answer'
                            : 'plain form'
                      } step`}
                      className="min-h-10 rounded-lg border border-stone-200 px-3 py-2 text-sm font-semibold text-stone-600 transition hover:bg-stone-50 dark:border-stone-800 dark:text-stone-300 dark:hover:bg-stone-800"
                    >
                      Hint
                    </button>
                    <button
                      type="button"
                      onClick={() => revealStep(activeStep)}
                      aria-label={`Reveal ${
                        activeStep === 'group'
                          ? 'word group'
                          : activeStep === 'answer'
                            ? 'final answer'
                            : 'plain form'
                      } step`}
                      className="min-h-10 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800 transition hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200 dark:hover:bg-amber-950/50"
                    >
                      Reveal
                    </button>
                  </div>
                )}

                {hintedSteps[activeStep] && !activeStepResult && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="mt-2 rounded-lg border border-indigo-100 bg-indigo-50/70 px-3 py-2 text-xs text-stone-700 dark:border-indigo-900/50 dark:bg-indigo-950/20 dark:text-stone-300"
                  >
                    <HintText stepId={activeStep} card={card} />
                  </div>
                )}

                {correctionErrors[activeStep] && (
                  <div
                    role="alert"
                    className="mt-2 text-sm font-medium text-rose-700 dark:text-rose-300"
                  >
                    That does not match the correct answer yet. Try it again.
                  </div>
                )}

                <button
                  type="submit"
                  disabled={!activeAnswerFilled}
                  className="mt-3 w-full rounded-lg bg-stone-800 px-3 py-2 text-sm font-semibold text-white transition hover:bg-stone-700 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-indigo-700 dark:hover:bg-indigo-600"
                >
                  <span className="inline-flex items-center justify-center gap-2">
                    <IconCheck className="h-4 w-4" />
                    {activeStepResult
                      ? 'Check correction'
                      : `Check ${activeStepMeta.shortLabel.toLowerCase()}`}
                  </span>
                </button>
              </>
            )}

            {activeStepResolved && (
              <div className="mt-3 space-y-2">
                {!activeStepResult.correct && !activeStepResult.revealed && (
                  <p className="text-sm font-medium text-emerald-700 dark:text-emerald-300">
                    Correction complete. The original miss stays in your Guide history.
                  </p>
                )}
                {activeStepResult.revealed && (
                  <p className="text-sm font-medium text-amber-800 dark:text-amber-300">
                    Answer copied. This step stays recorded as missed in your Guide history.
                  </p>
                )}
                <button
                  ref={continueButtonRef}
                  type="button"
                  onClick={() => continueFromStep(activeStep)}
                  className="min-h-10 w-full rounded-lg bg-stone-800 px-3 py-2 text-sm font-semibold text-white transition hover:bg-stone-700 dark:bg-indigo-700 dark:hover:bg-indigo-600"
                >
                  {activeStepMeta.nextLabel}
                </button>
              </div>
            )}
          </section>
        ) : (
          <section aria-labelledby="guide-card-complete-heading" className="mt-4 space-y-3">
            <div>
              <h3
                id="guide-card-complete-heading"
                className="text-lg font-semibold text-stone-950 dark:text-stone-50"
              >
                Path complete.
              </h3>
              <p className="mt-1 text-sm text-stone-600 dark:text-stone-300">
                This guided card updated Practice progress once.
              </p>
            </div>
            <div className="grid gap-2 sm:grid-cols-3" aria-label="Guide card recap">
              {GUIDE_STEP_IDS.map((id) => (
                <StepResult key={id} step={result.steps[id]} />
              ))}
            </div>
            <div className="rounded-lg border border-stone-200 bg-stone-50 p-3 text-sm text-stone-700 dark:border-stone-800 dark:bg-stone-950/40 dark:text-stone-200">
              <span className="font-semibold">Path:</span>{' '}
              <span lang="ja">{card.expectedBase}</span> → {result.steps.group.expectedLabel} →{' '}
              <span lang="ja">{card.expectedAnswer}</span>
              {result.assisted ? ' · assisted' : ''}
            </div>
            {diagnosticInsight && (
              <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 px-3 py-2 text-xs text-indigo-900 dark:border-indigo-900/60 dark:bg-indigo-950/20 dark:text-indigo-200">
                <span className="font-semibold">Pattern note: </span>
                {diagnosticInsight.message}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-end gap-2">
              {activeGuideFocus && (
                <button
                  type="button"
                  onClick={() =>
                    setTab?.(activeGuideFocus.source === 'learn' ? 'learn' : 'practice')
                  }
                  className="inline-flex min-h-10 items-center justify-center rounded-xl border border-stone-200 px-4 py-2 text-sm font-semibold text-stone-700 transition hover:bg-stone-50 dark:border-stone-700 dark:text-stone-200 dark:hover:bg-stone-800"
                >
                  {activeGuideFocus.source === 'learn' ? 'Back to Learn' : 'Back to Practice'}
                </button>
              )}
              <button
                ref={nextCardButtonRef}
                type="button"
                onClick={nextCard}
                className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-stone-800 px-4 py-2 text-sm font-semibold text-white transition hover:bg-stone-700 dark:bg-indigo-700 dark:hover:bg-indigo-600"
              >
                <IconSpark className="h-4 w-4" />
                {activeGuideFocus ? 'Next word (same form)' : 'Next card'}
              </button>
            </div>
          </section>
        )}

        {!result && (
          <p className="mt-4 text-xs text-stone-500 dark:text-stone-400">
            Each step is checked before the next one unlocks. Practice progress updates after Step
            3.
          </p>
        )}
      </form>
    </div>
  );
}
