import React, { Suspense, useEffect, useState } from 'react';
import HorizontalTabList from './components/HorizontalTabList.jsx';
import ViewSkeleton from './components/Skeleton.jsx';
import UpdatePrompt from './components/UpdatePrompt.jsx';
import { t } from './i18n/index.js';
import { AppStateProvider, useApp } from './state/AppStateContext.jsx';
import { useTablist } from './components/useTablist.js';

// Views — lazy-loaded so each gets its own chunk. Each view sources what it
// needs from the central app state via useApp(), so the shell renders them
// without prop-drilling.
const StudyView = React.lazy(() => import('./views/StudyView.jsx'));
const GuideView = React.lazy(() => import('./views/GuideView.jsx'));
const StatsView = React.lazy(() => import('./views/StatsView.jsx'));
const LessonsView = React.lazy(() => import('./views/LessonsView.jsx'));
const PracticeLabView = React.lazy(() => import('./views/PracticeLabView.jsx'));
const ToolsView = React.lazy(() => import('./views/ToolsView.jsx'));
const SettingsView = React.lazy(() => import('./views/SettingsView.jsx'));
const AuthModal = React.lazy(() => import('./components/AuthModal.jsx'));
const DevHistoryPanel = import.meta.env.DEV
  ? React.lazy(() => import('./components/DevHistoryPanel.jsx'))
  : null;

const TABS = ['practice', 'guide', 'stats', 'learn', 'drills', 'tools', 'settings'];

function AppShell() {
  const {
    tab,
    setTab,
    showAuthModal,
    authReturnFocusRef,
    setShowAuthModal,
    supabase,
    supabaseConfigured,
    supabaseStatus,
    supabaseError,
    retrySupabase,
    dataRecoveryError,
    localPersistenceBlocked,
  } = useApp();

  // Fetch sign-in UI on its first opening, then retain its existing form state
  // across closes just as the eagerly mounted dialog did.
  const [authRequested, setAuthRequested] = useState(false);
  useEffect(() => {
    if (showAuthModal) setAuthRequested(true);
  }, [showAuthModal]);

  const { tabProps, panelProps } = useTablist(TABS, tab, setTab);
  const contentWidthClass = tab === 'practice' ? '' : 'mx-auto max-w-4xl';

  return (
    <div
      className="min-h-screen bg-stone-50 dark:bg-stone-950 text-stone-800 dark:text-stone-200"
      style={{ fontFamily: '-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif' }}
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-indigo-600 focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:text-white focus:shadow-lg"
      >
        Skip to main content
      </a>
      <div className="mx-auto max-w-6xl px-4 py-3 sm:py-6">
        <header className="mb-2 min-[360px]:mb-4 sm:mb-6">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-stone-900 dark:text-stone-100">
              {t('app.title')}{' '}
              <span lang="ja" className="text-stone-600 dark:text-stone-400 font-normal">
                形屋
              </span>{' '}
              <span className="max-[359px]:hidden">
                <span aria-hidden="true" className="text-stone-400 font-normal">
                  ·
                </span>{' '}
                <span className="font-normal">{t('app.subtitle')}</span>
              </span>
            </h1>
          </div>
        </header>
        <UpdatePrompt />
        <nav aria-label="App sections" className="mb-3">
          <HorizontalTabList
            activeId={tab}
            ariaLabel="App sections"
            as="div"
            className="flex flex-nowrap gap-1 overflow-x-auto rounded-xl border border-stone-200 bg-white p-1 [scrollbar-width:thin] dark:border-stone-800 dark:bg-stone-900"
          >
            {TABS.map((id) => (
              <button
                key={id}
                type="button"
                {...tabProps(id)}
                onClick={() => setTab(id)}
                className={`min-w-[5.25rem] shrink-0 px-3 py-2 text-sm font-medium sm:flex-1 rounded-lg ${
                  tab === id
                    ? 'bg-stone-800 dark:bg-indigo-700 text-white font-semibold'
                    : 'text-stone-600 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800'
                }`}
              >
                {t(`nav.${id}`)}
              </button>
            ))}
          </HorizontalTabList>
        </nav>
        {dataRecoveryError && (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/20 dark:text-rose-200"
          >
            <p className="font-medium">
              {localPersistenceBlocked ? 'Saved data needs recovery' : 'Cloud sync needs attention'}
            </p>
            <p className="mt-1">
              {localPersistenceBlocked
                ? 'Your saved learner data is preserved. Saving and cloud sync are paused because it could not be safely loaded. Any practice you do now will not be saved.'
                : 'Your progress is saved in this browser. Cloud sync is paused; open backup and restore to review the recovery message.'}
            </p>
            <button
              type="button"
              onClick={() => setTab('settings')}
              className="mt-3 rounded-lg border border-current px-3 py-2 font-medium"
            >
              Open backup &amp; restore
            </button>
          </div>
        )}
        <main id="main-content" tabIndex={-1} className="focus:outline-none">
          <Suspense fallback={<ViewSkeleton />}>
            <div {...panelProps(tab)} className={contentWidthClass}>
              {tab === 'practice' && <StudyView />}
              {tab === 'guide' && <GuideView />}
              {tab === 'stats' && <StatsView />}
              {tab === 'learn' && <LessonsView />}
              {tab === 'drills' && <PracticeLabView />}
              {tab === 'tools' && <ToolsView />}
              {tab === 'settings' && <SettingsView />}
            </div>
          </Suspense>
        </main>
      </div>
      {(authRequested || showAuthModal) && (
        <Suspense
          fallback={
            <div
              role="status"
              aria-live="polite"
              className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/40 p-4 backdrop-blur-xs"
            >
              <div className="rounded-2xl border border-stone-200 bg-white px-5 py-4 text-sm font-medium text-stone-700 shadow-lg dark:border-stone-800 dark:bg-stone-900 dark:text-stone-200">
                Opening sign-in…
              </div>
            </div>
          }
        >
          <AuthModal
            isOpen={showAuthModal}
            onClose={() => setShowAuthModal(false)}
            supabase={supabase}
            configured={supabaseConfigured}
            clientStatus={supabaseStatus}
            clientError={supabaseError}
            onRetryClient={retrySupabase}
            returnFocusRef={authReturnFocusRef}
          />
        </Suspense>
      )}
      {DevHistoryPanel && (
        <Suspense fallback={null}>
          <DevHistoryPanel />
        </Suspense>
      )}
    </div>
  );
}

export default function App() {
  return (
    <AppStateProvider>
      <AppShell />
    </AppStateProvider>
  );
}
