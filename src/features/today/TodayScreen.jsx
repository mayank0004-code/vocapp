import React, { useState, useMemo } from 'react';
import { useTopBarScroll } from '../../motion/useTopBarScroll';
import { useWords, useStats, useVault, useAnthology, useData } from '../../data/DataProvider';
import { PILLARS, getRecommendedPillar, pillarOfMistake } from '../practice/craft';
import { DrillPage, AnthologyPage, SettingsPage } from '../lazyPages';
import { useNav } from '../../app/NavStack';
import Chip from '../../ui/Chip';
import BellPopover from './BellPopover';
import Stories from './Stories';
import SessionCard from './SessionCard';
import Capture from './Capture';
import SavedList from './SavedList';
import WordDetailPage from '../words/WordDetailPage';
import { useLayout } from '../../motion/useLayout';
import { useTabActivation } from '../../motion/useTabActivation';
import { pickSmartCombo } from '../session/comboPairing';

export function TodayScreen({
  isActive = true,
  onSwitchTab = () => {},
  onStartSession = () => {},
  onSignOut = () => {},
  onOpenLegal = () => {},
  onAccountDeleted = () => {}
}) {
  const { activationKey } = useTabActivation(isActive);
  const { currentUser } = useData();
  const { dueWords, savedWords, archivedWords = [] } = useWords();
  const { stats, todayPlan, currentStreak, highestStreak } = useStats();
  const displayStreak = currentStreak || 0;
  const { openMistakes, allMistakes } = useVault();
  const tuneUpPillar = PILLARS[getRecommendedPillar(allMistakes)];
  const drillsRemaining = todayPlan?.drillsRemaining ?? 0;
  const { anthology } = useAnthology();
  const { push } = useNav();
  const { isLaptop, isTablet } = useLayout();

  const [isBellOpen, setIsBellOpen] = useState(false);
  const handleTopBarScroll = useTopBarScroll();

  // Formatted date (e.g. "Monday, 12 October"), refreshed when day rolls over
  const todayDateKey = todayPlan?.date;
  const dateString = useMemo(() => {
    void todayDateKey;
    return new Date().toLocaleDateString('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long'
    });
  }, [todayDateKey]);

  // Words archiving within 2 days for bell indicator
  const expiringWords = useMemo(() => {
    return savedWords
      .filter(w => typeof w.daysUntilArchive === 'number' && w.daysUntilArchive <= 2)
      .sort((a, b) => a.daysUntilArchive - b.daysUntilArchive);
  }, [savedWords]);
  const expiringWord = expiringWords[0] || null;

  // Writing practice in the daily session uses the oldest active queued word
  const targetWordData = useMemo(() => {
    return [...savedWords].sort((a, b) => (a.queueStart || a.createdAt || 0) - (b.queueStart || b.createdAt || 0))[0] || null;
  }, [savedWords]);
  const targetWord = targetWordData?.word || '';

  // User avatar letter
  const avatarLetter = (currentUser?.displayName?.[0] || currentUser?.email?.[0] || '?').toUpperCase();

  const handleOpenSettings = () => {
    push({
      id: 'settings-screen',
      title: 'Settings',
      component: SettingsPage,
      props: { onSignOut, onOpenLegal, onAccountDeleted, backLabel: 'Today' },
      hideTab: true
    });
  };

  const handleOpenWord = (word) => {
    push({
      id: `word-${word.word}`,
      title: word.word,
      component: WordDetailPage,
      props: {
        word,
        backLabel: 'Today',
        onPractice: (w) => onStartSession('practice-word', { wordData: w }),
        onAddStage: (w, slot) => onStartSession('stage-addon', { wordData: w, targetSlot: slot })
      },
      hideTab: false
    });
  };

  const handleStoryAction = (actionType, data) => {
    if (actionType === 'practice-word') {
      onStartSession('practice-word', { wordData: savedWords.find(w => w.word === data?.word) || data });
    } else if (actionType === 'reviews') {
      onStartSession('reviews', {});
    } else if (actionType === 'fix-slip' && data) {
      push({
        id: `drill-fix-${data.id}`,
        title: 'Drill',
        component: DrillPage,
        props: { pillar: pillarOfMistake(data), initialTier: 3, mistake: data, backLabel: 'Today' },
        hideTab: true
      });
    } else if (actionType === 'anthology') {
      push({ id: 'anthology', title: 'Anthology', component: AnthologyPage, props: { backLabel: 'Today' }, hideTab: true });
    }
  };

  return (
    <div
      className="scroller"
      onScroll={handleTopBarScroll}
      style={{
        background: 'var(--bg)',
        color: 'var(--fg)',
        fontFamily: 'var(--sans)'
      }}
    >
      {/* Fading top bar (driven by --tp, no re-render on scroll) */}
      <div className="topbar-fade" style={{ height: 'var(--topH)' }}>
        <span>Today</span>
      </div>

      {/* Large Header Bar */}
      <header
        style={{
          maxWidth: 'var(--content-max)',
          margin: '0 auto',
          padding: '8px var(--gutter, 20px) 4px',
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          position: 'relative'
        }}
        className="lt"
      >
        <div className="t">
          <small
            style={{
              fontSize: '13px',
              color: 'var(--mute)',
              fontWeight: 500,
              display: 'block',
              marginBottom: '2px'
            }}
          >
            {dateString}
          </small>
          <h1
            style={{
              margin: 0,
              fontSize: isLaptop ? '40px' : '34px',
              fontWeight: 700,
              letterSpacing: '-0.03em',
              lineHeight: 1.08
            }}
          >
            Today
          </h1>
        </div>

        {/* Action Buttons: Streak, Bell, Avatar */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            paddingTop: '4px'
          }}
          className="acts"
        >
          {/* Streak Flame Chip */}
          <Chip
            variant="streak"
            onClick={() => onSwitchTab(3)}
            aria-label={`Current streak: ${displayStreak} ${displayStreak === 1 ? 'day' : 'days'}`}
          >
            <span className="num" style={{ fontWeight: 700 }}>
              {displayStreak}
            </span>
          </Chip>

          {/* Expiring Bell Button */}
          <button
            id="bellBtn"
            type="button"
            className="press"
            onClick={(e) => {
              e.stopPropagation();
              setIsBellOpen(prev => !prev);
            }}
            aria-expanded={isBellOpen}
            aria-label={expiringWord ? `${expiringWords.length} saved ${expiringWords.length === 1 ? 'word is' : 'words are'} archiving soon` : 'Words archiving soon'}
            style={{
              position: 'relative',
              width: '36px',
              height: '36px',
              borderRadius: '18px',
              background: 'var(--card2)',
              border: '1px solid var(--line)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--fg)',
              cursor: 'pointer'
            }}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
              <path d="M13.73 21a2 2 0 0 1-3.46 0" />
            </svg>

            {/* Notification Dot */}
            {expiringWord && (
              <span
                style={{
                  position: 'absolute',
                  top: '5px',
                  right: '6px',
                  width: '8px',
                  height: '8px',
                  borderRadius: '4px',
                  background: 'var(--org)',
                  border: '1.5px solid var(--bg)'
                }}
              />
            )}
          </button>

          {/* User Avatar Button */}
          <button
            id="avatar"
            type="button"
            className="avatar press"
            onClick={handleOpenSettings}
            aria-label="Account and settings"
            style={{
              width: '36px',
              height: '36px',
              borderRadius: '18px',
              background: 'var(--card3)',
              border: '1px solid var(--line)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 600,
              fontSize: '14.5px',
              color: 'var(--fg)',
              cursor: 'pointer'
            }}
          >
            {avatarLetter}
          </button>
        </div>

        {/* Bell Popover, anchored under the bell inside this header */}
        <BellPopover
          isOpen={isBellOpen}
          onClose={() => setIsBellOpen(false)}
          expiringWord={expiringWord}
          expiringCount={expiringWords.length}
          onPractice={(item) => onStartSession('practice-word', { wordData: item })}
        />
      </header>


      {/* Main Content Layout: 2 Columns on Tablet & Laptop, 1 Column on Phone */}
      {isTablet || isLaptop ? (
        <div
          className="today-cols"
          style={{
            maxWidth: 'var(--content-max)',
            margin: '0 auto',
            padding: '0 var(--gutter, 20px)',
            display: 'grid',
            gridTemplateColumns: isLaptop ? '7fr 5fr' : '1fr 1fr',
            gap: '24px',
            alignItems: 'start'
          }}
        >
          {/* Left Column: Session Card & Saved Shelf */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            <SessionCard
              dueWordsCount={dueWords.length}
              targetWord={targetWord}
              drillsRemaining={drillsRemaining}
              tuneUpLabel={tuneUpPillar?.label || 'Flow'}
              itemsDone={todayPlan?.itemsDone || 0}
              totalItems={todayPlan?.totalItems || 0}
              reviewsDone={todayPlan?.reviewsDone || 0}
              wordsAddedToday={todayPlan?.wordsAddedToday || 0}
              wordsRemainingToday={todayPlan?.wordsRemainingToday || 0}
              newWordTarget={todayPlan?.newWordTarget || 0}
              dailyGoal={todayPlan?.dailyGoal || 3}
              queueDaysEstimate={todayPlan?.queueDaysEstimate || 0}
              activeQueueCount={savedWords.length}
              streak={displayStreak}
              highestStreak={highestStreak}
              activeDates={stats?.activeDates || []}
              activationKey={activationKey}
              onStartSession={() => onStartSession('full', { wordData: targetWordData })}
              onOnlyReviews={() => onStartSession('reviews', {})}
              onOnlyDrills={() => onStartSession('drills', {})}
              onComboWrite={() => onStartSession('combo-write', { preselectedWords: pickSmartCombo(savedWords, 3) })}
            />

            <SavedList
              savedWords={savedWords}
              archivedWords={archivedWords}
              onPractice={(item) => onStartSession('practice-word', { wordData: item })}
              onComboWrite={(pre) => onStartSession('combo-write', { preselectedWords: pre })}
              onOpenWord={(item) => handleOpenWord(item)}
            />
          </div>

          {/* Right Column: Word Stories & Quick Capture */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            <Stories
              userId={currentUser?.uid || ''}
              dueWords={dueWords}
              savedWords={savedWords}
              vaultSlips={openMistakes}
              anthologySentences={anthology}
              activationKey={activationKey}
              onStoryAction={handleStoryAction}
            />

            <Capture
              onPractice={(wordData) => onStartSession('practice-word', { wordData })}
              onOpenInWords={(wordData) => handleOpenWord(wordData)}
            />
          </div>
        </div>
      ) : (
        <div style={{ maxWidth: 'var(--content-max)', margin: '0 auto' }}>
          {/* 1. Instagram Stories Word Rings */}
          <Stories
            userId={currentUser?.uid || ''}
            dueWords={dueWords}
            savedWords={savedWords}
            vaultSlips={openMistakes}
            anthologySentences={anthology}
            activationKey={activationKey}
            onStoryAction={handleStoryAction}
          />

          {/* 2. Word Capture first on phone, for quick access */}
          <Capture
            onPractice={(wordData) => onStartSession('practice-word', { wordData })}
            onOpenInWords={(wordData) => handleOpenWord(wordData)}
          />

          {/* 3. Unified Session Card */}
          <SessionCard
            dueWordsCount={dueWords.length}
            targetWord={targetWord}
            drillsRemaining={drillsRemaining}
            tuneUpLabel={tuneUpPillar?.label || 'Flow'}
            itemsDone={todayPlan?.itemsDone || 0}
            totalItems={todayPlan?.totalItems || 0}
            reviewsDone={todayPlan?.reviewsDone || 0}
            wordsAddedToday={todayPlan?.wordsAddedToday || 0}
            wordsRemainingToday={todayPlan?.wordsRemainingToday || 0}
            newWordTarget={todayPlan?.newWordTarget || 0}
            dailyGoal={todayPlan?.dailyGoal || 3}
            queueDaysEstimate={todayPlan?.queueDaysEstimate || 0}
            activeQueueCount={savedWords.length}
            streak={displayStreak}
            highestStreak={highestStreak}
            activeDates={stats?.activeDates || []}
            activationKey={activationKey}
            onStartSession={() => onStartSession('full', { wordData: targetWordData })}
            onOnlyReviews={() => onStartSession('reviews', {})}
            onOnlyDrills={() => onStartSession('drills', {})}
            onComboWrite={() => onStartSession('combo-write', { preselectedWords: pickSmartCombo(savedWords, 3) })}
          />

          {/* 4. Saved for Later Shelf (14-Day Soft Archive) */}
          <SavedList
            savedWords={savedWords}
            archivedWords={archivedWords}
            onPractice={(item) => onStartSession('practice-word', { wordData: item })}
            onComboWrite={(pre) => onStartSession('combo-write', { preselectedWords: pre })}
            onOpenWord={(item) => handleOpenWord(item)}
          />
        </div>
      )}
    </div>
  );
}

export default TodayScreen;
