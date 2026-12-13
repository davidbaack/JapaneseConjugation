import React, { useEffect } from 'react';
import { IconMic, IconSpark } from '../../components/Icons.jsx';
import ScriptDisplay from '../../components/ScriptDisplay.jsx';
import StickyAction from '../../components/StickyAction.jsx';
import { formDisplay, promptDisplay } from '../../utils/display.js';
import { exerciseMeaningForWord } from '../../utils/exerciseMeaning.js';
import { buildFormationKeysHash } from '../../utils/formationKeys.js';
import { clearMinimalPairPrefs, minimalPairReturnEnabledTypes } from '../../utils/minimalPairs.js';
import { RunAnswerReveal } from './StudyReviewPanels.jsx';

const REVEAL_ACTION_COLORS =
  'border-amber-200 bg-amber-50/100 text-amber-800 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200 dark:hover:bg-amber-900';
import { ANSWER_OUTCOME, answerOutcomeCopy } from '../../utils/answerFeedbackCopy.js';
import {
  practiceSelectionForTypeIds,
  updateStatePracticeSelection,
} from '../../utils/practiceSelection.js';

export function PracticeAnswerTip({
  phase,
  answerMode,
  selfCheckOpen,
  listeningPrompt,
  showPromptText,
  speechRecognitionAvailable,
}) {
  let tip;
  if (phase === 'reviewing') {
    tip = 'Review the answer, then press Enter or choose Next card to continue.';
  } else if (answerMode === 'choice') {
    tip = 'Choose the matching answer (keys 1–4), or use Skip without penalty.';
  } else if (answerMode === 'self-check') {
    tip = selfCheckOpen
      ? 'Compare your answer, then mark Remembered (1) or Missed (2).'
      : 'Recall the answer, reveal it (Space), then mark Remembered or Missed.';
  } else if (answerMode === 'speak') {
    tip = speechRecognitionAvailable
      ? 'Use Speak answer, check what was heard, then check the spoken answer.'
      : 'Speech input is unavailable here. Type the Japanese answer in the field, then check it.';
  } else {
    tip = (
      <>
        Type romaji like <span className="font-mono">tabeta</span>, kana like{' '}
        <span lang="ja">たべた</span>, or kanji like <span lang="ja">食べた</span>. Press Esc to
        skip without penalty.
      </>
    );
  }
  return (
    <div data-testid="practice-answer-tip" className="text-center text-xs text-stone-600">
      Tip:{' '}
      {phase === 'answering' && listeningPrompt && !showPromptText
        ? 'Listen to the prompt; use Replay to hear it again. '
        : ''}
      {tip}
    </div>
  );
}

export function KanaCoachStrip({
  visibleCoachCells,
  kanaMatchDisplay,
  coachStatus,
  coachWrongIndex,
  coachPreview,
  expected,
  reverseDrill,
  showStepHint,
  stepHintButtonLabel = 'Hint',
  hintDisclosure,
}) {
  return (
    <div className="mb-3 rounded-2xl border border-stone-200 bg-stone-50 p-3 dark:border-stone-800 dark:bg-stone-950">
      <div className="flex flex-wrap justify-center gap-1.5" lang="ja">
        {visibleCoachCells.map((cell, i) => {
          const cls =
            kanaMatchDisplay === 'none'
              ? cell.state === 'empty'
                ? 'bg-white dark:bg-stone-900 border-stone-200 dark:border-stone-800 text-stone-300'
                : 'bg-white dark:bg-stone-900 border-stone-300 dark:border-stone-700 text-stone-700 dark:text-stone-300'
              : cell.state === 'correct'
                ? 'bg-emerald-50 border-emerald-300 text-emerald-800 dark:bg-emerald-950/30 dark:border-emerald-800 dark:text-emerald-300'
                : cell.state === 'wrong' || cell.state === 'extra'
                  ? 'bg-rose-50 border-rose-300 text-rose-800 dark:bg-rose-950/30 dark:border-rose-800 dark:text-rose-300'
                  : cell.state === 'pending'
                    ? 'bg-white dark:bg-stone-900 border-stone-300 dark:border-stone-700 text-stone-700 dark:text-stone-300'
                    : cell.state === 'hint'
                      ? 'bg-amber-50 border-amber-300 text-amber-800 dark:bg-amber-950/30 dark:border-amber-800 dark:text-amber-300'
                      : 'bg-white dark:bg-stone-900 border-stone-200 dark:border-stone-800 text-stone-300';
          return (
            <div
              key={i}
              className={`flex h-11 w-10 items-center justify-center rounded-xl border text-xl font-medium tabular-nums transition sm:h-12 sm:w-11 ${cls}`}
            >
              {cell.shown || '\u00b7'}
            </div>
          );
        })}
      </div>
      {kanaMatchDisplay === 'color-count' && coachStatus && (
        <div
          className={`mt-2 text-center text-xs ${
            coachWrongIndex >= 0
              ? 'text-rose-700'
              : coachPreview === expected
                ? 'text-emerald-700'
                : 'text-stone-600'
          }`}
        >
          {coachStatus}
        </div>
      )}
      {!reverseDrill && (
        <div className="mt-2 flex flex-col items-center gap-1">
          <button
            onClick={showStepHint}
            className="inline-flex items-center gap-1 text-xs text-indigo-600 transition hover:text-indigo-700 dark:text-indigo-400 dark:hover:text-indigo-300"
          >
            <IconSpark className="h-3 w-3" />
            {stepHintButtonLabel}
          </button>
          {hintDisclosure}
        </div>
      )}
    </div>
  );
}

