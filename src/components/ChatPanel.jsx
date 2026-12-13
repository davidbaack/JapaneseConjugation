import React, { useState, useEffect, useRef, useMemo } from 'react';
import { IconChat } from './Icons.jsx';
import { toHiragana } from '../utils/romaji.js';
import { callGemini, aiSystemFromPrefs, AI_SYSTEM } from '../utils/gemini.js';
import { getTypeInfo } from '../data/conjugationTypes.js';
import { isAdjective } from '../utils/conjugator.js';
import { GROUP_NAMES, explainItem } from '../utils/conjugatorExplain.js';
import { DEFAULT_PREFS } from '../data/defaults.js';

const INLINE_MARKDOWN_RE = /(`[^`]+`|\*\*[\s\S]+?\*\*|__[\s\S]+?__)/g;
const LIST_ITEM_RE = /^\s*(?:[-*+]|\d+[.)])\s+(.+)$/;
const ORDERED_LIST_ITEM_RE = /^\s*\d+[.)]\s+/;

function feedbackNoteFor(prefs) {
  return (prefs.aiFeedbackLevel || DEFAULT_PREFS.aiFeedbackLevel) === 'expert'
    ? 'Use the configured Expert JP feedback style; romaji only for the most important forms.'
    : 'Use the configured Beginner feedback style; show romaji for key forms.';
}

export function buildContext(
  verb,
  type,
  userAnswer,
  expected,
  explanation,
  prefs = DEFAULT_PREFS,
  taskOverride = '',
  wasCorrected = false,
  wasCorrect = false,
) {
  const ti = getTypeInfo(type);
  const label = isAdjective(verb) ? 'Adjective' : 'Verb';
  const feedbackNote = feedbackNoteFor(prefs);
  const task = taskOverride || `${ti.label} (${ti.hint})`;
  const gotItRight = wasCorrect && !wasCorrected;
  const opener = gotItRight
    ? `I'm studying Japanese and just got this right.`
    : wasCorrected
      ? `I'm studying Japanese. I reached the right answer after self-correcting or using revealed answer help, and it still counted as wrong.`
      : `I'm studying Japanese and just got this wrong.`;
  const answerLabel = wasCorrected ? 'My reviewed answer' : 'My answer';
  const correctedNote = wasCorrected
    ? `\nAssisted correction: I either self-corrected or used revealed answer help before the final answer, and the attempt counted as wrong.`
    : '';
  const reviewRequest = gotItRight
    ? 'Help me understand why this answer is correct and how to remember this form.'
    : 'Help me understand what I typed wrong and how to remember the right form.';
  return `${opener}\n\n${label}: ${verb.dict} (${verb.reading}) — ${verb.meaning}\nType: ${GROUP_NAMES[verb.group]}\nTask: ${task}\n${answerLabel}: ${toHiragana(userAnswer) || userAnswer || '(blank)'}\nCorrect: ${expected}${correctedNote}\n\nAuto-explanation: ${explanation.intro} ${explanation.rule}${explanation.derivation && explanation.derivation !== expected ? '\nStep: ' + explanation.derivation : ''}${explanation.note ? '\nNote: ' + explanation.note : ''}\n\n${reviewRequest} ${feedbackNote}`;
}

// Context for the "Discuss further" chat opened while the student is still
// answering. Crucially it never states the correct answer — the AI coaches
// toward it one step at a time.
export function buildCoachContext(
  verb,
  type,
  userAnswer,
  prefs = DEFAULT_PREFS,
  taskOverride = '',
) {
  const ti = getTypeInfo(type);
  const label = isAdjective(verb) ? 'Adjective' : 'Verb';
  const feedbackNote = feedbackNoteFor(prefs);
  const exp = explainItem(verb, type);
  const task = taskOverride || `${ti.label} (${ti.hint})`;
  return `I'm practicing Japanese conjugation and want step-by-step hints. IMPORTANT: do NOT tell me the final answer — coach me toward it.\n\n${label}: ${verb.dict} (${verb.reading}) — ${verb.meaning}\nType: ${GROUP_NAMES[verb.group]}\nTask: transform to ${task}\nWhat I've typed so far: ${toHiragana(userAnswer) || userAnswer || '(nothing yet)'}\nHow this form is built: ${exp.rule || 'apply the standard rule for this form'}${exp.note ? ' ' + exp.note : ''}\n\nTell me what to do for the next step only, then wait for me. Never reveal the whole answer. ${feedbackNote}`;
}

