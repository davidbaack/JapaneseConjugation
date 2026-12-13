import React, { useState } from 'react';
import {
  IconArrowRight,
  IconBook,
  IconChat,
  IconCheck,
  IconChevronDown,
  IconList,
  IconSpark,
  IconVolume,
  IconX,
} from '../../components/Icons.jsx';
import ScriptDisplay, { ScriptDisplayParts } from '../../components/ScriptDisplay.jsx';
import StickyAction from '../../components/StickyAction.jsx';
import { ConjugationBreakdown } from '../../components/ConjugationBreakdown.jsx';
import { ChatPanel } from '../../components/ChatPanel.jsx';
import { lessonForType } from '../../data/lessonContent.js';
import { DEFAULT_PREFS } from '../../data/defaults.js';
import { formDisplay, promptDisplay } from '../../utils/display.js';
import { exerciseEnglishForForm } from '../../utils/exerciseMeaning.js';
import { toHiragana } from '../../utils/romaji.js';
import { getConjugationDebugInfo } from '../../utils/conjugatorExplain.js';
import { labRouteForMistakePattern } from '../../utils/mistakeDiagnosis.js';
import { kanaCoachCells } from '../../utils/kanaCoach.js';
import {
  ANSWER_OUTCOME,
  answerOutcomeCopy,
  buildMistakeExplanation,
} from '../../utils/answerFeedbackCopy.js';
import { accuracyForTotals, evidenceLabelForTotals } from '../../utils/practiceStats.js';
import { sentenceBlankFeedback } from '../../utils/sentencePrompt.js';
import { resolveDisplayScripts } from '../../utils/practicePrefs.js';

function ReviewDisclosure({
  tone = 'stone',
  summary,
  children,
  hintLabel = 'More',
  defaultOpen = true,
}) {
  const toneClass =
    tone === 'rose'
      ? 'border-rose-200 dark:border-rose-900/60 bg-white/70 dark:bg-stone-950/50'
      : tone === 'emerald'
        ? 'border-emerald-200 dark:border-emerald-900/60 bg-white/70 dark:bg-stone-950/50'
        : 'border-stone-200 dark:border-stone-800 bg-white/70 dark:bg-stone-950/50';

  return (
    <details open={defaultOpen} className={`group rounded-xl border ${toneClass} px-3 py-2`}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-stone-800 dark:text-stone-100 [&::-webkit-details-marker]:hidden">
        <span className="inline-flex items-center gap-2">
          <span>{summary}</span>
          {hintLabel && (
            <span className="text-xs font-medium text-stone-600 dark:text-stone-400">
              {hintLabel}
            </span>
          )}
        </span>
        <IconChevronDown className="h-4 w-4 shrink-0 text-stone-500 transition-transform group-open:rotate-180 dark:text-stone-400" />
      </summary>
      <div className="mt-3 space-y-2.5">{children}</div>
    </details>
  );
}

function ReviewChatSection({ tone = 'stone', chatOpen, onOpen, children }) {
  const toneClass =
    tone === 'rose'
      ? 'border-rose-200 dark:border-rose-900/60 bg-white/70 dark:bg-stone-950/50'
      : tone === 'emerald'
        ? 'border-emerald-200 dark:border-emerald-900/60 bg-white/70 dark:bg-stone-950/50'
        : 'border-stone-200 dark:border-stone-800 bg-white/70 dark:bg-stone-950/50';
  const buttonClass =
    tone === 'rose'
      ? 'border-rose-200 text-rose-700 hover:bg-rose-100/50 dark:border-rose-900 dark:text-rose-400 dark:hover:bg-rose-950/50'
      : tone === 'emerald'
        ? 'border-emerald-200 text-emerald-700 hover:bg-emerald-100/50 dark:border-emerald-900 dark:text-emerald-400 dark:hover:bg-emerald-950/50'
        : 'border-stone-200 text-stone-700 hover:bg-stone-100/50 dark:border-stone-800 dark:text-stone-300 dark:hover:bg-stone-900/60';

  return (
    <section className={`rounded-xl border ${toneClass} px-3 py-2`}>
      <div className="text-sm font-semibold text-stone-800 dark:text-stone-100">
        Follow-up chat with AI
      </div>
      {!chatOpen ? (
        <button
          type="button"
          onClick={onOpen}
          aria-expanded={chatOpen}
          className={`mt-3 flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl border py-2 text-sm transition ${buttonClass}`}
        >
          <IconChat className="h-4 w-4" /> Chat about this
        </button>
      ) : (
        <div className="mt-3">{children}</div>
      )}
    </section>
  );
}

function snapshotPracticePrefs(prefs = DEFAULT_PREFS) {
  return {
    ...prefs,
    wordGroups: Array.isArray(prefs.wordGroups) ? [...prefs.wordGroups] : prefs.wordGroups,
    wordListIds: Array.isArray(prefs.wordListIds) ? [...prefs.wordListIds] : prefs.wordListIds,
    wordTypes: Array.isArray(prefs.wordTypes) ? [...prefs.wordTypes] : prefs.wordTypes,
    autoAdvanceCorrectByAnswerForm: prefs.autoAdvanceCorrectByAnswerForm
      ? { ...prefs.autoAdvanceCorrectByAnswerForm }
      : prefs.autoAdvanceCorrectByAnswerForm,
  };
}