export function AnswerInputPanel({
  phase,
  transformationMode,
  transformationActionLabel,
  targetTypeInfo,
  answerTaskDetails,
  sourceTypeInfo,
  transformationSupportText,
  transformationContractText,
  taskLabel,
  current,
  practicePrefs,
  transformationRoute,
  minimalPairSetForCurrent,
  activeMinimalPairSet,
  reviewsDone,
  setPracticePrefs,
  setState,
  answerMode,
  selfCheckOpen,
  setSelfCheckOpen,
  skipCurrent,
  expectedView,
  practicedType,
  targetEnglish,
  gradeSelfCheck,
  inputRef,
  answer,
  setAnswer,
  setSpeechError,
  submit,
  speechListening,
  speechMatch,
  speechRecognitionAvailable,
  startSpeechAnswer,
  speechError,
  revealAnswer,
  reverseDrill,
  choices,
  hideEnglishMeaning,
  guidedKana,
  visibleCoachCells,
  kanaMatchDisplay,
  coachStatus,
  coachWrongIndex,
  coachPreview,
  expected,
  showStepHint,
  stepHintButtonLabel,
  hintDisclosure,
  answerComposingRef,
  updateAnswerFromInput,
  commitAnswerComposition,
  answerInputClassName,
  revealNextKana,
  coachRevealed,
  expectedKanaCount,
  liveKana,
  liveStatus,
  answerFeedbackClassName,
  revealKanaHint,
  liveKanaHelpEnabled,
  wasCorrect,
  wasCorrected,
  reviewRecord,
  contextStats,
  geminiKey,
  nextButtonRef,
  wordSweep,
  openGuideForReviewRule,
  openLabForReviewRoute,
  setTab,
  openLearnForRuleRecord,
  autoAdvanceCorrect,
  onSpeakAnswer = undefined,
  sentencePrompt = null,
}) {
  const answerInputId = transformationMode ? 'transformation-answer' : 'practice-answer';
  const fillOnlyBlank =
    sentencePrompt?.mode === 'forward-cloze' &&
    !!sentencePrompt.cloze &&
    !transformationMode &&
    !reverseDrill &&
    !minimalPairSetForCurrent;
  const answerLabel = fillOnlyBlank ? 'Fill only the blank' : 'Answer';
  const inlineKanaButton = !transformationMode && !reverseDrill;
  const answerRowClass = inlineKanaButton
    ? 'relative flex items-center'
    : 'flex items-center gap-2';
  const answerFieldClass = inlineKanaButton
    ? `${answerInputClassName} px-14 max-[359px]:placeholder:text-sm`
    : `${answerInputClassName} px-4`;
  const kanaButtonPositionClass = inlineKanaButton ? 'absolute end-1' : 'shrink-0';

  function handleAnswerKeyDown(event) {
    const { isComposing, keyCode } = event.nativeEvent;
    if (answerComposingRef.current || isComposing || keyCode === 229) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      if (answer.trim()) submit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      skipCurrent();
    }
  }

  // Keyboard shortcuts for Choose (1–4, Esc) and Self-check (Space/Enter, 1/2, Esc).
  useEffect(() => {
    if (phase !== 'answering') return undefined;
    if (answerMode !== 'choice' && answerMode !== 'self-check') return undefined;
    const onKeyDown = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target;
      if (
        target instanceof window.HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        skipCurrent();
        return;
      }
      if (answerMode === 'choice' && /^[1-9]$/.test(e.key)) {
        const index = Number(e.key) - 1;
        if (index < choices.length) {
          e.preventDefault();
          const picked = choices[index];
          submit(reverseDrill ? picked.dict : picked);
        }
        return;
      }
      if (answerMode === 'self-check') {
        if (!selfCheckOpen && (e.key === ' ' || e.key === 'Enter')) {
          if (target instanceof window.HTMLElement && target.tagName === 'BUTTON') return;
          e.preventDefault();
          setSelfCheckOpen(true);
        } else if (selfCheckOpen) {
          if (e.key === '1' || e.key.toLowerCase() === 'y') {
            e.preventDefault();
            gradeSelfCheck(true, 'Remembered');
          } else if (e.key === '2' || e.key.toLowerCase() === 'n') {
            e.preventDefault();
            gradeSelfCheck(false, 'Missed');
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    answerMode,
    choices,
    gradeSelfCheck,
    phase,
    reverseDrill,
    selfCheckOpen,
    setSelfCheckOpen,
    skipCurrent,
    submit,
  ]);

  if (phase === 'loading') return null;

  return phase === 'answering' ? (
    <>
      <div className="flex justify-center mb-4">
        {transformationMode ? (
          <div className="max-w-full px-2 text-center">
            <div className="text-[10px] font-semibold uppercase text-indigo-600 dark:text-indigo-300">
              {transformationActionLabel}
            </div>
            <div className="mt-1 text-[10px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
              Target form
            </div>
            <div className="mt-1 inline-flex max-w-full flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-2xl bg-indigo-600 px-5 py-3 text-white shadow-lg shadow-indigo-950/20 dark:bg-indigo-500/95">
              <span className="text-xl sm:text-2xl font-bold leading-tight">
                {targetTypeInfo.label}
              </span>
              {answerTaskDetails.sub && (
                <span
                  className="rounded-lg bg-white/15 px-2 py-1 text-base sm:text-lg font-semibold leading-tight"
                  lang="ja"
                >
                  {answerTaskDetails.sub}
                </span>
              )}
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs text-stone-600 dark:text-stone-400">
              <span>Starting form: {sourceTypeInfo.label}</span>
              <span aria-hidden="true" className="text-indigo-600 dark:text-indigo-400">
                →
              </span>
              <span>Target cue: {transformationSupportText}</span>
            </div>
            <p className="mx-auto mt-2 max-w-xl text-xs leading-relaxed text-stone-600 dark:text-stone-400">
              {transformationContractText}
            </p>
          </div>
        ) : (
          <div className="inline-flex max-w-full flex-wrap items-center justify-center gap-2 px-4 py-2 rounded-full bg-indigo-100 dark:bg-indigo-900/50 border border-indigo-200 dark:border-indigo-800/60 shadow-sm">
            <span className="text-sm font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
              {taskLabel}
            </span>
            {answerTaskDetails.sub && (
              <span className="text-sm text-indigo-600 dark:text-indigo-400 font-medium" lang="ja">
                {answerTaskDetails.sub}
              </span>
            )}
            {answerTaskDetails.supportText ? (
              <span className="text-xs text-indigo-600 dark:text-indigo-500">
                · {answerTaskDetails.supportText}
              </span>
            ) : null}
            {current.ruleLabel && practicePrefs.showWordCategory && (
              <span className="text-xs text-indigo-600 dark:text-indigo-500">
                · {current.ruleLabel}
              </span>
            )}
          </div>
        )}
        <div className="sr-only">{transformationMode ? transformationRoute : taskLabel}</div>
      </div>
      {minimalPairSetForCurrent && (
        <div className="mb-3 flex items-center justify-between gap-2 rounded-full border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/20 px-3 py-1.5 text-xs text-emerald-800 dark:text-emerald-200">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold uppercase tracking-wider">
              {activeMinimalPairSet ? 'Minimal pair' : 'Contrast'}
            </span>
            <span>{minimalPairSetForCurrent.label}</span>
            {reviewsDone > 0 && (
              <span className="tabular-nums opacity-70">{reviewsDone} answered</span>
            )}
          </div>
          {activeMinimalPairSet && (
            <button
              onClick={() => {
                if (setPracticePrefs) setPracticePrefs(clearMinimalPairPrefs(practicePrefs));
                if (setState) {
                  const enabledTypes = minimalPairReturnEnabledTypes(practicePrefs);
                  setState((prev) =>
                    updateStatePracticeSelection(
                      prev,
                      practiceSelectionForTypeIds(
                        enabledTypes || prev.enabledTypes,
                        prev.practiceSelection,
                      ),
                    ),
                  );
                }
              }}
              className="ml-1 font-bold leading-none hover:text-emerald-950 dark:hover:text-emerald-100 transition"
              aria-label="End minimal pair drill"
              title="End drill"
            >
              ×
            </button>
          )}
        </div>
      )}
      {fillOnlyBlank && (answerMode === 'choice' || answerMode === 'self-check') && (
        <p className="mb-2 text-left text-xs font-semibold text-stone-600 dark:text-stone-400">
          Fill only the blank
        </p>
      )}
      {answerMode === 'self-check' ? (
        <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-950 p-4">
          <div className="text-xs uppercase tracking-wider text-indigo-600 dark:text-indigo-400 font-semibold mb-2">
            Self-check deck
          </div>
          {!selfCheckOpen ? (
            <>
              <p className="text-sm text-stone-600 dark:text-stone-400 mb-3">
                Say or write the answer on your own, then reveal it and grade honestly.
              </p>
              <StickyAction className="mt-3" dock flowOnMobile={transformationMode}>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => setSelfCheckOpen(true)}
                    className="py-2.5 bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-600 text-white rounded-xl font-medium transition"
                  >
                    Reveal answer
                  </button>
                  <button
                    onClick={skipCurrent}
                    className="py-2.5 border border-stone-200 bg-white hover:bg-stone-50 text-stone-600 rounded-xl font-medium dark:bg-stone-900 dark:border-stone-800 dark:text-stone-300 transition"
                  >
                    Skip without penalty
                  </button>
                </div>
              </StickyAction>
            </>
          ) : (
            <>
              <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 px-3 py-3">
                <div className="text-[11px] uppercase tracking-wider text-stone-600 mb-1">
                  Answer
                </div>
                <ScriptDisplay
                  view={expectedView}
                  word={current.verb}
                  type={practicedType}
                  colorHighlight={practicePrefs.colorCodeConjugations !== false}
                  className="text-2xl font-semibold text-stone-900 dark:text-stone-100"
                  subClassName="text-xs text-stone-600 mt-1"
                />
                <div className="text-xs text-stone-600 mt-2">{targetEnglish}</div>
              </div>
              <StickyAction className="mt-3" dock flowOnMobile={transformationMode}>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => gradeSelfCheck(true, 'Remembered')}
                    className="py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-medium transition"
                  >
                    Remembered
                  </button>
                  <button
                    onClick={() => gradeSelfCheck(false, 'Missed')}
                    className="py-2.5 border border-rose-200 bg-rose-50/100 hover:bg-rose-100 text-rose-800 dark:border-rose-700 dark:bg-rose-950 dark:text-rose-200 dark:hover:bg-rose-900 rounded-xl text-sm font-medium transition"
                  >
                    Missed
                  </button>
                </div>
              </StickyAction>
            </>
          )}
        </div>
      ) : answerMode === 'speak' ? (
        <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-950 p-4">
          <label
            htmlFor="spoken-answer"
            className="mb-2 block text-xs font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400"
          >
            {answerLabel}
          </label>
          <div className="grid sm:grid-cols-[minmax(0,1fr)_auto] gap-3 items-start">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <input
                  ref={inputRef}
                  id="spoken-answer"
                  type="text"
                  value={answer}
                  onChange={(e) => {
                    setSpeechError('');
                    setAnswer(e.target.value);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (answer.trim()) submit(answer, { spoken: true });
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      skipCurrent();
                    }
                  }}
                  placeholder="Heard Japanese answer..."
                  className="w-full min-w-0 px-4 py-3 text-xl text-center border-2 border-stone-200 dark:border-stone-800 rounded-xl bg-white dark:bg-stone-950 text-stone-800 dark:text-stone-100 focus:border-indigo-500 focus-visible:ring-2 focus-visible:ring-indigo-500/40 transition"
                  lang="ja"
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  enterKeyHint="done"
                  spellCheck="false"
                />
              </div>
              <div className="mt-2 min-h-5 text-xs">
                {speechListening ? (
                  <span role="status" className="text-indigo-600 dark:text-indigo-400">
                    Listening for Japanese...
                  </span>
                ) : speechMatch ? (
                  <span
                    className={
                      speechMatch.ok
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-stone-600 dark:text-stone-400'
                    }
                  >
                    {speechMatch.ok
                      ? 'Exact match heard.'
                      : speechMatch.score !== null
                        ? `Closest match ${speechMatch.score}%.`
                        : ''}
                  </span>
                ) : speechRecognitionAvailable ? (
                  <span className="text-stone-600 dark:text-stone-400">Microphone ready.</span>
                ) : (
                  <span className="text-amber-700 dark:text-amber-400">
                    Speech input is not available in this browser.
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => startSpeechAnswer()}
              disabled={!speechRecognitionAvailable}
              className={`min-h-12 px-4 py-3 rounded-xl font-medium transition inline-flex items-center justify-center gap-2 ${
                speechListening
                  ? 'bg-rose-600 hover:bg-rose-700 text-white'
                  : 'bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-40 disabled:hover:bg-indigo-600'
              }`}
            >
              <IconMic className="w-4 h-4" />
              {speechListening ? 'Stop listening' : 'Speak answer'}
            </button>
          </div>
          {speechError && (
            <div
              role="alert"
              className="mt-3 rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-950/20 px-3 py-2 text-sm text-amber-800 dark:text-amber-300"
            >
              {speechError}
            </div>
          )}
          <StickyAction className="mt-3" dock flowOnMobile={transformationMode}>
            <button
              onClick={() => submit(answer, { spoken: true })}
              disabled={!answer.trim()}
              className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-medium shadow-lg transition disabled:opacity-40"
            >
              Check spoken answer
            </button>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button
                onClick={revealAnswer}
                className={`py-2 border rounded-xl text-sm font-medium transition ${REVEAL_ACTION_COLORS}`}
              >
                Reveal
              </button>
              <button
                onClick={skipCurrent}
                className="py-2 border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 hover:bg-stone-50 dark:hover:bg-stone-800 text-stone-600 dark:text-stone-300 rounded-xl text-sm font-medium transition"
              >
                Skip
              </button>
            </div>
          </StickyAction>
        </div>
      ) : answerMode === 'choice' ? (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {reverseDrill
              ? choices.map((w, idx) => {
                  const cv = promptDisplay(w, null, practicePrefs);
                  return (
                    <button
                      key={w.dict + ':' + w.reading}
                      type="button"
                      onClick={() => submit(w.dict)}
                      className="relative min-h-14 px-3 py-3 border-2 border-stone-200 dark:border-stone-800 hover:border-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/20 rounded-xl text-xl text-stone-800 dark:text-stone-200 transition"
                    >
                      <span
                        aria-hidden="true"
                        className="hidden sm:inline-flex absolute left-2.5 top-2.5 h-5 w-5 items-center justify-center rounded border border-stone-200 bg-stone-50 text-[11px] font-semibold tabular-nums text-stone-500 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-400"
                      >
                        {idx + 1}
                      </span>
                      <ScriptDisplay
                        view={cv}
                        className="text-xl"
                        subClassName="text-xs text-stone-600 dark:text-stone-400 mt-1"
                      />
                      {!hideEnglishMeaning && (
                        <div className="mt-1 text-xs text-stone-600 dark:text-stone-400">
                          {exerciseMeaningForWord(w)}
                        </div>
                      )}
                    </button>
                  );
                })
              : choices.map((c, idx) => {
                  const cv = formDisplay(c, practicePrefs);
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => submit(c)}
                      className="relative min-h-14 px-3 py-3 border-2 border-stone-200 dark:border-stone-800 hover:border-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/20 rounded-xl text-xl text-stone-800 dark:text-stone-200 transition"
                    >
                      <span
                        aria-hidden="true"
                        className="hidden sm:inline-flex absolute left-2.5 top-2.5 h-5 w-5 items-center justify-center rounded border border-stone-200 bg-stone-50 text-[11px] font-semibold tabular-nums text-stone-500 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-400"
                      >
                        {idx + 1}
                      </span>
                      <ScriptDisplay
                        view={cv}
                        className="text-xl"
                        subClassName="text-xs text-stone-600 dark:text-stone-400 mt-1"
                      />
                    </button>
                  );
                })}
          </div>
          <div className="grid sm:grid-cols-2 gap-2 mt-3">
            <button
              onClick={revealAnswer}
              className={`py-2.5 border rounded-xl font-medium transition ${REVEAL_ACTION_COLORS}`}
            >
              I don't know
            </button>
            <button
              onClick={skipCurrent}
              className="py-2.5 border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 hover:bg-stone-50 dark:hover:bg-stone-800 text-stone-600 dark:text-stone-300 rounded-xl font-medium transition"
            >
              Skip without penalty
            </button>
          </div>
        </>
      ) : guidedKana ? (
        <>
          <KanaCoachStrip
            visibleCoachCells={visibleCoachCells}
            kanaMatchDisplay={kanaMatchDisplay}
            coachStatus={coachStatus}
            coachWrongIndex={coachWrongIndex}
            coachPreview={coachPreview}
            expected={expected}
            reverseDrill={reverseDrill}
            showStepHint={showStepHint}
            stepHintButtonLabel={stepHintButtonLabel}
            hintDisclosure={hintDisclosure}
          />
          <label
            htmlFor={answerInputId}
            className="mb-1.5 block text-left text-xs font-semibold uppercase tracking-wide text-stone-600 dark:text-stone-400"
          >
            {answerLabel}
          </label>
          <div className={answerRowClass}>
            <input
              ref={inputRef}
              id={answerInputId}
              type="text"
              value={answer}
              onCompositionStart={() => {
                answerComposingRef.current = true;
              }}
              onChange={(e) =>
                updateAnswerFromInput(e, {
                  trackKanaMistake: kanaMatchDisplay !== 'none',
                })
              }
              onCompositionEnd={(e) =>
                commitAnswerComposition(e, {
                  trackKanaMistake: kanaMatchDisplay !== 'none',
                })
              }
              onKeyDown={handleAnswerKeyDown}
              placeholder={reverseDrill ? 'Type dictionary form...' : 'Type romaji or kana...'}
              className={answerFieldClass}
              lang="ja"
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              enterKeyHint="done"
              spellCheck="false"
            />
            {!reverseDrill && (
              <button
                type="button"
                onClick={revealNextKana}
                disabled={coachRevealed >= expectedKanaCount || phase !== 'answering'}
                aria-label="Reveal next kana"
                title="Reveal next kana"
                className={`${kanaButtonPositionClass} inline-flex h-12 w-12 items-center justify-center rounded-xl border border-indigo-200 bg-white text-indigo-600 transition hover:bg-indigo-50 disabled:opacity-40 dark:border-indigo-900 dark:bg-stone-900 dark:text-indigo-300 dark:hover:bg-indigo-950/40`}
              >
                <IconSpark className="w-4 h-4" />
              </button>
            )}
          </div>
          {liveKana && liveStatus && (
            <div
              role="status"
              aria-live="polite"
              className={`mt-2 min-h-5 text-center text-xs ${answerFeedbackClassName}`}
            >
              {liveStatus}
            </div>
          )}
          <StickyAction className="mt-3" dock flowOnMobile={transformationMode}>
            <button
              onClick={() => submit()}
              disabled={!answer.trim()}
              className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-medium shadow-lg transition disabled:opacity-40"
            >
              Check (Enter)
            </button>
            <div className="mt-2 grid grid-cols-3 gap-2">
              <button
                onClick={revealKanaHint}
                disabled={coachRevealed >= expectedKanaCount || phase !== 'answering'}
                className="py-2 border border-stone-200 dark:border-stone-800 hover:bg-white dark:hover:bg-stone-800 text-stone-600 dark:text-stone-300 disabled:opacity-40 rounded-xl text-sm"
              >
                Hint
              </button>
              <button
                onClick={revealAnswer}
                className={`py-2 border rounded-xl text-sm ${REVEAL_ACTION_COLORS}`}
              >
                Reveal
              </button>
              <button
                onClick={skipCurrent}
                className="py-2 border border-stone-200 dark:border-stone-800 hover:bg-white dark:hover:bg-stone-800 text-stone-600 dark:text-stone-300 rounded-xl text-sm"
              >
                Skip
              </button>
            </div>
          </StickyAction>
        </>
      ) : (
        <>
          <StickyAction
            className="mt-1"
            dock
            flowOnMobile={transformationMode}
            flowUntilKeyboardOnMobile={!transformationMode}
          >
            <label
              htmlFor={answerInputId}
              className="mb-1.5 block text-left text-xs font-semibold uppercase tracking-wide text-stone-600 dark:text-stone-400"
            >
              {answerLabel}
            </label>
            <div className={answerRowClass}>
              <input
                ref={inputRef}
                id={answerInputId}
                type="text"
                value={answer}
                onCompositionStart={() => {
                  answerComposingRef.current = true;
                }}
                onChange={(e) =>
                  updateAnswerFromInput(e, {
                    trackKanaMistake: liveKanaHelpEnabled,
                  })
                }
                onCompositionEnd={(e) =>
                  commitAnswerComposition(e, {
                    trackKanaMistake: liveKanaHelpEnabled,
                  })
                }
                onKeyDown={handleAnswerKeyDown}
                placeholder={reverseDrill ? 'Type dictionary form...' : 'Type romaji or kana...'}
                className={answerFieldClass}
                lang="ja"
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                enterKeyHint="done"
                spellCheck="false"
              />
              {!reverseDrill && (
                <button
                  type="button"
                  onClick={revealNextKana}
                  disabled={coachRevealed >= expectedKanaCount || phase !== 'answering'}
                  aria-label="Reveal next kana"
                  title="Reveal next kana (counts as assisted)"
                  className={`${kanaButtonPositionClass} inline-flex h-12 w-12 items-center justify-center rounded-xl border border-indigo-200 bg-white text-indigo-700 transition hover:bg-indigo-50 disabled:opacity-40 dark:border-indigo-900 dark:bg-stone-900 dark:text-indigo-300 dark:hover:bg-indigo-950/40`}
                >
                  <IconSpark className="w-4 h-4" />
                </button>
              )}
            </div>
            {liveKana && liveStatus && (
              <div
                role="status"
                aria-live="polite"
                className={`mt-2 min-h-5 text-center text-xs ${answerFeedbackClassName}`}
              >
                {liveStatus}
              </div>
            )}
            <button
              type="button"
              onClick={() => submit()}
              disabled={!answer.trim()}
              className="mt-2.5 w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-medium shadow-sm transition disabled:opacity-40"
            >
              Check (Enter)
            </button>
            <div className={`mt-2 grid gap-2 ${!reverseDrill ? 'grid-cols-3' : 'grid-cols-2'}`}>
              {!reverseDrill && (
                <button
                  type="button"
                  onClick={showStepHint}
                  className="min-h-10 py-2 border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-900 hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-600 dark:text-stone-300 rounded-xl text-sm font-medium transition"
                >
                  {stepHintButtonLabel}
                </button>
              )}
              <button
                type="button"
                onClick={revealAnswer}
                className={`min-h-10 py-2 border rounded-xl text-sm font-medium transition ${REVEAL_ACTION_COLORS}`}
              >
                Reveal
              </button>
              <button
                type="button"
                onClick={skipCurrent}
                className="min-h-10 py-2 border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-900 hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-600 dark:text-stone-300 rounded-xl text-sm font-medium transition"
              >
                Skip
              </button>
            </div>
          </StickyAction>
          {hintDisclosure}
        </>
      )}
    </>
  ) : (
    <>
      <span role="status" aria-live="polite" className="sr-only">
        {wasCorrect
          ? answerOutcomeCopy(ANSWER_OUTCOME.correct)
          : wasCorrected
            ? answerOutcomeCopy(ANSWER_OUTCOME.assisted)
            : answerOutcomeCopy(ANSWER_OUTCOME.missed)}
      </span>
      <RunAnswerReveal
        record={reviewRecord}
        contextStats={contextStats}
        geminiKey={geminiKey}
        actionButtonRef={nextButtonRef}
        onOpenGuide={wordSweep ? null : openGuideForReviewRule}
        onOpenLab={wordSweep ? null : openLabForReviewRoute}
        onOpenLearn={
          wordSweep
            ? null
            : (groupId, rowShiftVisual) => {
                window.location.hash = groupId
                  ? `lesson-${groupId}`
                  : buildFormationKeysHash(rowShiftVisual);
                setTab('learn');
              }
        }
        onOpenLearnFocus={wordSweep ? null : openLearnForRuleRecord}
        onTryAnother={() => submit()}
        onSpeakAnswer={onSpeakAnswer}
        autoAdvanceHint={wasCorrect && autoAdvanceCorrect}
      />
    </>
  );
}