function renderInlineMarkdown(text, keyPrefix) {
  const parts = String(text).split(INLINE_MARKDOWN_RE).filter(Boolean);
  return parts.map((part, index) => {
    const key = `${keyPrefix}-${index}`;
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={key}
          className="rounded bg-stone-100 px-1 py-0.5 font-mono text-[0.92em] text-stone-800 dark:bg-stone-950 dark:text-stone-100"
        >
          {part.slice(1, -1)}
        </code>
      );
    }

    const strong =
      (part.startsWith('**') && part.endsWith('**')) ||
      (part.startsWith('__') && part.endsWith('__'));
    if (strong) {
      return (
        <strong key={key} className="font-semibold text-stone-950 dark:text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }

    return part;
  });
}

function renderAssistantBlock(block, blockIndex) {
  const lines = block
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const listItems = lines.map((line) => line.match(LIST_ITEM_RE));
  const isList = lines.length > 0 && listItems.every(Boolean);

  if (isList) {
    const ordered = lines.every((line) => ORDERED_LIST_ITEM_RE.test(line));
    const ListTag = ordered ? 'ol' : 'ul';
    return (
      <ListTag
        key={blockIndex}
        className={`${ordered ? 'list-decimal' : 'list-disc'} space-y-1 pl-5`}
      >
        {listItems.map((match, lineIndex) => (
          <li key={lineIndex}>{renderInlineMarkdown(match[1], `${blockIndex}-${lineIndex}`)}</li>
        ))}
      </ListTag>
    );
  }

  return (
    <p key={blockIndex}>
      {lines.map((line, lineIndex) => (
        <React.Fragment key={lineIndex}>
          {lineIndex > 0 && <br />}
          {renderInlineMarkdown(line, `${blockIndex}-${lineIndex}`)}
        </React.Fragment>
      ))}
    </p>
  );
}

function AssistantMessage({ content }) {
  const blocks = String(content)
    .replace(/\r\n?/g, '\n')
    .trim()
    .split(/\n{2,}/)
    .filter((block) => block.trim());

  return <div className="space-y-3">{blocks.map(renderAssistantBlock)}</div>;
}

export function buildLessonContext(lesson, prefs = DEFAULT_PREFS) {
  const feedbackNote = feedbackNoteFor(prefs);
  const examples = (lesson?.examples || [])
    .slice(0, 3)
    .map(([base, forms]) => `${base} -> ${forms}`)
    .join('; ');
  return `I'm studying the Japanese conjugation lesson "${lesson?.title || 'this form'}".\n\nRule summary: ${lesson?.summary || ''}\nBuild: ${lesson?.build || ''}\nVariants: ${lesson?.variants || ''}\nWatch out for: ${lesson?.watch || ''}${examples ? `\nExamples: ${examples}` : ''}\n\nGive me a clear, concise memory tip and one practical example sentence for this form, then invite my follow-up questions. ${feedbackNote}`;
}

export function ChatPanel({
  verb,
  type,
  userAnswer,
  expected = '',
  explanation = null,
  lesson = null,
  geminiKey,
  practicePrefs = DEFAULT_PREFS,
  taskOverride = '',
  mode = 'review',
  wasCorrected = false,
  wasCorrect = false,
  reviewTone = 'rose',
}) {
  /* eslint-disable react-hooks/exhaustive-deps */
  const context = useMemo(
    () =>
      mode === 'lesson'
        ? buildLessonContext(lesson, practicePrefs)
        : mode === 'coach'
          ? buildCoachContext(verb, type, userAnswer, practicePrefs, taskOverride)
          : buildContext(
              verb,
              type,
              userAnswer,
              expected,
              explanation,
              practicePrefs,
              taskOverride,
              wasCorrected,
              wasCorrect,
            ),
    [
      lesson,
      verb,
      type,
      userAnswer,
      expected,
      explanation,
      practicePrefs.aiFeedbackLevel,
      taskOverride,
      mode,
      wasCorrected,
      wasCorrect,
    ],
  );
  /* eslint-enable react-hooks/exhaustive-deps */
  const baseSystem =
    mode === 'coach'
      ? `${AI_SYSTEM} You are coaching a student who is still mid-answer: never reveal the full correct answer, and guide only the next single step.`
      : AI_SYSTEM;
  const reviewBorderClass =
    mode === 'lesson'
      ? 'border-indigo-200 dark:border-indigo-900/60'
      : reviewTone === 'emerald'
        ? 'border-emerald-200 dark:border-emerald-900/60'
        : 'border-rose-200 dark:border-rose-900/60';
  /* eslint-disable react-hooks/exhaustive-deps */
  const systemText = useMemo(
    () => aiSystemFromPrefs(practicePrefs, baseSystem),
    [practicePrefs.aiFeedbackLevel, practicePrefs.aiGuideTone, mode],
  );
  /* eslint-enable react-hooks/exhaustive-deps */

  return (
    <ChatConversation
      key={JSON.stringify([context, systemText, geminiKey])}
      context={context}
      systemText={systemText}
      geminiKey={geminiKey}
      mode={mode}
      reviewBorderClass={reviewBorderClass}
    />
  );
}

