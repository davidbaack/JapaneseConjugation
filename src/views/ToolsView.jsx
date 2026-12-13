import React, { useEffect, useState } from 'react';
import HorizontalTabList from '../components/HorizontalTabList.jsx';
import { IconBook, IconCheck, IconList, IconPen, IconSearch } from '../components/Icons.jsx';
import { useTablist } from '../components/useTablist.js';
import { useApp } from '../state/AppStateContext.jsx';
import ReferenceViewSub from './ReferenceViewSub.jsx';
import CheckView from './CheckView.jsx';
import ReviewInventoryView from './ReviewInventoryView.jsx';
import ListsViewSub from './ListsViewSub.jsx';
import CustomDictionaryViewSub from './CustomDictionaryViewSub.jsx';

const TOOL_TABS = [
  {
    id: 'lookup',
    label: 'Lookup',
    desc: 'Search real forms and launch targeted practice.',
    icon: IconSearch,
  },
  {
    id: 'check',
    label: 'Check',
    desc: 'Identify a conjugated form and diagnose close misses.',
    icon: IconCheck,
  },
  {
    id: 'words',
    label: 'Words',
    desc: 'Remove or restore words from automatic practice.',
    icon: IconBook,
  },
  { id: 'lists', label: 'Lists', desc: 'Manage saved practice decks.', icon: IconList },
  {
    id: 'dictionary',
    label: 'Custom words',
    desc: 'Add your own verbs and adjectives.',
    icon: IconPen,
  },
];

export default function ToolsView() {
  const {
    allAdjectives: adjectives,
    allVerbs: verbs,
    clearToolsFocus,
    customAdjectives,
    customVerbs,
    lookupReturn,
    setLookupReturn,
    practicePrefs,
    setCustomAdjectives,
    setCustomVerbs,
    setPracticePrefs,
    setState,
    setTab,
    setWordLists,
    state,
    activeGeminiKey: geminiKey,
    practiceWord,
    toolsFocus,
    wordLists,
  } = useApp();
  const [active, setActive] = useState('lookup');
  const [handoffQuery, setHandoffQuery] = useState(null);
  const activeTool = TOOL_TABS.find((tool) => tool.id === active) || TOOL_TABS[0];

  useEffect(() => {
    if (lookupReturn) {
      setActive('lookup');
      setLookupReturn(null);
    }
  }, [lookupReturn, setLookupReturn]);

  useEffect(() => {
    const tool = toolsFocus?.tool;
    if (tool && TOOL_TABS.some((item) => item.id === tool)) {
      setActive(tool);
      if (toolsFocus.query) {
        setHandoffQuery({ tool, query: toolsFocus.query, id: Date.now() });
      }
      clearToolsFocus?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toolsFocus]);

  function openTool(toolId, options = {}) {
    if (!TOOL_TABS.some((item) => item.id === toolId)) return;
    setActive(toolId);
    if (options.query) {
      setHandoffQuery({ tool: toolId, query: options.query, id: Date.now() });
    }
  }

  const { tabProps, panelProps } = useTablist(
    TOOL_TABS.map((tab) => tab.id),
    active,
    setActive,
  );

  const initialLookup =
    lookupReturn ||
    (handoffQuery?.tool === 'lookup' && handoffQuery.query ? { query: handoffQuery.query } : null);
  const initialCheckQuery = handoffQuery?.tool === 'check' ? handoffQuery.query : '';

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm dark:border-stone-800 dark:bg-stone-900 sm:p-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="text-xs uppercase tracking-wider text-stone-600 dark:text-stone-400">
              Tools
            </div>
            <h2 className="mt-1 text-xl font-semibold text-stone-950 dark:text-stone-50">
              Lookup, check, word lists, and word management.
            </h2>
          </div>
        </div>

        <HorizontalTabList
          activeId={active}
          ariaLabel="Tools"
          wrapperClassName="mt-4"
          fadeClassName="from-stone-50 dark:from-stone-950"
          className="flex flex-nowrap gap-1 overflow-x-auto rounded-xl border border-stone-200 bg-stone-50 p-1 [scrollbar-width:thin] dark:border-stone-800 dark:bg-stone-950"
        >
          {TOOL_TABS.map((tool) => {
            const isActiveTool = active === tool.id;
            const ToolIcon = tool.icon;
            return (
              <button
                key={tool.id}
                type="button"
                {...tabProps(tool.id)}
                onClick={() => setActive(tool.id)}
                className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm ${
                  isActiveTool
                    ? 'bg-stone-800 font-semibold text-white dark:bg-indigo-700'
                    : 'text-stone-600 hover:bg-white dark:text-stone-300 dark:hover:bg-stone-900'
                }`}
              >
                <ToolIcon className="h-4 w-4" />
                <span>{tool.label}</span>
              </button>
            );
          })}
        </HorizontalTabList>
        <p className="mt-2 text-xs text-stone-600 dark:text-stone-400">{activeTool.desc}</p>
      </section>

      <section {...panelProps(active)}>
        {active === 'lookup' && (
          <ReferenceViewSub
            key={handoffQuery?.tool === 'lookup' ? handoffQuery.id : 'lookup'}
            state={state}
            setState={setState}
            verbs={verbs}
            adjectives={adjectives}
            wordLists={wordLists}
            setWordLists={setWordLists}
            geminiKey={geminiKey}
            practicePrefs={practicePrefs}
            setPracticePrefs={setPracticePrefs}
            setTab={setTab}
            practiceWord={practiceWord}
            initialLookup={initialLookup}
            onOpenTool={openTool}
          />
        )}
        {active === 'check' && (
          <CheckView
            key={handoffQuery?.tool === 'check' ? handoffQuery.id : 'check'}
            initialQuery={initialCheckQuery}
            onOpenTool={openTool}
          />
        )}
        {active === 'words' && <ReviewInventoryView onOpenTool={openTool} />}
        {active === 'lists' && (
          <ListsViewSub
            words={[...verbs, ...adjectives]}
            customVerbs={customVerbs}
            setCustomVerbs={setCustomVerbs}
            customAdjectives={customAdjectives}
            setCustomAdjectives={setCustomAdjectives}
            wordLists={wordLists}
            setWordLists={setWordLists}
            practicePrefs={practicePrefs}
            setPracticePrefs={setPracticePrefs}
            geminiKey={geminiKey}
            setTab={setTab}
          />
        )}
        {active === 'dictionary' && (
          <CustomDictionaryViewSub
            customVerbs={customVerbs}
            setCustomVerbs={setCustomVerbs}
            customAdjectives={customAdjectives}
            setCustomAdjectives={setCustomAdjectives}
            geminiKey={geminiKey}
            state={state}
          />
        )}
      </section>
    </div>
  );
}
