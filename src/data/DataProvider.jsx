import React, { createContext, useContext, useEffect, useState, useMemo, useRef } from 'react';
import {
  listenToAllWords,
  listenToPendingWords,
  listenToUserStats,
  listenToMistakeCounts,
  listenToMistakeVault,
  listenToAnthology,
  listenToCraftStats,
  listenToStyleProfile,
  getUserSettings,
  saveUserSettings,
  calcCraftLevel,
  healOvershotIntervals
} from '../services/db';

const DataContext = createContext(null);

function getLocalDayKey(d = new Date()) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

export function DataProvider({ currentUser, children }) {
  const [words, setWords] = useState([]);
  const [pendingWords, setPendingWords] = useState([]);
  const [stats, setStats] = useState({ currentStreak: 0, highestStreak: 0, activeDates: [] });
  const [craft, setCraft] = useState({});
  const [styleProfile, setStyleProfile] = useState({ habits: [] });
  const [mistakeCounts, setMistakeCounts] = useState({});
  const [vault, setVault] = useState([]);
  const [anthology, setAnthology] = useState([]);
  const [settings, setSettings] = useState({
    notificationsEnabled: false,
    timingMode: 'smart',
    customTime: '18:00',
    englishLevel: 1,
    autoAdjustLevel: true,
    dailyNewWordGoal: 3
  });
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [dayKey, setDayKey] = useState(() => getLocalDayKey());
  const hasHealedIntervalsRef = useRef(false);

  // Keep dayKey current across midnight or when returning from background
  useEffect(() => {
    let timer = null;
    const syncDay = () => {
      const next = getLocalDayKey();
      setDayKey(prev => (prev === next ? prev : next));
    };
    const scheduleNextMidnight = () => {
      const now = new Date();
      const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
      const delay = Math.max(1000, nextMidnight - now.getTime() + 1000);
      timer = setTimeout(() => {
        syncDay();
        scheduleNextMidnight();
      }, delay);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') syncDay();
    };
    scheduleNextMidnight();
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  // Open listeners ONCE when currentUser is available
  useEffect(() => {
    if (!currentUser?.uid) {
      setWords([]);
      setPendingWords([]);
      setVault([]);
      setAnthology([]);
      setCraft({});
      setStyleProfile({ habits: [] });
      setLoading(false);
      setLoaded(true);
      return;
    }

    const uid = currentUser.uid;
    let requiredLoads = { words: false, pending: false, stats: false, craft: false };
    const markLoaded = (key) => {
      requiredLoads[key] = true;
      if (Object.values(requiredLoads).every(Boolean)) {
        setLoaded(true);
        setLoading(false);
      }
    };

    const unsubWords = listenToAllWords(uid, (data) => {
      setWords(data || []);
      markLoaded('words');
      if (!hasHealedIntervalsRef.current && Array.isArray(data) && data.length > 0) {
        hasHealedIntervalsRef.current = true;
        healOvershotIntervals(uid, data).catch(err => {
          console.warn('[DataProvider] Interval heal deferred:', err);
        });
      }
    });

    const unsubPending = listenToPendingWords(uid, (data) => {
      setPendingWords(data || []);
      markLoaded('pending');
    });

    const unsubStats = listenToUserStats(uid, (data) => {
      setStats(data || { currentStreak: 0, highestStreak: 0, activeDates: [] });
      markLoaded('stats');
    });

    const unsubCraft = listenToCraftStats(uid, (data) => {
      setCraft(data || {});
      markLoaded('craft');
    });

    const unsubStyle = listenToStyleProfile(uid, (data) => {
      setStyleProfile(data || { habits: [] });
    });

    const unsubMistakes = listenToMistakeCounts(uid, (data) => {
      setMistakeCounts(data || {});
    });

    const unsubVault = listenToMistakeVault(uid, (data) => {
      setVault(data || []);
    });

    const unsubAnthology = listenToAnthology(uid, (data) => {
      setAnthology(data || []);
    });

    getUserSettings(uid).then((data) => {
      if (data) setSettings(data);
    }).catch(console.error);

    return () => {
      unsubWords && unsubWords();
      unsubPending && unsubPending();
      unsubStats && unsubStats();
      unsubCraft && unsubCraft();
      unsubStyle && unsubStyle();
      unsubMistakes && unsubMistakes();
      unsubVault && unsubVault();
      unsubAnthology && unsubAnthology();
    };
  }, [currentUser?.uid]);

  // Derived Selectors
  const selectors = useMemo(() => {
    const now = Date.now();
    const DAY_MS = 24 * 60 * 60 * 1000;
    const ARCHIVE_MS = 14 * DAY_MS;
    const WARN_DAYS = 2;

    // Due words (interval-based SRS)
    const dueWords = words.filter(w =>
      typeof w.nextReviewDate === 'number' &&
      w.nextReviewDate > 0 &&
      w.nextReviewDate <= now
    );

    // Soft-archive partition (never auto-deleted): Active Queue (<=14d) vs Archived (>14d)
    const annotatedPending = pendingWords.map(w => {
      const queueStart = Math.max(w.restoredAt || 0, w.createdAt || 0) || now;
      const ageMs = Math.max(0, now - queueStart);
      const isArchived = ageMs >= ARCHIVE_MS;
      const daysUntilArchive = isArchived ? 0 : Math.ceil((ARCHIVE_MS - ageMs) / DAY_MS);
      const isArchivingSoon = !isArchived && daysUntilArchive <= WARN_DAYS;
      return {
        ...w,
        queueStart,
        isArchived,
        daysUntilArchive,
        isArchivingSoon,
        // Legacy display alias kept during transition
        dueLabel: isArchived
          ? 'Archived'
          : isArchivingSoon
          ? `Archives in ${daysUntilArchive}d`
          : `Saved ${Math.floor(ageMs / DAY_MS)}d ago`
      };
    });

    const activeSavedWords = annotatedPending
      .filter(w => !w.isArchived)
      .sort((a, b) => a.queueStart - b.queueStart);
    const archivedWords = annotatedPending
      .filter(w => w.isArchived)
      .sort((a, b) => b.queueStart - a.queueStart);
    const allPendingWords = [...activeSavedWords, ...archivedWords];
    const savedWords = activeSavedWords;

    // Mastered words (only words that have breached the 21 days due mark)
    const masteredWords = words.filter(w => typeof w.interval === 'number' && w.interval >= 21);

    // Learning words
    const learningWords = words.filter(w => !dueWords.includes(w) && !masteredWords.includes(w));

    // Open vs fixed mistakes
    const openMistakes = vault.filter(m => !m.isRedeemed && !m.fixed);
    const fixedMistakes = vault.filter(m => m.isRedeemed || m.fixed);

    // Craft stats, totals & rank from profile/craft
    const combinedTiers = {
      1: (craft.grammar?.tierCompletions?.[1] || 0) + (craft.flow?.tierCompletions?.[1] || 0) + (craft.context?.tierCompletions?.[1] || 0) + (craft.punctuation?.tierCompletions?.[1] || 0),
      2: (craft.grammar?.tierCompletions?.[2] || 0) + (craft.flow?.tierCompletions?.[2] || 0) + (craft.context?.tierCompletions?.[2] || 0) + (craft.punctuation?.tierCompletions?.[2] || 0),
      3: (craft.grammar?.tierCompletions?.[3] || 0) + (craft.flow?.tierCompletions?.[3] || 0) + (craft.context?.tierCompletions?.[3] || 0) + (craft.punctuation?.tierCompletions?.[3] || 0),
      4: (craft.grammar?.tierCompletions?.[4] || 0) + (craft.flow?.tierCompletions?.[4] || 0) + (craft.context?.tierCompletions?.[4] || 0) + (craft.punctuation?.tierCompletions?.[4] || 0),
    };
    const totalCraftXp = (craft.grammar?.xp || 0) + (craft.flow?.xp || 0) + (craft.context?.xp || 0) + (craft.punctuation?.xp || 0);
    const totalCraftSolved = (craft.grammar?.solved || 0) + (craft.flow?.solved || 0) + (craft.context?.solved || 0) + (craft.punctuation?.solved || 0);
    const craftLevelInfo = calcCraftLevel(totalCraftXp, combinedTiers);

    // Calm daily plan: due reviews, capped daily new-word intake (1 sentence each or Combo Write),
    // and daily tune-up drills. Never treats the full 50+ backlog as owed today.
    const DRILL_GOAL = 2;
    const todayStr = dayKey;
    const isToday = stats.today?.date === todayStr;
    const reviewsDone = isToday ? (stats.today?.reviewsDone || 0) : 0;
    const drillsDone = isToday ? (stats.today?.drillsDone || 0) : 0;
    const wordsAddedToday = isToday
      ? (typeof stats.today?.wordsAdded === 'number' ? stats.today.wordsAdded : (stats.today?.wordWritten ? 1 : 0))
      : 0;
    const wordWritten = wordsAddedToday > 0;

    const dailyGoal = [1, 2, 3, 5].includes(settings?.dailyNewWordGoal) ? settings.dailyNewWordGoal : 3;
    const newWordTarget = Math.min(dailyGoal, wordsAddedToday + activeSavedWords.length);
    const wordsRemainingToday = Math.max(0, newWordTarget - wordsAddedToday);
    const queueDaysEstimate = activeSavedWords.length > 0 ? Math.ceil(activeSavedWords.length / dailyGoal) : 0;

    const reviewsLeft = dueWords.length;
    const writingPlanned = newWordTarget > 0;
    const drillsCounted = Math.min(drillsDone, DRILL_GOAL);
    const totalItems = reviewsDone + reviewsLeft + newWordTarget + DRILL_GOAL;
    const itemsDone = reviewsDone + Math.min(wordsAddedToday, newWordTarget) + drillsCounted;

    const todayPlan = {
      date: todayStr,
      reviewsDueCount: reviewsLeft,
      reviewsDone,
      drillsDone,
      drillGoal: DRILL_GOAL,
      drillsRemaining: DRILL_GOAL - drillsCounted,
      dailyGoal,
      wordsAddedToday,
      newWordTarget,
      wordsRemainingToday,
      queueDaysEstimate,
      wordWritten,
      writingPlanned,
      itemsDone,
      totalItems,
      isComplete: itemsDone >= totalItems
    };

    return {
      dueWords,
      savedWords,
      activeSavedWords,
      archivedWords,
      allPendingWords,
      masteredWords,
      learningWords,
      openMistakes,
      fixedMistakes,
      craft,
      totalCraftXp,
      totalCraftSolved,
      craftLevelInfo,
      todayPlan
    };
  }, [words, pendingWords, stats, craft, vault, settings?.dailyNewWordGoal, dayKey]);

  const updateSettingsHandler = async (newSettings) => {
    if (!currentUser?.uid) return;
    let previous = null;
    setSettings(prev => {
      previous = prev;
      return { ...prev, ...newSettings };
    });
    try {
      await saveUserSettings(currentUser.uid, newSettings);
    } catch (err) {
      if (previous) setSettings(previous);
      throw err;
    }
  };

  const contextValue = {
    currentUser,
    loading,
    loaded,
    words,
    pendingWords,
    stats,
    craft,
    styleProfile,
    mistakeCounts,
    vault,
    anthology,
    settings,
    updateSettings: updateSettingsHandler,
    ...selectors
  };

  return (
    <DataContext.Provider value={contextValue}>
      {children}
    </DataContext.Provider>
  );
}

/**
 * Holds the data context still for a subtree while `active` is false, so a
 * hidden tab doesn't re-render on every Firestore update. It catches up with
 * the latest data the moment it becomes active again.
 */
export function FreezeData({ active, children }) {
  const live = useContext(DataContext);
  const frozenRef = useRef(live);
  if (active) frozenRef.current = live;
  return (
    <DataContext.Provider value={active ? live : frozenRef.current}>
      {children}
    </DataContext.Provider>
  );
}

export function useData() {
  const ctx = useContext(DataContext);
  if (!ctx) {
    throw new Error('useData must be used within a DataProvider');
  }
  return ctx;
}

export function useWords() {
  const {
    words,
    dueWords,
    savedWords,
    activeSavedWords,
    archivedWords,
    allPendingWords,
    masteredWords,
    learningWords,
    loading,
    loaded
  } = useData();
  return {
    allWords: words,
    dueWords,
    savedWords,
    activeSavedWords: activeSavedWords || savedWords,
    archivedWords: archivedWords || [],
    allPendingWords: allPendingWords || savedWords,
    masteredWords,
    learningWords,
    loading,
    loaded
  };
}

export function useStats() {
  const { stats, todayPlan, craft, totalCraftXp, totalCraftSolved, craftLevelInfo, loaded } = useData();
  return {
    stats,
    todayPlan,
    craft,
    totalCraftXp,
    totalCraftSolved,
    craftLevelInfo,
    currentStreak: stats.currentStreak,
    highestStreak: stats.highestStreak,
    loaded
  };
}

export function useVault() {
  const { vault, openMistakes, fixedMistakes, mistakeCounts } = useData();
  return { allMistakes: vault, openMistakes, fixedMistakes, mistakeCounts };
}

export function useAnthology() {
  const { anthology } = useData();
  return { anthology };
}

export function useSettings() {
  const { settings, updateSettings } = useData();
  return { settings, updateSettings };
}