const CARD_ORIGIN_META = {
  new: {
    label: 'New',
    detail: 'First time for this word-form',
    chipClass:
      'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900/70 dark:bg-sky-950/30 dark:text-sky-300',
    detailClass: 'text-sky-700 dark:text-sky-300',
  },
  missed: {
    label: 'Previously missed',
    detail: 'Missed earlier',
    chipClass:
      'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/70 dark:bg-amber-950/30 dark:text-amber-300',
    detailClass: 'text-amber-700 dark:text-amber-300',
  },
  review: {
    label: 'Review',
    detail: 'Seen before',
    chipClass:
      'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-900/70 dark:bg-indigo-950/30 dark:text-indigo-300',
    detailClass: 'text-indigo-700 dark:text-indigo-300',
  },
};

function cardOriginForStudyCard(card) {
  if (card?.selectionOrigin === 'missed') return 'missed';
  if (card?.selectionOrigin === 'new') return 'new';
  if (card?.selectionOrigin === 'review') return 'review';
  return card?.card ? 'review' : 'new';
}

function cardOriginMeta(origin) {
  return CARD_ORIGIN_META[origin] || CARD_ORIGIN_META.review;
}

function withCardOrigin(card, origin) {
  if (!card) return card;
  return { ...card, selectionOrigin: origin || cardOriginForStudyCard(card) };
}

function PromotedRuleCard({ debug }) {
  if (!debug?.rule?.short) return null;
  const formula =
    debug.formula?.expression && debug.formula.expression !== debug.result
      ? debug.formula.expression
      : '';

  return (
    <section className="mt-3 rounded-xl border border-indigo-200 bg-indigo-50/80 px-3 py-2.5 shadow-sm dark:border-indigo-900/60 dark:bg-indigo-950/20">
      <div className="text-[11px] font-semibold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
        Rule to apply
      </div>
      <div className="mt-1 text-lg font-semibold text-indigo-950 dark:text-indigo-100" lang="ja">
        {debug.rule.short}
      </div>
      {debug.rule.detail && (
        <div className="mt-1 text-sm leading-relaxed text-stone-700 dark:text-stone-300">
          {debug.rule.detail}
        </div>
      )}
      {formula && (
        <div
          className="mt-2 rounded-lg border border-white/70 bg-white/75 px-2 py-1.5 text-center font-mono text-sm text-stone-900 dark:border-stone-800 dark:bg-stone-900/75 dark:text-stone-100"
          lang="ja"
        >
          {formula}
        </div>
      )}
    </section>
  );
}

function buildMissedExplanation({ record, minimalPairFeedback, diagnostic, debug }) {
  if (!record || record.correct) return null;

  if (minimalPairFeedback) {
    const masu = minimalPairFeedback.masuDiagnostic;
    return {
      title: 'Why it missed',
      body: masu
        ? `${minimalPairFeedback.label}. ${masu.dict} -> ${masu.politeSurface}. ${masu.contrast}`
        : `${minimalPairFeedback.label}. ${minimalPairFeedback.intro}`,
    };
  }

  if (!record.revealedMiss) {
    const mistake = debug?.mistake;
    const explanation = buildMistakeExplanation({ diagnostic, mistake });
    if (explanation) return explanation;
  }

  return null;
}

function debugInfoForReviewRecord(record, reviewSubmittedAnswer) {
  if (!record || record.reverseDrill || !record.word || !record.practicedType) return null;
  try {
    return getConjugationDebugInfo(record.word, record.practicedType, reviewSubmittedAnswer);
  } catch {
    return null;
  }
}

function labRouteFromDebugMistake(mistake) {
  if (mistake?.kind === 'group') {
    return { tool: 'classify', toolLabel: 'Groups' };
  }
  if (mistake?.kind === 'onbin') {
    return { tool: 'endings', toolLabel: 'Ending Lab' };
  }
  return null;
}

export function reviewFeedbackActionForRecord(
  record,
  {
    canOpenGuide = true,
    canOpenLab = true,
    canOpenLearn = true,
    preferTryAnother = false,
    relatedLesson = null,
    reviewSubmittedAnswer = '',
  } = {},
) {
  if (!record || record.correct || record.wasCorrected || preferTryAnother) {
    return { kind: 'try', label: 'Next card' };
  }

  const debug = debugInfoForReviewRecord(record, reviewSubmittedAnswer);
  const labRoute =
    labRouteForMistakePattern(record.diagnosis) || labRouteFromDebugMistake(debug?.mistake);
  if (canOpenLab && labRoute) {
    return { kind: 'drill', label: 'Drill the trap', route: labRoute };
  }

  if (canOpenGuide && (debug?.rowShiftVisual || debug?.mistake)) {
    return { kind: 'guide', label: 'Open Guide for this rule' };
  }

  if (canOpenLearn && relatedLesson) {
    return { kind: 'lesson', label: 'Review lesson', lesson: relatedLesson };
  }

  return { kind: 'try', label: 'Next card' };
}

