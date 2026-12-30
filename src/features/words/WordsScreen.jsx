import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useTopBarScroll } from '../../motion/useTopBarScroll';
import { useWords, useData } from '../../data/DataProvider';
import { useNav } from '../../app/NavStack';
import WordRow from './WordRow';
import WordDetailPage from './WordDetailPage';
import SwipeTabs from '../../ui/SwipeTabs';
import Button from '../../ui/Button';
import { Empty } from '../../ui/Feedback';
import { useLayout } from '../../motion/useLayout';
import { useTabActivation } from '../../motion/useTabActivation';
import { getOpenSheetCount } from '../../ui/sheetState';
import { restoreArchivedWord } from '../../services/db';
import { showToast } from '../../ui/Toast';
import { triggerHaptic } from '../../motion/haptics';
import { isWordDue, nextReviewLabel } from './wordStatus';
import { safeStr } from './wordFormat';

export function WordsScreen({ isActive = true, onStartSession = () => {} }) {
  const { activationKey } = useTabActivation(isActive);
  const { allWords, dueWords, savedWords, archivedWords = [], masteredWords } = useWords();
  const { currentUser, craft } = useData();
  const craftedSet = useMemo(() => new Set((craft?.craftedWords || []).map(w => String(w).toLowerCase())), [craft]);
  const { push, hasPushed } = useNav();
  const { isLaptop } = useLayout();
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [activeTab, setActiveTab] = useState(0);
  const [showArchived, setShowArchived] = useState(false);
  const [selectedWordState, setSelectedWordState] = useState(null);
  const handleTopBarScroll = useTopBarScroll();
  const tabsAnchorRef = useRef(null);

  // Switching tabs while scrolled deep into a long list would leave the
  // (shorter) new list out of view: bring the tab strip back to the top.
  const handleTabChange = (idx) => {
    setActiveTab(idx);
    const anchor = tabsAnchorRef.current;
    const scroller = anchor?.closest('.scroller');
    if (!anchor || !scroller) return;
    const stickAt = anchor.offsetTop - (isLaptop ? 0 : scroller.querySelector('.topbar-fade')?.offsetHeight || 0);
    if (scroller.scrollTop > stickAt) scroller.scrollTo({ top: stickAt, behavior: 'smooth' });
  };

  const query = searchQuery.trim().toLowerCase();

  // Due-first, then alphabetical sorting for "All" tab
  const sortedAllWords = useMemo(() => {
    return [...allWords].sort((a, b) => {
      const aIsDue = isWordDue(a);
      const bIsDue = isWordDue(b);
      if (aIsDue && !bIsDue) return -1;
      if (!aIsDue && bIsDue) return 1;
      return (a.word || '').localeCompare(b.word || '');
    });
  }, [allWords]);

  const filterList = (list) => {
    if (!query) return list;
    return list.filter(w =>
      (w.word || '').toLowerCase().includes(query) ||
      safeStr(w.definition).toLowerCase().includes(query)
    );
  };

  // Real "next review" hint for the empty Due tab (soonest upcoming nextReviewDate)
  const nextDueText = useMemo(() => {
    const now = Date.now();
    const upcoming = allWords
      .map(w => w.nextReviewDate)
      .filter(t => typeof t === 'number' && t > now);
    if (upcoming.length === 0) return 'Nothing due right now.';
    const label = nextReviewLabel(Math.min(...upcoming), now);
    return `Nothing due right now. Next review: ${label.replace(/^Due /, '')}.`;
  }, [allWords]);

  const tabSets = useMemo(() => [
    { id: 'all', label: 'All', count: allWords.length, list: filterList(sortedAllWords), emptyText: 'No words in your dictionary yet.' },
    { id: 'due', label: 'Due', count: dueWords.length, list: filterList(dueWords), emptyText: nextDueText },
    { id: 'saved', label: 'Saved', count: savedWords.length + archivedWords.length, list: filterList(savedWords), archivedList: filterList(archivedWords), emptyText: 'No saved words. Use “Save for later” after a lookup.' },
    { id: 'mastered', label: 'Mastered', count: masteredWords.length, list: filterList(masteredWords), emptyText: 'No mastered words yet. Words reach Mastered after 21+ day intervals.' }
  ], [allWords, dueWords, savedWords, archivedWords, masteredWords, sortedAllWords, query, nextDueText]);

  const currentTabList = tabSets[activeTab]?.list || [];

  // Active word on laptop: selected or first word in current list
  const activeSelectedWord = useMemo(() => {
    if (selectedWordState) {
      const exists = currentTabList.find(w => w.word === selectedWordState.word);
      if (exists) return exists;
    }
    return currentTabList[0] || null;
  }, [selectedWordState, currentTabList]);

  // Keyboard navigation on laptop: Up and Down arrow keys move through list
  useEffect(() => {
    if (!isLaptop || !isActive || hasPushed) return;

    const handleKeyDown = (e) => {
      if (getOpenSheetCount() > 0) return;
      const activeEl = document.activeElement;
      const isInput = activeEl && /^(INPUT|TEXTAREA|SELECT)$/i.test(activeEl.tagName);
      if (isInput) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const currentIndex = currentTabList.findIndex(w => w.word === activeSelectedWord?.word);
        if (currentIndex < currentTabList.length - 1) {
          setSelectedWordState(currentTabList[currentIndex + 1]);
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const currentIndex = currentTabList.findIndex(w => w.word === activeSelectedWord?.word);
        if (currentIndex > 0) {
          setSelectedWordState(currentTabList[currentIndex - 1]);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isLaptop, isActive, hasPushed, currentTabList, activeSelectedWord]);

  const handleWordClick = (word) => {
    if (isLaptop) {
      setSelectedWordState(word);
    } else {
      push({
        id: `word-${word.word}`,
        title: word.word,
        component: WordDetailPage,
        props: {
          word,
          backLabel: 'Words',
          onPractice: (w) => onStartSession('practice-word', { wordData: w }),
          onAddStage: (w, slot) => onStartSession('stage-addon', { wordData: w, targetSlot: slot })
        },
        hideTab: false
      });
    }
  };

  // minHeight, not height: with a fixed height a long list makes flexbox
  // shrink the header and the due banner (which clips) down to nothing.
  const renderListPanel = () => (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100%' }}>
      {/* Fading top bar (driven by --tp, no re-render on scroll) */}
      <div className="topbar-fade" style={{ height: 'var(--topH)' }}>
        <span>Words</span>
      </div>

      {/* Top Header */}
      <header
        style={{
          padding: '8px 20px 4px',
          display: 'flex',
          flexDirection: 'column'
        }}
      >
        <small style={{ fontSize: '13px', color: 'var(--mute)', fontWeight: 500, display: 'block', marginBottom: '2px' }}>
          {allWords.length} {allWords.length === 1 ? 'word' : 'words'}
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
          Words
        </h1>
      </header>

      {/* Search Bar with Animated Cancel */}
      <div
        style={{
          margin: '14px 16px 0',
          display: 'flex',
          alignItems: 'center',
          gap: '8px'
        }}
      >
        <div
          style={{
            flex: 1,
            height: '40px',
            borderRadius: '12px',
            padding: '0 12px',
            background: 'var(--card2)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            border: isSearchFocused ? '1px solid rgba(124,136,255,0.5)' : '1px solid transparent',
            transition: 'border-color 0.2s ease'
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8E8E93" strokeWidth="2.2" strokeLinecap="round">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onFocus={() => setIsSearchFocused(true)}
            onBlur={() => {
              if (!searchQuery) setIsSearchFocused(false);
            }}
            placeholder="Search your words"
            aria-label="Search your words"
            autoComplete="off"
            spellCheck="false"
            style={{
              flex: 1,
              minWidth: 0,
              background: 'none',
              border: 0,
              outline: 0,
              fontSize: '15px',
              color: 'var(--fg)'
            }}
          />
        </div>
        {isSearchFocused && (
          <button
            onClick={() => {
              setSearchQuery('');
              setIsSearchFocused(false);
            }}
            style={{
              color: 'var(--acc2)',
              fontSize: '15px',
              whiteSpace: 'nowrap',
              cursor: 'pointer'
            }}
          >
            Cancel
          </button>
        )}
      </div>

      {/* Due Banner Shortcut with Shimmer Highlight */}
      {dueWords.length > 0 && (
        <div style={{ margin: '12px 16px 0', borderRadius: '12px', overflow: 'hidden', flexShrink: 0 }} className="shimmer-sweep">
          <Button
            variant="pri"
            size="sm"
            onClick={() => onStartSession('reviews')}
          >
            Review the {dueWords.length} due {dueWords.length === 1 ? 'word' : 'words'}
          </Button>
        </div>
      )}

      {/* 4 Swipeable Segmented Tabs */}
      <div ref={tabsAnchorRef} style={{ marginTop: '12px', flex: 1, display: 'flex', flexDirection: 'column' }}>
        <SwipeTabs
          tabs={tabSets.map(t => ({ id: t.id, label: t.label, count: t.count }))}
          activeIndex={activeTab}
          onChange={handleTabChange}
          stickyTop="var(--topH)"
        >
          {tabSets.map((tab) => (
            <div key={tab.id} style={{ padding: '14px 16px 8px' }}>
              {tab.list.length > 0 ? (
                <div
                  key={`list-${tab.id}`}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    background: 'var(--card)',
                    borderRadius: '18px',
                    overflow: 'hidden',
                    border: '1px solid var(--line)'
                  }}
                  className="wlist"
                >
                  {tab.list.map((wordItem, idx) => {
                    const isSelected = isLaptop && activeSelectedWord?.word === wordItem.word;
                    return (
                      <div
                        key={`${wordItem.word || wordItem.id}-${tab.id}`}
                        style={{
                          background: isSelected ? 'var(--card2)' : 'transparent',
                          transition: 'background 0.15s'
                        }}
                      >
                        <WordRow
                          word={wordItem}
                          index={idx}
                          isCrafted={craftedSet.has((wordItem.word || '').toLowerCase())}
                          onClick={() => handleWordClick(wordItem)}
                        />
                      </div>
                    );
                  })}
                </div>
              ) : (
                <Empty message={query ? 'No words match your search.' : (tab.archivedList?.length > 0 ? 'Active queue is clear — older words are in Archive below.' : tab.emptyText)}>
                  {query && (
                    <button
                      onClick={() => setSearchQuery('')}
                      style={{
                        marginTop: '10px',
                        color: 'var(--acc2)',
                        fontSize: '14.5px',
                        fontWeight: 500,
                        cursor: 'pointer'
                      }}
                    >
                      Show all words
                    </button>
                  )}
                </Empty>
              )}
              {tab.id === 'saved' && tab.archivedList?.length > 0 && (
                <div style={{ marginTop: '14px' }}>
                  <button
                    type="button"
                    onClick={() => setShowArchived(prev => !prev)}
                    aria-expanded={showArchived}
                    style={{
                      width: '100%',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '10px 14px',
                      borderRadius: '14px',
                      background: 'var(--card)',
                      border: '1px solid var(--line)',
                      color: 'var(--fg3)',
                      fontSize: '13.5px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      fontFamily: 'inherit'
                    }}
                  >
                    <span>Archived · {tab.archivedList.length}</span>
                    <span style={{ fontSize: '12px', color: 'var(--mute)' }}>{showArchived ? 'Hide' : 'Show'}</span>
                  </button>
                  {showArchived && (
                    <div
                      style={{
                        marginTop: '8px',
                        display: 'flex',
                        flexDirection: 'column',
                        background: 'var(--card)',
                        borderRadius: '18px',
                        overflow: 'hidden',
                        border: '1px solid var(--line)'
                      }}
                    >
                      {tab.archivedList.map((wordItem, idx) => (
                        <div key={`arch-${wordItem.word || wordItem.id}`} style={{ display: 'flex', alignItems: 'center', paddingRight: '12px' }}>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <WordRow
                              word={wordItem}
                              index={idx}
                              onClick={() => handleWordClick(wordItem)}
                            />
                          </div>
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => {
                              if (!currentUser?.uid) return;
                              const docId = wordItem.id || String(wordItem.word || '').toLowerCase();
                              triggerHaptic('success');
                              restoreArchivedWord(currentUser.uid, docId)
                                .then(() => showToast(<span>Restored <em className="serif">{wordItem.word}</em> to your queue</span>))
                                .catch(() => showToast(<span>Couldn’t restore <em className="serif">{wordItem.word}</em>.</span>));
                            }}
                            style={{ flex: 'none', width: 'auto', height: '30px', padding: '0 10px', fontSize: '12px', color: 'var(--acc2)', border: '1px solid rgba(124,136,255,0.3)' }}
                          >
                            Restore
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </SwipeTabs>
      </div>
    </div>
  );

  if (isLaptop) {
    return (
      <div
        style={{
          display: 'flex',
          height: '100%',
          width: '100%',
          overflow: 'hidden',
          background: 'var(--bg)'
        }}
      >
        {/* Left Column (420px): List, Search, Tabs */}
        <div
          className="scroller"
          onScroll={handleTopBarScroll}
          style={{
            width: '420px',
            flexShrink: 0,
            position: 'relative',
            borderRight: '1px solid var(--line)',
            height: '100%',
            overflowY: 'auto'
          }}
        >
          {renderListPanel()}
        </div>

        {/* Right Column: Inline WordDetailPage */}
        <div
          className="scroller"
          style={{
            flex: 1,
            position: 'relative',
            height: '100%',
            overflowY: 'auto',
            background: 'var(--bg)'
          }}
        >
          {activeSelectedWord ? (
            <div key={`detail-${activeSelectedWord.word}`} className="card-cascade" style={{ height: '100%' }}>
              <WordDetailPage
                word={activeSelectedWord}
                isInline={true}
                onPractice={(w) => onStartSession('practice-word', { wordData: w })}
                onAddStage={(w, slot) => onStartSession('stage-addon', { wordData: w, targetSlot: slot })}
              />
            </div>
          ) : (
            <div
              style={{
                display: 'grid',
                placeItems: 'center',
                height: '100%',
                color: 'var(--mute)',
                fontSize: '15px'
              }}
            >
              Select a word to view details
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className="scroller"
      onScroll={handleTopBarScroll}
      style={{
        background: 'var(--bg)',
        color: 'var(--fg)',
        fontFamily: 'var(--sans)',
        maxWidth: 'var(--content-max)',
        margin: '0 auto'
      }}
    >
      {renderListPanel()}
    </div>
  );
}

export default WordsScreen;