function ChatConversation({ context, systemText, geminiKey, mode, reviewBorderClass }) {
  // Context belongs to the conversation even when its first response fails or
  // is cancelled. A different exercise remounts this conversation completely.
  const [apiHistory, setApiHistory] = useState(() => [{ role: 'user', content: context }]);
  const [display, setDisplay] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [stopped, setStopped] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [failedFollowUp, setFailedFollowUp] = useState('');
  const logRef = useRef(null);
  const inputRef = useRef(null);
  const requestRef = useRef(null);

  useEffect(() => {
    const request = { controller: new AbortController() };
    requestRef.current = request;
    const ownsRequest = () => requestRef.current === request && !request.controller.signal.aborted;
    const init = [{ role: 'user', content: context }];
    const geminiMsgs = init.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));
    setLoading(true);
    setStopped(false);
    setFailedFollowUp('');
    callGemini(geminiMsgs, geminiKey, 600, 0.7, systemText, {
      signal: request.controller.signal,
    })
      .then((reply) => {
        if (!ownsRequest()) return;
        setApiHistory([...init, { role: 'assistant', content: reply }]);
        setDisplay([{ role: 'assistant', content: reply }]);
      })
      .catch((e) => {
        if (ownsRequest()) {
          setDisplay([{ role: 'assistant', content: `Error: ${e.message}`, isError: true }]);
        }
      })
      .finally(() => {
        if (ownsRequest()) {
          requestRef.current = null;
          setLoading(false);
        }
      });
    return () => {
      // Also cancels any follow-up started after the initial request finished.
      requestRef.current?.controller.abort();
      requestRef.current = null;
    };
  }, [context, geminiKey, systemText, retryCount]);

  useEffect(() => {
    const log = logRef.current;
    if (!log) return;
    const lastMessage = log.lastElementChild;
    if (lastMessage instanceof window.HTMLElement && display.length > 0 && !loading) {
      log.scrollTop = Math.max(0, lastMessage.offsetTop - 8);
    } else {
      log.scrollTop = log.scrollHeight;
    }
  }, [display, loading]);

  useEffect(() => {
    if (stopped && !loading) inputRef.current?.focus();
  }, [stopped, loading]);

  const REVIEW_CHIPS =
    mode === 'lesson'
      ? ['Give me 3 examples', 'Common mistakes to avoid', 'Compare with similar forms']
      : ['Explain more simply', 'Give me 3 examples', 'Compare with similar forms'];

  async function sendText(txt, { replacingError = false } = {}) {
    if (!txt.trim() || loading || requestRef.current) return;
    const request = { controller: new AbortController() };
    requestRef.current = request;
    const ownsRequest = () => requestRef.current === request && !request.controller.signal.aborted;
    const baseDisplay = replacingError
      ? display.filter((item, idx) => !(idx === display.length - 1 && item.isError))
      : [...display, { role: 'user', content: txt }];
    setDisplay(baseDisplay);
    setStopped(false);
    setFailedFollowUp('');
    setLoading(true);
    const newApi = [...apiHistory, { role: 'user', content: txt }];
    try {
      const geminiMsgs = newApi.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));
      const reply = await callGemini(geminiMsgs, geminiKey, 600, 0.7, systemText, {
        signal: request.controller.signal,
      });
      if (ownsRequest()) {
        setApiHistory([...newApi, { role: 'assistant', content: reply }]);
        setDisplay([...baseDisplay, { role: 'assistant', content: reply }]);
      }
    } catch (e) {
      if (ownsRequest()) {
        setFailedFollowUp(txt);
        setDisplay([
          ...baseDisplay,
          { role: 'assistant', content: `Error: ${e.message}`, isError: true },
        ]);
      }
    } finally {
      if (ownsRequest()) {
        requestRef.current = null;
        setLoading(false);
      }
    }
  }

  function retryLastRequest() {
    if (loading) return;
    if (failedFollowUp) {
      sendText(failedFollowUp, { replacingError: true });
      return;
    }
    setDisplay([]);
    setRetryCount((count) => count + 1);
  }

  async function send() {
    if (!input.trim() || loading) return;
    const txt = input;
    setInput('');
    await sendText(txt);
  }

  function cancelSend() {
    requestRef.current?.controller.abort();
    requestRef.current = null;
    setLoading(false);
    setStopped(true);
  }

  return (
    <div
      className={`mt-3 pt-3 border-t ${mode === 'coach' ? 'border-indigo-200 dark:border-indigo-800/40' : reviewBorderClass}`}
    >
      <div className="text-xs font-medium text-stone-600 dark:text-stone-400 mb-2 flex items-center gap-1.5">
        <IconChat className="w-3.5 h-3.5" />
        {mode === 'coach'
          ? 'Discuss with Gemini'
          : mode === 'lesson'
            ? 'Ask Gemini about this lesson'
            : 'Chat with Gemini'}
      </div>
      {stopped && (
        <p role="status" className="mt-2 text-xs text-stone-600 dark:text-stone-400">
          Request stopped. Ask another question when you’re ready.
        </p>
      )}
      <div
        role="log"
        aria-live="polite"
        aria-busy={loading}
        ref={logRef}
        className="relative space-y-2 max-h-96 overflow-y-auto pb-1"
      >
        {loading && !display.length && (
          <div className="text-sm text-stone-600 dark:text-stone-400 italic px-3 py-2 motion-safe:animate-pulse">
            Gemini is thinking…
          </div>
        )}
        {display.map((m, i) =>
          m.isError ? (
            <div
              key={i}
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200"
            >
              <span className="break-words">{m.content}</span>
              <button
                type="button"
                onClick={retryLastRequest}
                className="min-h-8 shrink-0 rounded-md border border-rose-300 bg-white px-2.5 py-1 text-xs font-semibold text-rose-800 transition hover:bg-rose-100 dark:border-rose-800 dark:bg-stone-950 dark:text-rose-200 dark:hover:bg-rose-950/50"
              >
                Retry
              </button>
            </div>
          ) : (
            <div
              key={i}
              className={`text-sm px-3 py-2 rounded-lg leading-relaxed break-words ${m.role === 'assistant' ? 'bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-stone-800 dark:text-stone-100' : 'whitespace-pre-wrap bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-100 dark:border-indigo-800/50 text-indigo-900 dark:text-indigo-200 ml-6 text-right'}`}
            >
              {m.role === 'assistant' ? <AssistantMessage content={m.content} /> : m.content}
            </div>
          ),
        )}
        {loading && display.length > 0 && (
          <div className="text-sm text-stone-600 dark:text-stone-400 italic px-3 motion-safe:animate-pulse">
            Gemini is thinking…
          </div>
        )}
      </div>
      {(mode === 'review' || mode === 'lesson') &&
        display.length > 0 &&
        !display[display.length - 1]?.isError &&
        !loading && (
          <div className="flex flex-wrap gap-1.5 mt-2">
            {REVIEW_CHIPS.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => sendText(chip)}
                className="min-h-8 px-3 py-1 text-xs rounded-full border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/40 transition"
              >
                {chip}
              </button>
            ))}
          </div>
        )}
      <div className="flex gap-2 mt-2">
        <input
          ref={inputRef}
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              send();
            }
          }}
          placeholder="Ask a follow-up…"
          disabled={loading}
          aria-label="Ask Gemini a follow-up question"
          autoComplete="off"
          autoCorrect="off"
          spellCheck="false"
          className="flex-1 min-h-9 px-3 py-1.5 text-sm border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-800 dark:text-stone-100 rounded-lg focus:border-indigo-500 focus-visible:ring-2 focus-visible:ring-indigo-500/40 disabled:opacity-50"
        />
        {loading ? (
          <button
            type="button"
            onClick={cancelSend}
            className="min-h-9 px-3 py-1.5 bg-stone-200 hover:bg-stone-300 dark:bg-stone-700 dark:hover:bg-stone-600 text-stone-700 dark:text-stone-200 rounded-lg text-sm font-medium"
          >
            Cancel
          </button>
        ) : (
          <button
            type="button"
            onClick={send}
            disabled={!input.trim()}
            className="min-h-9 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white rounded-lg text-sm font-medium"
          >
            Send
          </button>
        )}
      </div>
    </div>
  );
}
