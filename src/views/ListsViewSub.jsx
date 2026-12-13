import React, { useState, useEffect, useMemo, useRef } from 'react';
import { IconChevronDown, IconPen, IconPlus, IconSpark } from '../components/Icons.jsx';
import { searchWords } from './ReferenceViewSub.jsx';
import { isAdjective, wordKey, normalizeJlptLevel, getWordMeta } from '../utils/conjugator.js';
import { GROUP_NAMES } from '../utils/conjugatorExplain.js';
import { callGemini, aiSystemFromPrefs, parseScannerAIWords } from '../utils/gemini.js';
import { VOCAB_PACKS, AI_LIST_TARGETS } from '../data/vocabPacks.js';

export function addUniqueWord(list, word) {
  return list.some((w) => w.dict === word.dict && w.group === word.group) ? list : [...list, word];
}

const LEVEL_ORDER = ['N5', 'N4', 'N3', 'N2', 'N1'];

export function wordsForList(list, words) {
  if (!list) return [];
  const byKey = new Map(words.map((w) => [wordKey(w), w]));
  return (list.wordKeys || []).map((k) => byKey.get(k)).filter(Boolean);
}

export default function ListsViewSub({
  words,
  customVerbs,
  setCustomVerbs,
  customAdjectives,
  setCustomAdjectives,
  wordLists,
  setWordLists,
  practicePrefs,
  setPracticePrefs,
  geminiKey,
  setTab,
}) {
  const [name, setName] = useState('');
  const [activeId, setActiveId] = useState(wordLists[0]?.id || '');
  const [query, setQuery] = useState('');
  const [selectedOnly, setSelectedOnly] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState('');
  const [editingId, setEditingId] = useState('');
  const [editingName, setEditingName] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(30);
  const [msg, setMsg] = useState('');
  const [aiTarget, setAiTarget] = useState('N5');
  const [aiTopic, setAiTopic] = useState('daily life');
  const [aiCount, setAiCount] = useState(10);
  const [aiRows, setAiRows] = useState([]);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiErr, setAiErr] = useState('');
  const aiAbortRef = useRef(null);
  const active = wordLists.find((l) => l.id === activeId) || wordLists[0] || null;

  useEffect(() => {
    return () => {
      aiAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!activeId && wordLists[0]) setActiveId(wordLists[0].id);
    if (activeId && !wordLists.some((l) => l.id === activeId)) setActiveId(wordLists[0]?.id || '');
  }, [wordLists, activeId]);

  const activeKeys = useMemo(() => new Set(active?.wordKeys || []), [active?.wordKeys]);
  const matches = useMemo(() => {
    const base = searchWords(query, words);
    const filtered = selectedOnly ? base.filter((w) => activeKeys.has(wordKey(w))) : base;
    return filtered.slice(0, 120);
  }, [activeKeys, query, selectedOnly, words]);
  const visibleMatches = matches.slice(0, visibleLimit);
  const resolvedListCounts = useMemo(
    () => new Map(wordLists.map((list) => [list.id, wordsForList(list, words).length])),
    [wordLists, words],
  );
  const selectedIds = practicePrefs.wordListIds || [];

  useEffect(() => {
    setVisibleLimit(30);
  }, [query, activeId, selectedOnly]);

  const packGroups = useMemo(() => {
    const map = new Map();
    for (const pack of VOCAB_PACKS) {
      const lvl = pack.level || 'Other';
      if (!map.has(lvl)) map.set(lvl, []);
      map.get(lvl).push(pack);
    }
    return [...map.entries()].sort(
      (a, b) => (LEVEL_ORDER.indexOf(a[0]) + 1 || 99) - (LEVEL_ORDER.indexOf(b[0]) + 1 || 99),
    );
  }, []);

  function createList() {
    const n = name.trim() || `List ${wordLists.length + 1}`;
    const l = { id: 'list-' + Date.now().toString(36), name: n, wordKeys: [] };
    setWordLists([...wordLists, l]);
    setActiveId(l.id);
    setName('');
  }

  function deleteList(id) {
    const target = wordLists.find((l) => l.id === id);
    setWordLists(wordLists.filter((l) => l.id !== id));
    setPracticePrefs({ ...practicePrefs, wordListIds: selectedIds.filter((x) => x !== id) });
    setConfirmDeleteId('');
    if (editingId === id) setEditingId('');
    if (target) setMsg(`Deleted list “${target.name}”.`);
  }

  function startRename(list) {
    setEditingId(list.id);
    setEditingName(list.name);
    setConfirmDeleteId('');
  }

  function commitRename(id) {
    const trimmed = editingName.trim();
    if (!trimmed) {
      setEditingId('');
      return;
    }
    setWordLists(wordLists.map((l) => (l.id === id ? { ...l, name: trimmed } : l)));
    setEditingId('');
    setMsg(`Renamed list to “${trimmed}”.`);
  }

  function practiceList(id) {
    const nextIds = selectedIds.includes(id) ? selectedIds : [...selectedIds, id];
    setPracticePrefs({ ...practicePrefs, wordListIds: nextIds });
    if (setTab) setTab('practice');
  }

  function toggleActiveFilter(id) {
    const next = selectedIds.includes(id)
      ? selectedIds.filter((x) => x !== id)
      : [...selectedIds, id];
    setPracticePrefs({ ...practicePrefs, wordListIds: next });
  }

  function toggleWord(word) {
    if (!active) return;
    const key = wordKey(word);
    const next = activeKeys.has(key)
      ? active.wordKeys.filter((k) => k !== key)
      : [...(active.wordKeys || []), key];
    setWordLists(wordLists.map((l) => (l.id === active.id ? { ...l, wordKeys: next } : l)));
  }

  function importPacks(packs) {
    if (!packs.length) return [];
    let verbs = customVerbs,
      adjs = customAdjectives;
    let nextLists = [...wordLists];
    const existingWordKeys = new Set(words.map(wordKey));
    const enableIds = [];
    for (const pack of packs) {
      const id = 'pack-' + pack.id;
      const existing = nextLists.find((l) => l.id === id);
      const keys = new Set(existing?.wordKeys || []);
      const packWords = pack.words.map((w) => ({
        ...w,
        jlpt: normalizeJlptLevel(w.jlpt) || normalizeJlptLevel(pack.level) || getWordMeta(w).jlpt,
      }));
      for (const w of packWords) {
        if (!existingWordKeys.has(wordKey(w))) {
          if (isAdjective(w)) adjs = addUniqueWord(adjs, w);
          else verbs = addUniqueWord(verbs, w);
        }
        keys.add(wordKey(w));
      }
      if (existing) {
        nextLists = nextLists.map((l) =>
          l.id === id ? { ...l, name: pack.name, wordKeys: [...keys] } : l,
        );
      } else {
        nextLists = [...nextLists, { id, name: pack.name, wordKeys: [...keys] }];
      }
      enableIds.push(id);
    }
    setCustomVerbs(verbs);
    setCustomAdjectives(adjs);
    setWordLists(nextLists);
    const merged = [...new Set([...selectedIds, ...enableIds])];
    setPracticePrefs({ ...practicePrefs, wordListIds: merged });
    return enableIds;
  }

  function importPack(pack) {
    const [id] = importPacks([pack]);
    if (id) setActiveId(id);
    setMsg(`Imported ${pack.words.length} words from ${pack.name}.`);
  }

  function enableGroup(level, packs) {
    importPacks(packs);
    setMsg(`Enabled ${packs.length} ${level} pack${packs.length === 1 ? '' : 's'} for Practice.`);
  }

  function disableGroup(level, packs) {
    const ids = new Set(packs.map((p) => 'pack-' + p.id));
    setPracticePrefs({ ...practicePrefs, wordListIds: selectedIds.filter((x) => !ids.has(x)) });
    setMsg(`Disabled ${packs.length} ${level} pack${packs.length === 1 ? '' : 's'}. Lists kept.`);
  }

  async function generateAIList() {
    if (!geminiKey) return;
    if (aiLoading) {
      aiAbortRef.current?.abort();
      aiAbortRef.current = null;
      setAiLoading(false);
      return;
    }
    const controller = new AbortController();
    aiAbortRef.current = controller;
    const count = Math.max(5, Math.min(24, Number(aiCount) || 10));
    const activeSeen = new Set(active?.wordKeys || []);
    const avoid = words
      .filter((w) => activeSeen.has(wordKey(w)))
      .slice(0, 80)
      .map((w) => `${w.dict} (${w.reading}, ${GROUP_NAMES[w.group] || w.group})`)
      .join(', ');
    setAiLoading(true);
    setAiErr('');
    setAiRows([]);
    setMsg('');
    try {
      const prompt = `Build a targeted Japanese conjugation drill list.\n\nTarget level/course: ${aiTarget}\nTopic or situation: ${aiTopic || 'general daily life'}\nDesired size: ${count} words\nAvoid words already in the active list when possible: ${avoid || 'none'}\n\nReturn ONLY JSON with this exact shape:\n{"words":[{"dict":"Japanese dictionary form or adjective stem","reading":"hiragana only","meaning":"short English meaning","group":"ichidan|godan|suru|kuru|i-adjective|na-adjective","jlpt":"N5|N4|N3|N2|N1","reason":"why this is useful for conjugation practice"}]}\n\nUse real, common learner-appropriate words. Mix verbs and adjectives. Prefer words that exercise different conjugation patterns. JLPT labels are community estimates, so be practical instead of pretending official certainty.`;
      const reply = await callGemini(
        [{ role: 'user', parts: [{ text: prompt }] }],
        geminiKey,
        1800,
        0.25,
        aiSystemFromPrefs(
          practicePrefs,
          'You create accurate Japanese study lists for conjugation practice. Return valid JSON only. Do not invent readings or impossible groups.',
        ),
      );
      const rows = parseScannerAIWords(reply).slice(0, count);
      if (!rows.length) throw new Error('AI did not return valid verb/adjective rows.');
      if (!controller.signal.aborted) setAiRows(rows);
    } catch (e) {
      if (!controller.signal.aborted) setAiErr(e.message || 'AI list generation failed.');
    }
    if (!controller.signal.aborted) setAiLoading(false);
    aiAbortRef.current = null;
  }

  function addAIRowsToList() {
    if (!aiRows.length) return;
    const id = active?.id || `ai-list-${Date.now().toString(36)}`;
    const listName = active?.name || `AI ${aiTarget} ${aiTopic || 'practice'}`.trim();
    const seed = active || { id, name: listName, wordKeys: [] };
    let nextLists = active ? wordLists : [...wordLists, seed];
    let verbs = customVerbs,
      adjs = customAdjectives,
      keys = new Set(seed.wordKeys || []);
    const existingWordKeys = new Set(words.map(wordKey));
    for (const row of aiRows) {
      const key = wordKey(row);
      if (!existingWordKeys.has(key)) {
        if (isAdjective(row)) adjs = addUniqueWord(adjs, row);
        else verbs = addUniqueWord(verbs, row);
      }
      keys.add(key);
    }
    nextLists = nextLists.map((l) =>
      l.id === id ? { ...l, name: listName, wordKeys: [...keys] } : l,
    );
    setCustomVerbs(verbs);
    setCustomAdjectives(adjs);
    setWordLists(nextLists);
    setActiveId(id);
    if (!selectedIds.includes(id)) {
      setPracticePrefs({ ...practicePrefs, wordListIds: [...selectedIds, id] });
    }
    setMsg(
      `Added ${aiRows.length} AI word${aiRows.length === 1 ? '' : 's'} to ${listName} and enabled it for Practice.`,
    );
    setAiRows([]);
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[280px_1fr]">
      <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 overflow-hidden">
        <div className="p-4 border-b border-stone-100 dark:border-stone-800">
          <h3 className="font-medium mb-3 text-stone-800 dark:text-stone-200">My lists</h3>
          <div className="flex gap-2">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') createList();
              }}
              placeholder="New list name"
              aria-label="New list name"
              className="min-w-0 flex-1 px-3 py-2 text-sm border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-950 text-stone-800 dark:text-stone-200 rounded-lg focus:border-indigo-500 focus-visible:ring-2 focus-visible:ring-indigo-500/40 focus:outline-none"
            />
            <button
              type="button"
              aria-label="Create list"
              title="Create list"
              onClick={createList}
              className="inline-flex min-h-10 min-w-10 items-center justify-center bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg transition"
            >
              <IconPlus className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div className="divide-y divide-stone-50 dark:divide-stone-800">
          {wordLists.length === 0 ? (
            <div className="p-6 text-sm text-stone-600 dark:text-stone-400">
              Create a list to scope Practice or collect textbook vocabulary.
            </div>
          ) : (
            wordLists.map((l) => {
              const inPractice = selectedIds.includes(l.id);
              const isConfirmingDelete = confirmDeleteId === l.id;
              const isEditing = editingId === l.id;
              return (
                <div
                  key={l.id}
                  className={`p-3 ${active?.id === l.id ? 'bg-indigo-50 dark:bg-indigo-950/25' : 'bg-white dark:bg-stone-900'}`}
                >
                  {isEditing ? (
                    <div className="space-y-2">
                      <input
                        value={editingName}
                        onChange={(e) => setEditingName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitRename(l.id);
                          if (e.key === 'Escape') setEditingId('');
                        }}
                        aria-label={`Rename ${l.name}`}
                        autoFocus
                        className="w-full rounded-lg border border-indigo-400 bg-white px-2.5 py-1.5 text-sm text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 dark:border-indigo-700 dark:bg-stone-950 dark:text-stone-100"
                      />
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => commitRename(l.id)}
                          className="min-h-8 flex-1 rounded-lg bg-indigo-600 px-2 py-1 text-xs font-medium text-white hover:bg-indigo-700"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId('')}
                          className="min-h-8 rounded-lg border border-stone-200 px-2.5 py-1 text-xs text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveId(l.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="truncate font-medium text-stone-800 dark:text-stone-200">
                          {l.name}
                        </div>
                        <div className="text-xs tabular-nums text-stone-600 dark:text-stone-400">
                          {resolvedListCounts.get(l.id) || 0} words
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => startRename(l)}
                        aria-label={`Rename ${l.name}`}
                        title="Rename list"
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 hover:text-stone-800 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-200 transition"
                      >
                        <IconPen className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                  <div className="flex gap-2 mt-2">
                    <button
                      type="button"
                      aria-pressed={inPractice}
                      onClick={() => toggleActiveFilter(l.id)}
                      className={`min-h-8 flex-1 px-2 py-1.5 rounded-lg text-xs border transition ${
                        inPractice
                          ? 'bg-stone-800 text-white border-stone-800 dark:bg-indigo-600 dark:border-indigo-600'
                          : 'border-stone-200 dark:border-stone-800 text-stone-700 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800'
                      }`}
                    >
                      {inPractice ? 'In Practice' : 'Use for Practice'}
                    </button>
                    {isConfirmingDelete ? (
                      <>
                        <button
                          type="button"
                          onClick={() => deleteList(l.id)}
                          aria-label={`Confirm delete ${l.name}`}
                          className="min-h-8 px-2.5 py-1.5 rounded-lg bg-rose-600 text-white hover:bg-rose-700 text-xs font-medium"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId('')}
                          className="min-h-8 px-2 py-1.5 rounded-lg border border-stone-200 dark:border-stone-800 text-stone-700 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800 text-xs"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(l.id)}
                        aria-label={`Delete ${l.name}`}
                        className="min-h-8 px-2 py-1.5 border border-stone-200 dark:border-stone-800 text-stone-700 dark:text-stone-300 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg text-xs"
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
      <div className="space-y-4">
        {msg && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/25 dark:text-emerald-300"
          >
            {msg}
          </div>
        )}
        <details className="group bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-5 py-4 font-medium text-stone-800 dark:text-stone-200 [&::-webkit-details-marker]:hidden">
            <span>Built-in packs</span>
            <IconChevronDown className="h-4 w-4 text-stone-500 transition-transform group-open:rotate-180 dark:text-stone-400" />
          </summary>
          <div className="border-t border-stone-100 p-5 dark:border-stone-800">
            <p className="text-xs text-stone-600 dark:text-stone-400 mb-3">
              Seed Practice with curated JLPT-style packs, then edit them as normal lists. Enable or
              disable a whole level at once.
            </p>
            <div className="space-y-4">
              {packGroups.map(([level, packs]) => {
                const activeCount = packs.filter((p) =>
                  selectedIds.includes('pack-' + p.id),
                ).length;
                const allActive = activeCount === packs.length;
                return (
                  <div key={level}>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-sm text-stone-700 dark:text-stone-300">
                          JLPT {level}
                        </span>
                        <span className="text-[11px] tabular-nums text-stone-600 dark:text-stone-400">
                          {activeCount}/{packs.length} in Practice
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          allActive ? disableGroup(level, packs) : enableGroup(level, packs)
                        }
                        className={`px-2.5 py-1 rounded-lg text-xs border ${
                          allActive
                            ? 'bg-stone-800 text-white border-stone-800 dark:bg-indigo-600 dark:border-indigo-600'
                            : 'border-stone-200 dark:border-stone-800 text-stone-700 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800'
                        }`}
                      >
                        {allActive ? 'Disable all' : 'Enable all'}
                      </button>
                    </div>
                    <div className="grid sm:grid-cols-2 gap-2">
                      {packs.map((pack) => {
                        const inPractice = selectedIds.includes('pack-' + pack.id);
                        return (
                          <div
                            key={pack.id}
                            className="border border-stone-200 dark:border-stone-800 rounded-xl p-3 bg-white dark:bg-stone-950"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <div className="font-medium text-sm text-stone-800 dark:text-stone-200 flex items-center gap-1.5">
                                  {pack.name}
                                  {inPractice && (
                                    <span
                                      className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500"
                                      aria-label="In Practice"
                                      title="In Practice"
                                    />
                                  )}
                                </div>
                                <div className="text-xs text-stone-600 dark:text-stone-400 mt-0.5">
                                  {pack.desc}
                                </div>
                                <div className="text-[11px] tabular-nums text-stone-600 dark:text-stone-400 mt-1">
                                  {pack.words.length} words{inPractice ? ' · in Practice' : ''}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => importPack(pack)}
                                className="min-h-8 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs"
                              >
                                Import
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </details>
        <details className="group bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-5 py-4 font-medium text-stone-800 dark:text-stone-200 [&::-webkit-details-marker]:hidden">
            <span>AI list builder</span>
            <IconChevronDown className="h-4 w-4 text-stone-500 transition-transform group-open:rotate-180 dark:text-stone-400" />
          </summary>
          <div className="border-t border-stone-100 p-5 dark:border-stone-800">
            <div className="flex items-start justify-between gap-3 mb-3">
              <div>
                <h3 className="font-medium flex items-center gap-2 text-stone-800 dark:text-stone-200">
                  <IconSpark className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  Build a focused pack
                </h3>
                <p className="text-xs text-stone-600 dark:text-stone-400">
                  Generate a focused Practice pack by level, textbook lane, or real-life situation.
                </p>
              </div>
              <button
                type="button"
                onClick={generateAIList}
                disabled={!geminiKey}
                className="px-3 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white rounded-xl font-medium text-sm"
              >
                {aiLoading ? 'Cancel' : 'Build pack'}
              </button>
            </div>
            <div className="grid sm:grid-cols-[1fr_auto] gap-3">
              <fieldset>
                <legend className="text-xs text-stone-600 dark:text-stone-400 block mb-1">
                  Target
                </legend>
                <div className="flex flex-wrap gap-1.5">
                  {AI_LIST_TARGETS.map((target) => (
                    <button
                      type="button"
                      key={target}
                      onClick={() => setAiTarget(target)}
                      aria-pressed={aiTarget === target}
                      className={`px-2.5 py-1.5 rounded-lg border text-xs transition ${
                        aiTarget === target
                          ? 'bg-stone-800 text-white border-stone-800 dark:bg-indigo-600 dark:border-indigo-600'
                          : 'bg-white dark:bg-stone-950 border-stone-200 dark:border-stone-800 text-stone-700 dark:text-stone-300 hover:border-stone-300'
                      }`}
                    >
                      {target}
                    </button>
                  ))}
                </div>
              </fieldset>
              <div>
                <label
                  htmlFor="ai-list-word-count"
                  className="text-xs text-stone-600 dark:text-stone-400 block mb-1"
                >
                  Words
                </label>
                <input
                  id="ai-list-word-count"
                  type="number"
                  min="5"
                  max="24"
                  value={aiCount}
                  onChange={(e) => setAiCount(e.target.value)}
                  className="w-24 px-3 py-2 border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-950 text-stone-800 dark:text-stone-200 rounded-lg text-sm focus:border-indigo-500 focus-visible:ring-2 focus-visible:ring-indigo-500/40 focus:outline-none"
                />
              </div>
            </div>
            <div className="mt-3">
              <label
                htmlFor="ai-list-topic"
                className="text-xs text-stone-600 dark:text-stone-400 block mb-1"
              >
                Topic
              </label>
              <input
                id="ai-list-topic"
                value={aiTopic}
                onChange={(e) => setAiTopic(e.target.value)}
                placeholder="daily life, travel, restaurant, Genki lesson 7..."
                className="w-full px-3 py-2 border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-950 text-stone-800 dark:text-stone-200 rounded-lg text-sm focus:border-indigo-500 focus-visible:ring-2 focus-visible:ring-indigo-500/40 focus:outline-none"
                autoCorrect="off"
                spellCheck="false"
              />
            </div>
            {!geminiKey && (
              <div className="mt-2 text-xs text-stone-600 dark:text-stone-400">
                Gemini is not configured for custom Practice packs.
              </div>
            )}
            {aiErr && <div className="mt-2 text-sm text-rose-600 dark:text-rose-400">{aiErr}</div>}
            {!!aiRows.length && (
              <div className="mt-3 rounded-xl border border-stone-200 dark:border-stone-800 overflow-hidden">
                <div className="flex items-center justify-between gap-2 px-3 py-2 bg-stone-50 dark:bg-stone-950 border-b border-stone-200 dark:border-stone-800">
                  <div className="text-xs uppercase tracking-wider text-stone-600 dark:text-stone-400 tabular-nums">
                    {aiRows.length} generated words
                  </div>
                  <button
                    type="button"
                    onClick={addAIRowsToList}
                    className="px-3 py-1.5 bg-stone-800 dark:bg-stone-700 hover:bg-stone-900 text-white rounded-lg text-xs font-medium"
                  >
                    Add to {active?.name || 'new list'}
                  </button>
                </div>
                <div className="max-h-56 overflow-y-auto divide-y divide-stone-100 dark:divide-stone-800 bg-white dark:bg-stone-950">
                  {aiRows.map((row) => (
                    <div
                      key={wordKey(row)}
                      className="px-3 py-2 grid sm:grid-cols-[1fr_auto] gap-1.5 text-sm"
                    >
                      <div>
                        <span className="font-medium text-stone-800 dark:text-stone-200" lang="ja">
                          {row.dict}
                        </span>
                        {row.dict !== row.reading && (
                          <span className="ml-2 text-stone-600 dark:text-stone-400" lang="ja">
                            {row.reading}
                          </span>
                        )}
                        <div className="text-xs text-stone-600 dark:text-stone-400">
                          {row.meaning}
                        </div>
                      </div>
                      <div className="text-xs text-stone-600 dark:text-stone-400 sm:text-right">
                        {GROUP_NAMES[row.group] || row.group}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </details>
        {active ? (
          <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
              <div>
                <h3 className="font-medium text-stone-800 dark:text-stone-200">{active.name}</h3>
                <p className="text-xs text-stone-600 dark:text-stone-400">
                  Add starter or custom words, then enable lists for Practice.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {setTab && (resolvedListCounts.get(active.id) || 0) > 0 && (
                  <button
                    type="button"
                    onClick={() => practiceList(active.id)}
                    className="min-h-8 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 transition"
                  >
                    Practice this list →
                  </button>
                )}
                {selectedIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setPracticePrefs({ ...practicePrefs, wordListIds: [] })}
                    className="min-h-8 rounded-lg border border-stone-200 px-2.5 py-1 text-xs text-stone-600 hover:bg-stone-50 hover:text-stone-900 dark:border-stone-800 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-200"
                  >
                    Clear list filter
                  </button>
                )}
              </div>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <input
                aria-label="Search words for active list"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search words or conjugated forms"
                className="w-full flex-1 px-3 py-2 text-sm border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-950 text-stone-800 dark:text-stone-200 rounded-lg focus:border-indigo-500 focus-visible:ring-2 focus-visible:ring-indigo-500/40 focus:outline-none"
                autoCorrect="off"
                spellCheck="false"
              />
              <button
                type="button"
                aria-pressed={selectedOnly}
                onClick={() => setSelectedOnly((prev) => !prev)}
                className={`min-h-9 shrink-0 rounded-lg border px-3 py-1.5 text-xs font-medium tabular-nums transition ${
                  selectedOnly
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/35 dark:text-emerald-300'
                    : 'border-stone-200 text-stone-700 hover:bg-stone-50 dark:border-stone-800 dark:text-stone-300 dark:hover:bg-stone-800'
                }`}
              >
                Selected only ({resolvedListCounts.get(active.id) || 0})
              </button>
            </div>
            {visibleMatches.length === 0 ? (
              <div className="mt-3 rounded-xl border border-stone-200 p-5 text-center text-sm text-stone-600 dark:border-stone-800 dark:text-stone-400">
                {selectedOnly && !query.trim()
                  ? 'No words in this list yet. Turn off “Selected only” to add words.'
                  : 'No words match this search.'}
              </div>
            ) : (
              <div className="mt-3 max-h-72 overflow-y-auto grid sm:grid-cols-2 gap-2">
                {visibleMatches.map((w) => {
                  const isInList = activeKeys.has(wordKey(w));
                  return (
                    <button
                      key={wordKey(w)}
                      type="button"
                      aria-pressed={isInList}
                      disabled={!active}
                      onClick={() => toggleWord(w)}
                      className={`text-left px-3 py-2 rounded-xl border transition ${
                        isInList
                          ? 'bg-emerald-50 dark:bg-emerald-950/25 border-emerald-300 dark:border-emerald-800 text-stone-800 dark:text-stone-200'
                          : 'bg-white dark:bg-stone-950 border-stone-200 dark:border-stone-800 hover:border-indigo-300 dark:hover:border-indigo-900 text-stone-800 dark:text-stone-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium" lang="ja">
                          {w.dict}
                        </span>
                        <span className="text-[11px] text-stone-600 dark:text-stone-400">
                          {isInList ? 'Added · ' : ''}
                          {isAdjective(w) ? 'adj' : 'verb'}
                        </span>
                      </div>
                      <div className="text-xs text-stone-600 dark:text-stone-400" lang="ja">
                        {w.reading}
                      </div>
                      <div className="text-xs text-stone-600 dark:text-stone-400 truncate">
                        {w.meaning}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
            {visibleLimit < matches.length && (
              <button
                type="button"
                onClick={() => setVisibleLimit((current) => current + 30)}
                className="mt-3 w-full rounded-xl border border-stone-200 px-3 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50 dark:border-stone-800 dark:text-stone-200 dark:hover:bg-stone-800"
              >
                Load 30 more
              </button>
            )}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-center text-sm text-stone-600 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-400">
            Create or select a list to edit its words.
          </div>
        )}
      </div>
    </div>
  );
}
