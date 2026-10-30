import { useCallback, useRef } from 'react';

/**
 * Drives the fading top bar from scroll position without re-rendering.
 * Writes a 0..1 `--tp` CSS variable on the scroller; `.topbar-fade` (base.css)
 * reads it. Once past the fade range no further writes happen.
 */
export function useTopBarScroll() {
  const lastRef = useRef(-1);
  return useCallback((e) => {
    const el = e.currentTarget;
    const p = Math.min(1, Math.max(0, (el.scrollTop - 20) / 34));
    const rounded = Math.round(p * 50) / 50;
    if (rounded === lastRef.current) return;
    lastRef.current = rounded;
    el.style.setProperty('--tp', String(rounded));
  }, []);
}

export default useTopBarScroll;
