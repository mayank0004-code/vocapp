import React, { useEffect, useLayoutEffect, useRef } from 'react';

const format = (n, prefix, suffix) => `${prefix}${n.toLocaleString('en-GB')}${suffix}`;

/**
 * High-performance direct-DOM tabular numeric counter.
 * Counts from `start` each time it becomes enabled (tab activation), and from
 * the number currently shown when the value changes, writing ref.textContent
 * directly so no React re-render happens per frame.
 */
export function CountUp({
  value = 0,
  start = 0,
  duration = 750,
  suffix = '',
  prefix = '',
  enabled = true,
  className = '',
  style = {}
}) {
  const ref = useRef(null);
  const shownRef = useRef(enabled ? Number(start) || 0 : Number(value) || 0);
  const wasEnabledRef = useRef(false);

  // Text is owned by this component, not by React children, so React never
  // fights the animation over the same text node.
  useLayoutEffect(() => {
    if (ref.current) ref.current.textContent = format(shownRef.current, prefix, suffix);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const targetNum = Number(value) || 0;
    const justEnabled = enabled && !wasEnabledRef.current;
    wasEnabledRef.current = enabled;
    const reduced = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!enabled || reduced) {
      shownRef.current = targetNum;
      el.textContent = format(targetNum, prefix, suffix);
      return;
    }

    const fromNum = justEnabled ? Number(start) || 0 : shownRef.current;
    if (fromNum === targetNum) {
      shownRef.current = targetNum;
      el.textContent = format(targetNum, prefix, suffix);
      return;
    }

    let startTimestamp = null;
    let animId = null;
    const step = (timestamp) => {
      if (!startTimestamp) startTimestamp = timestamp;
      const progress = Math.min((timestamp - startTimestamp) / duration, 1);
      const ease = 1 - Math.pow(1 - progress, 3);
      const current = Math.round(fromNum + (targetNum - fromNum) * ease);
      shownRef.current = current;
      el.textContent = format(current, prefix, suffix);
      if (progress < 1) animId = requestAnimationFrame(step);
    };

    animId = requestAnimationFrame(step);
    return () => {
      if (animId) cancelAnimationFrame(animId);
    };
  }, [value, start, duration, enabled, prefix, suffix]);

  return <span ref={ref} className={className} style={{ font: 'inherit', color: 'inherit', ...style }} />;
}

export default CountUp;