function ReviewFeedbackAction({ action, onClick }) {
  if (!action?.label || !onClick) return null;
  const Icon =
    action.kind === 'lesson'
      ? IconBook
      : action.kind === 'drill'
        ? IconSpark
        : action.kind === 'guide'
          ? IconList
          : IconArrowRight;
  const toneClass =
    action.kind === 'try'
      ? 'border-stone-800 bg-stone-800 text-white hover:bg-stone-700 dark:border-stone-200 dark:bg-stone-200 dark:text-stone-900 dark:hover:bg-stone-100'
      : 'border-indigo-200 bg-white text-indigo-700 hover:border-indigo-300 hover:bg-indigo-50 dark:border-indigo-900 dark:bg-stone-950 dark:text-indigo-200 dark:hover:bg-indigo-950/30';

  return (
    <div className="mt-4 border-t border-stone-200/70 pt-3 text-left dark:border-stone-800/70">
      <button
        type="button"
        onClick={onClick}
        className={`inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold shadow-sm transition ${toneClass}`}
      >
        <Icon className="h-4 w-4" />
        {action.label}
      </button>
    </div>
  );
}

function GuideReviewPrompt({ onClick }) {
  if (!onClick) return null;

  return (
    <div className="mt-4 border-t border-stone-200/60 pt-3 text-left dark:border-stone-800/60">
      <div className="text-sm font-semibold text-stone-900 dark:text-stone-100">
        Walk through this form in Guide
      </div>
      <div className="mt-1 text-xs text-stone-600 dark:text-stone-400">
        Drills this same word and target form: plain form, word group, final answer.
      </div>
      <button
        type="button"
        onClick={onClick}
        className="mt-2 inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-3 py-2 text-sm font-semibold text-indigo-700 transition hover:border-indigo-300 hover:bg-indigo-50 dark:border-indigo-900 dark:bg-stone-950 dark:text-indigo-300 dark:hover:bg-indigo-950/30"
      >
        <IconList className="h-4 w-4" />
        Open Guide for this rule
      </button>
    </div>
  );
}

function guideFocusOptionsForReview(record) {
  const submittedAnswer = record.reviewChoiceLabel
    ? record.reviewChoiceLabel
    : record.revealedMiss
      ? "I don't know"
      : String(record.submittedAnswer || '').trim();
  const sourceTypeId = record.promptType || 'dictionary';
  return {
    sourceTypeId,
    sourceForm: record.promptForm || '',
    submittedAnswer,
    expectedAnswer: record.expected || '',
    missed: !record.correct,
    formToForm: sourceTypeId !== 'dictionary',
  };
}

function SentenceBlankReview({ record, submittedAnswer, prefs }) {
  const prompt = record.sentencePrompt;
  if (
    prompt?.mode !== 'forward-cloze' ||
    !prompt.cloze ||
    record.reverseDrill ||
    record.minimalPairFeedback
  ) {
    return null;
  }
  const hasSubmittedAnswer = !record.revealedMiss && !record.reviewChoiceLabel && !!submittedAnswer;
  const feedback =
    !record.correct && hasSubmittedAnswer
      ? sentenceBlankFeedback(prompt, record.submittedAnswer)
      : null;
  const { prefix, suffix, targetIndex } = prompt.cloze;
  const { kanji, kana } = resolveDisplayScripts(prefs);
  const parts = prefs.furigana && kanji && kana && targetIndex >= 0 ? prompt.completedParts : null;
  const before = parts ? <ScriptDisplayParts parts={parts.slice(0, targetIndex)} /> : prefix;
  const after = parts ? <ScriptDisplayParts parts={parts.slice(targetIndex + 1)} /> : suffix;
  const filled = parts ? (
    <ScriptDisplayParts parts={parts.slice(targetIndex, targetIndex + 1)} />
  ) : (
    prompt.surface
  );
  return (
    <section
      aria-label="Sentence blank review"
      className="mt-3 rounded-xl border border-indigo-200 bg-white/80 p-3 text-left dark:border-indigo-900/60 dark:bg-stone-950/40"
    >
      <div className="text-xs font-semibold text-indigo-800 dark:text-indigo-200">
        Fill only the blank
      </div>
      <p className="mt-1 text-sm leading-relaxed text-stone-700 dark:text-stone-300">
        {feedback?.message || 'The surrounding sentence text is already supplied.'}
      </p>
      {!record.correct && hasSubmittedAnswer && (
        <div className="mt-2">
          <div className="text-[11px] font-semibold text-stone-600 dark:text-stone-400">
            Your answer in the sentence
          </div>
          <p className="mt-1 break-words text-base text-stone-800 dark:text-stone-200" lang="ja">
            {before}
            <mark className="rounded bg-rose-100 px-0.5 text-rose-900 dark:bg-rose-950 dark:text-rose-100">
              {submittedAnswer}
            </mark>
            {after}
          </p>
        </div>
      )}
      <div className="mt-2">
        <div className="text-[11px] font-semibold text-stone-600 dark:text-stone-400">
          Completed sentence · highlighted text fills the blank
        </div>
        <p className="mt-1 break-words text-base text-stone-800 dark:text-stone-200" lang="ja">
          {before}
          <mark className="rounded bg-emerald-100 px-0.5 text-emerald-950 dark:bg-emerald-950 dark:text-emerald-100">
            {filled}
          </mark>
          {after}
        </p>
      </div>
    </section>
  );
}

