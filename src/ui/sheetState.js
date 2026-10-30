import { useSyncExternalStore } from 'react';

// Tracks how many bottom sheets are open so app chrome (the tab bar) can get
// out of the way while one is up.
let openCount = 0;
const listeners = new Set();
const emit = () => listeners.forEach(fn => fn());

export function registerOpenSheet() {
  openCount += 1;
  emit();
  return () => {
    openCount = Math.max(0, openCount - 1);
    emit();
  };
}

// Sheets and full-screen overlays (story viewer, session) register here so
// global shortcuts like Escape know something above the page owns them.
export function getOpenSheetCount() {
  return openCount;
}

const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export function useAnySheetOpen() {
  return useSyncExternalStore(subscribe, () => openCount > 0, () => false);
}
