import React, { useState } from 'react';
import { useAnySheetOpen } from '../ui/sheetState';
import { LazyMotion, domMax } from 'framer-motion';
import { DataProvider, FreezeData } from '../data/DataProvider';
import NavStackProvider, { useNav, NavPagesLayer } from './NavStack';
import TabBar, { TABS } from './TabBar';
import TodayScreen from '../features/today/TodayScreen';
import WordsScreen from '../features/words/WordsScreen';
import PracticeHub from '../features/practice/PracticeHub';
import ProgressScreen from '../features/progress/ProgressScreen';
import { SettingsPage, SessionOverlay, preloadPages, reloadForNewVersion } from '../features/lazyPages';
import PageErrorBoundary from './PageErrorBoundary';
import { ToastContainer } from '../ui/Toast';
import { useLayout } from '../motion/useLayout';
import '../styles/tokens.css';
import '../styles/base.css';

function ShellContent({ currentUser, logout, onOpenLegal = () => {}, onAccountDeleted = () => {} }) {
  const [activeTab, setActiveTab] = useState(0); // 0: Today, 1: Practice, 2: Words, 3: Progress
  const [sessionConfig, setSessionConfig] = useState({ isOpen: false, mode: 'full', payload: {} });
  const { isTabBarHidden, hasPushed, push, popToRoot } = useNav();
  const anySheetOpen = useAnySheetOpen();
  const { isLaptop } = useLayout();

  // The session overlay is loaded on first use, then stays mounted.
  const [sessionEverOpened, setSessionEverOpened] = useState(false);
  // Bumped per open so a session that crashed starts clean next time
  const [sessionKey, setSessionKey] = useState(0);
  React.useEffect(() => { preloadPages(); }, []);

  // Vite reports chunks that vanished in a deploy; reload once to recover.
  React.useEffect(() => {
    const onPreloadError = (e) => {
      if (reloadForNewVersion()) e.preventDefault();
    };
    window.addEventListener('vite:preloadError', onPreloadError);
    return () => window.removeEventListener('vite:preloadError', onPreloadError);
  }, []);

  const handleStartSession = (mode = 'full', payload = {}) => {
    // Drills live in the Practice tab (classic Studio engine), not in a session.
    if (mode === 'drills') {
      setActiveTab(1);
      return;
    }
    setSessionEverOpened(true);
    setSessionKey(k => k + 1);
    setSessionConfig({ isOpen: true, mode, payload });
  };

  const handleCloseSession = () => {
    setSessionConfig(prev => ({ ...prev, isOpen: false }));
  };

  const displayName = currentUser?.displayName || currentUser?.email?.split('@')[0] || '';
  const avatarLetter = (displayName[0] || '').toUpperCase();

  // Global keyboard shortcuts: 1-4 for tabs
  React.useEffect(() => {
    const handleKeyDown = (e) => {
      const activeEl = document.activeElement;
      const isInput = activeEl && /^(INPUT|TEXTAREA|SELECT)$/i.test(activeEl.tagName);
      if (isInput) return;

      if (/^[1-4]$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey && !sessionConfig.isOpen && !anySheetOpen && !hasPushed) {
        setActiveTab(parseInt(e.key, 10) - 1);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [sessionConfig.isOpen, anySheetOpen, hasPushed]);

  return (
    <div className="app">
      {/* Toast notifications layer */}
      <ToastContainer />

      {/* Laptop Left Sidebar (232px wide, >=1024px) */}
      {isLaptop && (
        <aside
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            bottom: 0,
            width: '232px',
            background: 'var(--well)',
            borderRight: '1px solid var(--line)',
            display: 'flex',
            flexDirection: 'column',
            zIndex: 30
          }}
        >
          {/* Logo Brand Header */}
          <div style={{ padding: '24px 20px 20px', display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontSize: '20px', fontWeight: 700, letterSpacing: '-0.02em', color: 'var(--fg)' }}>
              Vocapp
            </span>
          </div>

          {/* 4 Navigation Tabs */}
          <nav style={{ display: 'flex', flexDirection: 'column', gap: '4px', padding: '0 12px', flex: 1 }}>
            {TABS.map((tab, idx) => {
              const isActive = activeTab === idx;
              return (
                <button
                  key={tab.id}
                  onClick={() => {
                    if (hasPushed) popToRoot();
                    setActiveTab(idx);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    padding: '10px 14px',
                    borderRadius: '12px',
                    fontSize: '14px',
                    fontWeight: isActive ? 600 : 500,
                    color: isActive ? 'var(--acc2)' : 'var(--mute)',
                    background: isActive ? 'rgba(124, 136, 255, 0.14)' : 'transparent',
                    transition: 'background 0.2s, color 0.2s',
                    cursor: 'pointer',
                    textAlign: 'left'
                  }}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Settings & User Profile at Sidebar Bottom */}
          <div
            style={{
              padding: '16px 12px calc(16px + env(safe-area-inset-bottom, 0px))',
              borderTop: '1px solid var(--line)',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px'
            }}
          >
            <button
              onClick={() =>
                push({
                  id: 'settings-screen',
                  title: 'Settings',
                  component: SettingsPage,
                  props: { onSignOut: logout, onOpenLegal, onAccountDeleted },
                  hideTab: true
                })
              }
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                padding: '10px 14px',
                borderRadius: '12px',
                fontSize: '14px',
                fontWeight: 500,
                color: 'var(--mute)',
                cursor: 'pointer',
                textAlign: 'left',
                transition: 'color 0.2s'
              }}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
              </svg>
              <span>Settings</span>
            </button>
            {displayName && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '6px 14px' }}>
              <div
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '16px',
                  background: 'var(--card3)',
                  display: 'grid',
                  placeItems: 'center',
                  fontSize: '13px',
                  fontWeight: 600,
                  color: 'var(--fg)',
                  flexShrink: 0
                }}
              >
                {avatarLetter}
              </div>
              <div style={{ overflow: 'hidden' }}>
                <div
                  style={{
                    fontSize: '13px',
                    fontWeight: 500,
                    color: 'var(--fg)',
                    whiteSpace: 'nowrap',
                    textOverflow: 'ellipsis',
                    overflow: 'hidden'
                  }}
                >
                  {displayName}
                </div>
              </div>
            </div>
            )}
          </div>
        </aside>
      )}

      {/* Tab Screens Layer: all 4 mounted simultaneously, inactive ones hidden + inert */}
      <div
        className="screens-stage"
        inert={hasPushed ? true : undefined}
        aria-hidden={hasPushed}
        style={{
          position: 'absolute',
          left: isLaptop ? '232px' : 0,
          top: 0,
          bottom: 0,
          right: 0,
          // Pushed-back look while a page is open. `--swipe` (0..1) is set by
          // the edge-swipe gesture to scrub this layer back to rest; the
          // gesture never writes transform/opacity itself, so clearing
          // `--swipe` always lands on exactly the state chosen here.
          transform: hasPushed
            ? 'scale(calc(1 - 0.04 * (1 - var(--swipe, 0)))) translate3d(calc(-20px * (1 - var(--swipe, 0))), 0, 0)'
            : 'none',
          opacity: hasPushed ? 'calc(1 - 0.4 * (1 - var(--swipe, 0)))' : 1,
          transition: 'transform 0.4s cubic-bezier(0.32, 0.72, 0, 1), opacity 0.3s ease',
          pointerEvents: hasPushed ? 'none' : 'auto'
        }}
      >
        {/* Tab 0: Today */}
        <div
          className={`screen ${activeTab === 0 ? 'on' : ''}`}
          inert={activeTab !== 0 ? true : undefined}
          aria-hidden={activeTab !== 0}
        >
          <FreezeData active={activeTab === 0}>
            <TodayScreen
              isActive={activeTab === 0}
              onSwitchTab={setActiveTab}
              onStartSession={handleStartSession}
              onSignOut={logout}
              onOpenLegal={onOpenLegal}
              onAccountDeleted={onAccountDeleted}
            />
          </FreezeData>
        </div>

        {/* Tab 1: Practice */}
        <div
          className={`screen ${activeTab === 1 ? 'on' : ''}`}
          inert={activeTab !== 1 ? true : undefined}
          aria-hidden={activeTab !== 1}
        >
          <FreezeData active={activeTab === 1}>
            <PracticeHub
              isActive={activeTab === 1}
              onSwitchTab={setActiveTab}
            />
          </FreezeData>
        </div>

        {/* Tab 2: Words */}
        <div
          className={`screen ${activeTab === 2 ? 'on' : ''}`}
          inert={activeTab !== 2 ? true : undefined}
          aria-hidden={activeTab !== 2}
        >
          <FreezeData active={activeTab === 2}>
            <WordsScreen
              isActive={activeTab === 2}
              onStartSession={handleStartSession}
            />
          </FreezeData>
        </div>

        {/* Tab 3: Progress */}
        <div
          className={`screen ${activeTab === 3 ? 'on' : ''}`}
          inert={activeTab !== 3 ? true : undefined}
          aria-hidden={activeTab !== 3}
        >
          <FreezeData active={activeTab === 3}>
            <ProgressScreen
              isActive={activeTab === 3}
              onSwitchTab={setActiveTab}
            />
          </FreezeData>
        </div>
      </div>

      {/* Floating Scrubbable TabBar (Phone and Tablet only) */}
      {!isLaptop && (
        <TabBar
          activeTab={activeTab}
          onTabChange={setActiveTab}
          isHidden={isTabBarHidden || anySheetOpen}
        />
      )}

      {/* Pushed Pages Layer (above tab screens, below session overlay) */}
      <div
        style={{
          position: 'absolute',
          left: isLaptop ? '232px' : 0,
          top: 0,
          bottom: 0,
          right: 0,
          pointerEvents: hasPushed ? 'auto' : 'none',
          zIndex: 35
        }}
      >
        <NavPagesLayer />
      </div>

      {/* Fullscreen Session Overlay */}
      {sessionEverOpened && (
        <PageErrorBoundary key={sessionKey} overlay onBack={handleCloseSession}>
        <React.Suspense fallback={null}>
        <SessionOverlay
          isOpen={sessionConfig.isOpen}
          mode={sessionConfig.mode}
          targetWordData={sessionConfig.payload?.wordData || null}
          weakWords={sessionConfig.payload?.weak || []}
          preselectedWords={sessionConfig.payload?.preselectedWords || []}
          targetSlot={sessionConfig.payload?.targetSlot || null}
          writeMode={sessionConfig.payload?.writeMode || null}
          onClose={handleCloseSession}
          onGoToWords={() => {
            handleCloseSession();
            setActiveTab(2);
          }}
        />
        </React.Suspense>
        </PageErrorBoundary>
      )}
    </div>
  );
}

export default function AppShell({ currentUser, logout, onOpenLegal = () => {}, onAccountDeleted = () => {} }) {
  return (
    <LazyMotion features={domMax}>
      <DataProvider currentUser={currentUser}>
        <NavStackProvider>
          <ShellContent
            currentUser={currentUser}
            logout={logout}
            onOpenLegal={onOpenLegal}
            onAccountDeleted={onAccountDeleted}
          />
        </NavStackProvider>
      </DataProvider>
    </LazyMotion>
  );
}