function RunAnswerReveal({
  record,
  contextStats = null,
  geminiKey,
  onOpenLearn,
  onOpenLearnFocus = null,
  onOpenGuide,
  onOpenLab,
  onTryAnother,
  onSpeakAnswer = undefined,
  actionButtonRef = null,
  autoAdvanceHint = null,
  preferTryAnother = false,
}) {
  const [chatOpen, setChatOpen] = useState(false);
  if (!record) return null;

  const prefs = record.practicePrefs || DEFAULT_PREFS;
  const reviewSubmittedDisplay = record.submittedAnswer ? record.submittedAnswer.trim() : '';
  const reviewSubmittedAnswer = record.reverseDrill
    ? reviewSubmittedDisplay
    : toHiragana(reviewSubmittedDisplay) || reviewSubmittedDisplay;
  const reviewSubmittedComparison = reviewSubmittedAnswer || '(empty)';
  const missedComparisonLabel =
    record.reviewChoiceLabel || record.revealedMiss ? 'You chose' : 'Your answer';
  const missedComparisonValue =
    record.reviewChoiceLabel || (record.revealedMiss ? "I don't know" : reviewSubmittedComparison);
  const reviewKanaCells =
    record.answerMode === 'input' && !record.reverseDrill
      ? kanaCoachCells(record.expected, reviewSubmittedDisplay, record.coachRevealed || 0)
      : [];
  // Cells for the correct answer itself, so a missed card can show the target
  // kana in the same little boxes used when the answer is correct.
  const correctKanaCells =
    record.answerMode === 'input' && !record.reverseDrill
      ? kanaCoachCells(record.expected, record.expected)
      : [];
  const expectedView = record.reverseDrill
    ? promptDisplay(record.word, null, prefs)
    : formDisplay(record.expected, prefs, record.word, record.cardType);
  const reviewTypeId = record.practicedType || record.cardType;
  const targetEnglish = record.reverseDrill
    ? exerciseEnglishForForm(record.word, null)
    : exerciseEnglishForForm(record.word, record.cardType);
  const explanation = record.explanation;
  const relatedLesson = lessonForType(reviewTypeId);
  const minimalPairFeedback = record.minimalPairFeedback;
  const reviewDebug = !record.correct
    ? debugInfoForReviewRecord(record, reviewSubmittedAnswer)
    : null;
  const promotedRuleDebug = reviewDebug?.rule ? reviewDebug : null;
  const diagnostic =
    !record.correct && !record.revealedMiss ? record.diagnosis?.feedback || '' : '';
  const missedExplanation = buildMissedExplanation({
    record,
    minimalPairFeedback,
    diagnostic,
    debug: reviewDebug,
  });
  const reviewAction = reviewFeedbackActionForRecord(record, {
    canOpenGuide: !!onOpenGuide,
    canOpenLab: !!onOpenLab,
    canOpenLearn: false,
    preferTryAnother,
    relatedLesson,
    reviewSubmittedAnswer,
  });
  const canOpenGuidePrompt =
    !!onOpenGuide && !!record.word && !!reviewTypeId && !record.reverseDrill;
  const canOpenRuleLesson = !!relatedLesson && !!(onOpenLearn || onOpenLearnFocus);
  const ruleLessonLabel = record.correct ? 'Teach me this rule' : 'Review grammar';
  const openFormationKeys = onOpenLearn
    ? (visual) => {
        onOpenLearn(null, visual);
      }
    : undefined;
  const openRuleLesson = () => {
    const handled = onOpenLearnFocus?.(record);
    if (!handled) onOpenLearn?.(relatedLesson.groupId);
  };
  const guideFocusOptions = guideFocusOptionsForReview(record);
  const runReviewAction = () => {
    if (reviewAction.kind === 'guide') {
      onOpenGuide?.(record.word, reviewTypeId, guideFocusOptions);
      return;
    }
    if (reviewAction.kind === 'drill') {
      onOpenLab?.(reviewAction.route?.tool);
      return;
    }
    if (reviewAction.kind === 'lesson') {
      const handled = onOpenLearnFocus?.(record);
      if (!handled) onOpenLearn?.(reviewAction.lesson?.groupId);
      return;
    }
    onTryAnother?.();
  };
  const openGuidePrompt = () => {
    onOpenGuide?.(record.word, reviewTypeId, guideFocusOptions);
  };
  const panelClass = record.correct
    ? 'bg-emerald-50 dark:bg-emerald-950/10 border border-emerald-200 dark:border-emerald-900/50'
    : record.wasCorrected
      ? 'bg-amber-50 dark:bg-amber-950/10 border border-amber-200 dark:border-amber-900/50'
      : 'bg-rose-50 dark:bg-rose-950/10 border border-rose-200 dark:border-rose-900/50';
  const stickyTone = record.correct ? 'emerald' : record.wasCorrected ? 'amber' : 'rose';
  const missedAnswerLabel = record.reviewChoiceLabel
    ? 'You chose'
    : record.revealedMiss
      ? "You chose: I don't know"
      : 'Your answer';
  const missedAnswerValue = record.reviewChoiceLabel
    ? record.reviewChoiceLabel
    : record.revealedMiss
      ? "I don't know"
      : reviewSubmittedComparison;
  const missedAnswerPanelClass = record.wasCorrected
    ? 'border-amber-300/70 bg-amber-50/85 dark:border-amber-700/60 dark:bg-amber-950/30'
    : 'border-rose-300/70 bg-rose-50/85 dark:border-rose-700/60 dark:bg-rose-950/30';
  const missedAnswerLabelClass = record.wasCorrected
    ? 'text-amber-800 dark:text-amber-200'
    : 'text-rose-800 dark:text-rose-200';
  const missedAnswerValueClass = record.wasCorrected
    ? 'text-amber-950 dark:text-amber-50'
    : 'text-rose-950 dark:text-rose-50';

  return (
    <div className={`rounded-xl p-4 ${panelClass}`}>
      <div className="flex items-start gap-3 text-left">
        <div
          className={`mt-0.5 flex-shrink-0 ${
            record.correct
              ? 'text-emerald-700'
              : record.wasCorrected
                ? 'text-amber-700'
                : 'text-rose-600'
          }`}
        >
          {record.correct ? <IconCheck className="h-5 w-5" /> : <IconX className="h-5 w-5" />}
        </div>
        <div className="flex-1">
          <h3
            className={`text-sm font-semibold ${
              record.correct
                ? 'text-emerald-800 dark:text-emerald-300'
                : record.wasCorrected
                  ? 'text-amber-800 dark:text-amber-300'
                  : 'text-rose-800 dark:text-rose-300'
            }`}
          >
            {record.correct
              ? answerOutcomeCopy(ANSWER_OUTCOME.correct)
              : record.wasCorrected
                ? answerOutcomeCopy(ANSWER_OUTCOME.assisted)
                : answerOutcomeCopy(ANSWER_OUTCOME.missed)}
          </h3>
          {record.wasCorrected && (
            <div className="mt-0.5 text-xs text-amber-700 dark:text-amber-400">
              You reached the right answer after self-correction or revealed answer help. This is
              marked as a miss so it can come back for practice.
            </div>
          )}
          <SentenceBlankReview
            record={record}
            submittedAnswer={reviewSubmittedAnswer}
            prefs={prefs}
          />

          {record.correct ? (
            <>
              {reviewKanaCells.length > 0 && (
                <div className="mt-2 rounded-xl border border-stone-200 bg-stone-50 p-2 dark:border-stone-700 dark:bg-stone-900/50">
                  <div className="flex flex-wrap justify-center gap-1" lang="ja">
                    {reviewKanaCells.map((cell, i) => {
                      const cls =
                        cell.state === 'correct'
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-800 dark:bg-emerald-950/30 dark:border-emerald-800 dark:text-emerald-300'
                          : cell.state === 'wrong' || cell.state === 'extra'
                            ? 'bg-rose-50 border-rose-300 text-rose-800 dark:bg-rose-950/30 dark:border-rose-800 dark:text-rose-300'
                            : cell.state === 'hint'
                              ? 'bg-amber-50 border-amber-300 text-amber-800 dark:bg-amber-950/30 dark:border-amber-300 dark:text-amber-300'
                              : 'bg-white dark:bg-stone-900 border-stone-200 dark:border-stone-800 text-stone-300';
                      return (
                        <div
                          key={i}
                          className={`flex h-9 w-8 items-center justify-center rounded-lg border text-base font-medium tabular-nums sm:h-10 sm:w-9 ${cls}`}
                        >
                          {cell.shown || '\u00b7'}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              <div className="mt-2 flex items-center justify-between gap-2">
                <div>
                  <ScriptDisplay
                    view={expectedView}
                    word={record.word}
                    type={record.practicedType}
                    colorHighlight={prefs.colorCodeConjugations !== false}
                    className="text-xl text-emerald-900 dark:text-emerald-100"
                    subClassName="mt-1 text-xs text-stone-600 dark:text-stone-400"
                  />
                  <div className="mt-1 text-xs text-emerald-700 dark:text-emerald-400">
                    {targetEnglish}
                  </div>
                </div>
                {onSpeakAnswer && (
                  <button
                    type="button"
                    onClick={onSpeakAnswer}
                    aria-label="Play answer pronunciation"
                    title="Play pronunciation"
                    className="inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-full border border-emerald-200 bg-white/80 text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-800 dark:bg-stone-900/80 dark:text-emerald-300 dark:hover:bg-emerald-950/40"
                  >
                    <IconVolume className="h-4 w-4" />
                  </button>
                )}
              </div>
              {autoAdvanceHint && (
                <div className="mt-2 inline-flex items-center gap-2 rounded-lg bg-emerald-100/80 px-3 py-2 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
                  <span className="relative flex h-5 w-5">
                    <span className="absolute inline-flex h-full w-full motion-safe:animate-ping rounded-full bg-emerald-400 opacity-60" />
                    <span className="relative inline-flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600 text-white">
                      <IconCheck className="h-3 w-3" />
                    </span>
                  </span>
                  Next card coming up...
                </div>
              )}
            </>
          ) : (
            <>
              {reviewKanaCells.length > 0 ? (
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <section className="rounded-xl border border-emerald-300/70 bg-emerald-50/85 p-3 shadow-sm dark:border-emerald-700/60 dark:bg-emerald-950/30">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-[11px] font-semibold uppercase text-emerald-800 dark:text-emerald-200">
                        Correct answer
                      </div>
                      {onSpeakAnswer && (
                        <button
                          type="button"
                          onClick={onSpeakAnswer}
                          aria-label="Play answer pronunciation"
                          title="Play pronunciation"
                          className="inline-flex min-h-8 min-w-8 shrink-0 items-center justify-center rounded-full border border-emerald-200 bg-white/80 text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-800 dark:bg-stone-900/80 dark:text-emerald-300 dark:hover:bg-emerald-950/50"
                        >
                          <IconVolume className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    {correctKanaCells.length > 0 && (
                      <div className="mt-2 rounded-lg bg-white/75 p-2 ring-1 ring-inset ring-emerald-200/80 dark:bg-stone-950/35 dark:ring-emerald-800/60">
                        <div
                          className="flex flex-wrap justify-start gap-1.5 sm:justify-center"
                          lang="ja"
                        >
                          {correctKanaCells.map((cell, i) => (
                            <div
                              key={i}
                              className="flex h-10 w-9 items-center justify-center rounded-lg border border-emerald-300 bg-emerald-50 text-lg font-semibold tabular-nums text-emerald-900 dark:border-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-100"
                            >
                              {cell.shown || '·'}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    <ScriptDisplay
                      view={expectedView}
                      word={record.word}
                      type={record.practicedType}
                      colorHighlight={prefs.colorCodeConjugations !== false}
                      className="mt-2 text-2xl font-semibold leading-snug text-emerald-950 dark:text-emerald-50"
                      subClassName="mt-1 text-xs text-emerald-700 dark:text-emerald-300"
                    />
                    <div className="mt-1 text-sm text-emerald-800 dark:text-emerald-200">
                      {targetEnglish}
                    </div>
                  </section>

                  <section className={`rounded-xl border p-3 shadow-sm ${missedAnswerPanelClass}`}>
                    <div
                      className={`text-[11px] font-semibold uppercase ${missedAnswerLabelClass}`}
                    >
                      {missedAnswerLabel}
                    </div>
                    <div
                      className={`mt-2 break-words text-2xl font-semibold leading-snug ${missedAnswerValueClass}`}
                      lang={record.reviewChoiceLabel || record.revealedMiss ? undefined : 'ja'}
                    >
                      {missedAnswerValue}
                    </div>
                    <div className="mt-3 rounded-lg bg-white/70 p-2 ring-1 ring-inset ring-stone-200/80 dark:bg-stone-950/35 dark:ring-stone-700/70">
                      <div
                        className="flex flex-wrap justify-start gap-1.5 sm:justify-center"
                        lang="ja"
                      >
                        {reviewKanaCells.map((cell, i) => {
                          const cls =
                            cell.state === 'correct'
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-100'
                              : cell.state === 'wrong' || cell.state === 'extra'
                                ? 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-600 dark:bg-rose-950/40 dark:text-rose-100'
                                : cell.state === 'hint'
                                  ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500 dark:bg-amber-950/40 dark:text-amber-100'
                                  : 'border-stone-300 bg-stone-100 text-stone-600 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-400';
                          return (
                            <div
                              key={i}
                              className={`flex h-10 w-9 items-center justify-center rounded-lg border text-lg font-semibold tabular-nums ${cls}`}
                            >
                              {cell.shown || '\u00b7'}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </section>
                </div>
              ) : (
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 dark:border-emerald-900/60 dark:bg-emerald-950/20">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                        Correct answer
                      </div>
                      {onSpeakAnswer && (
                        <button
                          type="button"
                          onClick={onSpeakAnswer}
                          aria-label="Play answer pronunciation"
                          title="Play pronunciation"
                          className="inline-flex min-h-8 min-w-8 shrink-0 items-center justify-center rounded-full border border-emerald-200 bg-white/80 text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-800 dark:bg-stone-900/80 dark:text-emerald-300"
                        >
                          <IconVolume className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <div
                      className="mt-1 break-words text-lg font-semibold text-emerald-900 dark:text-emerald-100"
                      lang="ja"
                    >
                      {record.expected}
                    </div>
                    <div className="mt-0.5 text-xs text-emerald-700 dark:text-emerald-300">
                      {targetEnglish}
                    </div>
                  </div>
                  <div className="rounded-lg border border-rose-200 bg-rose-50/70 px-3 py-2 dark:border-rose-900/60 dark:bg-rose-950/20">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-rose-700 dark:text-rose-300">
                      {missedComparisonLabel}
                    </div>
                    <div
                      className="mt-1 break-words text-lg font-semibold text-rose-900 dark:text-rose-100"
                      lang={record.reviewChoiceLabel || record.revealedMiss ? undefined : 'ja'}
                    >
                      {missedComparisonValue}
                    </div>
                  </div>
                </div>
              )}
              {missedExplanation && (
                <div className="mt-3 rounded-lg bg-white/75 px-3 py-2 text-sm leading-relaxed text-stone-700 dark:bg-stone-900/70 dark:text-stone-300">
                  <span className="font-semibold text-stone-900 dark:text-stone-100">
                    {missedExplanation.title}:{' '}
                  </span>
                  {missedExplanation.body}
                </div>
              )}
              <PromotedRuleCard debug={promotedRuleDebug} />
              {!promotedRuleDebug && explanation?.rule && (
                <div className="mt-3 rounded-lg bg-white/75 px-3 py-2 text-sm leading-relaxed text-stone-700 dark:bg-stone-900/70 dark:text-stone-300">
                  <span className="font-semibold text-stone-900 dark:text-stone-100">Rule: </span>
                  {explanation.rule}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {contextStats?.type && (
        <section
          aria-label={`Stats for ${contextStats.type.label}`}
          className="mt-4 rounded-xl border border-stone-200 bg-white/75 p-3 text-left dark:border-stone-800 dark:bg-stone-950/45"
        >
          <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
            Your progress
          </div>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <div className="rounded-lg bg-indigo-50 px-3 py-2 dark:bg-indigo-950/30">
              <div className="text-xs font-semibold text-indigo-900 dark:text-indigo-100">
                {contextStats.type.label}
              </div>
              <div className="mt-1 text-sm font-semibold tabular-nums text-stone-900 dark:text-stone-100">
                {contextStats.exact.correct} right / {contextStats.exact.attempted}{' '}
                {contextStats.exact.attempted === 1 ? 'attempt' : 'attempts'}
              </div>
              <div className="mt-0.5 text-[11px] text-stone-600 dark:text-stone-400">
                {evidenceLabelForTotals(contextStats.exact)}
                {contextStats.recent.attempted >= 3
                  ? ` · Recent ${contextStats.recent.correct}/${contextStats.recent.attempted}`
                  : ''}
              </div>
            </div>
            {contextStats.topic && (
              <div className="rounded-lg bg-stone-100 px-3 py-2 dark:bg-stone-900">
                <div className="text-xs font-semibold text-stone-700 dark:text-stone-200">
                  {contextStats.topic.label} overall
                </div>
                <div className="mt-1 text-sm font-semibold tabular-nums text-stone-900 dark:text-stone-100">
                  {contextStats.topicTotals.correct} right / {contextStats.topicTotals.attempted}{' '}
                  {contextStats.topicTotals.attempted === 1 ? 'attempt' : 'attempts'}
                </div>
                <div className="mt-0.5 text-[11px] text-stone-600 dark:text-stone-400">
                  {contextStats.topicTotals.attempted >= 3
                    ? `${accuracyForTotals(contextStats.topicTotals)}% right across this topic`
                    : evidenceLabelForTotals(contextStats.topicTotals)}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {onTryAnother && (
        <StickyAction
          tone={stickyTone}
          pad="-mx-3 px-3 sm:mx-0 sm:px-0"
          className="mt-1 sm:static sm:z-auto sm:mt-4 sm:bg-none sm:pt-0 sm:pb-0"
        >
          <button
            ref={actionButtonRef}
            type="button"
            onClick={onTryAnother}
            aria-label="Next card"
            className="group inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-stone-800 bg-stone-800 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-stone-700 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500 dark:border-stone-200 dark:bg-stone-200 dark:text-stone-900 dark:hover:bg-stone-100"
          >
            <span className="inline-flex items-center gap-2">
              <IconArrowRight className="h-4 w-4 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" />
              <span aria-hidden="true">Next card</span>
            </span>
          </button>
        </StickyAction>
      )}
      {record.correct && explanation && (
        <div className="mt-4 space-y-2.5 border-t border-emerald-200 pt-4 text-left dark:border-emerald-900/50">
          <ReviewDisclosure
            tone="emerald"
            summary="Explain the rule"
            hintLabel=""
            defaultOpen={!autoAdvanceHint}
          >
            <ConjugationBreakdown
              word={record.word}
              type={record.practicedType}
              practicePrefs={prefs}
              onOpenFormationKeys={openFormationKeys}
              onOpenLearn={onOpenLearn}
            />
          </ReviewDisclosure>
          {geminiKey && (
            <ReviewChatSection tone="emerald" chatOpen={chatOpen} onOpen={() => setChatOpen(true)}>
              {chatOpen && (
                <ChatPanel
                  verb={record.word}
                  type={record.practicedType}
                  userAnswer={record.expected}
                  expected={record.expected}
                  explanation={explanation}
                  geminiKey={geminiKey}
                  practicePrefs={prefs}
                  taskOverride={record.taskOverride}
                  wasCorrect
                  reviewTone="emerald"
                />
              )}
            </ReviewChatSection>
          )}
        </div>
      )}

      {!record.correct && explanation && (
        <div className="mt-4 space-y-2.5 border-t border-rose-200 pt-4 text-left dark:border-rose-900/50">
          <ReviewDisclosure tone="rose" summary="Explain the rule" hintLabel="">
            {!minimalPairFeedback && (
              <div className="text-sm leading-relaxed text-stone-700 dark:text-stone-300">
                {explanation.intro}
              </div>
            )}
            {explanation.derivation && explanation.derivation !== record.expected && (
              <div
                className="rounded-lg bg-white/70 px-3 py-2 text-center text-base text-stone-900 dark:bg-stone-900/70 dark:text-stone-100"
                lang="ja"
              >
                {explanation.derivation}
              </div>
            )}
            <ConjugationBreakdown
              word={record.word}
              type={record.practicedType}
              userAnswer={record.revealedMiss ? '' : reviewSubmittedAnswer}
              practicePrefs={prefs}
              onOpenFormationKeys={openFormationKeys}
              onOpenLearn={onOpenLearn}
              suppressRuleSummary={!!promotedRuleDebug}
            />
            {minimalPairFeedback && (
              <section className="space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                  Full contrast details
                </div>
                <div className="text-sm text-stone-700 dark:text-stone-300">
                  {minimalPairFeedback.intro}
                </div>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {minimalPairFeedback.contrasts.map((contrast) => (
                    <div
                      key={contrast.id}
                      className={`rounded-lg border px-2.5 py-2 text-xs ${
                        contrast.id === minimalPairFeedback.active.id
                          ? 'border-emerald-300 bg-white/80 text-emerald-900 dark:border-emerald-800 dark:bg-stone-950/50 dark:text-emerald-200'
                          : 'border-stone-200 bg-white/60 text-stone-600 dark:border-stone-800 dark:bg-stone-950/40 dark:text-stone-300'
                      }`}
                    >
                      <div className="font-semibold">{contrast.label}</div>
                      <div className="mt-0.5">{contrast.cue}</div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </ReviewDisclosure>
          {geminiKey && (
            <ReviewChatSection tone="rose" chatOpen={chatOpen} onOpen={() => setChatOpen(true)}>
              {chatOpen && (
                <ChatPanel
                  verb={record.word}
                  type={record.practicedType}
                  userAnswer={record.revealedMiss ? '(revealed)' : record.submittedAnswer}
                  expected={record.expected}
                  explanation={explanation}
                  geminiKey={geminiKey}
                  practicePrefs={prefs}
                  taskOverride={record.taskOverride}
                  wasCorrected={record.wasCorrected}
                />
              )}
            </ReviewChatSection>
          )}
        </div>
      )}
      {canOpenRuleLesson && (
        <div className="mt-4 border-t border-stone-200/60 pt-3 text-left dark:border-stone-800/60">
          <button
            type="button"
            onClick={openRuleLesson}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-3 py-2 text-sm font-semibold text-indigo-700 transition hover:border-indigo-300 hover:bg-indigo-50 dark:border-indigo-900 dark:bg-stone-950 dark:text-indigo-300 dark:hover:bg-indigo-950/30"
          >
            <IconBook className="h-4 w-4" />
            {ruleLessonLabel}
          </button>
          <div className="mt-1 text-xs text-stone-600 dark:text-stone-400">
            Opens {relatedLesson.title}, then returns to this form.
          </div>
        </div>
      )}
      {canOpenGuidePrompt && <GuideReviewPrompt onClick={openGuidePrompt} />}
      {reviewAction.kind !== 'guide' && reviewAction.kind !== 'try' && (
        <ReviewFeedbackAction action={reviewAction} onClick={runReviewAction} />
      )}
    </div>
  );
}

export {
  RunAnswerReveal,
  cardOriginForStudyCard,
  cardOriginMeta,
  snapshotPracticePrefs,
  withCardOrigin,
};
