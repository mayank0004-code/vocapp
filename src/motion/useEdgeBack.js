import { useRef, useEffect } from 'react';
import { motionValue, animate } from 'framer-motion';
import { VelocityTracker, project, springs } from './springs';

/**
 * iOS-style edge-swipe back.
 * - The page tracks the finger 1:1 from where it was grabbed.
 * - On release a spring continues at the finger's velocity (no seam), toward
 *   wherever the gesture was heading (momentum projection).
 * - The finishing animation can be grabbed again mid-flight.
 * - The layer underneath is scrubbed with the same progress, so nothing is
 *   left to animate once the page is gone.
 */
export function useEdgeBack({ onPop, enabled = true }) {
  const targetRef = useRef(null);
  const onPopRef = useRef(onPop);
  useEffect(() => {
    onPopRef.current = onPop;
  }, [onPop]);

  // Escape is handled once, for the top page only, by NavStackProvider.

  useEffect(() => {
    const target = targetRef.current;
    if (!target || !enabled) return;
    // Move the whole page container (NavStack's wrapper), not just its content.
    const el = target.closest('[data-nav-page]') || target;

    // Edge swipe disabled on laptop
    const isLaptop = typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches;
    if (isLaptop) return;

    const x = motionValue(0);
    const tracker = new VelocityTracker();
    let gesture = null;
    let running = null; // in-flight finish/cancel animation
    let under = null;
    let underTransition = '';
    let popped = false;

    const width = () => el.clientWidth || 390;

    const findUnder = () => {
      if (el === target) return null;
      const prev = el.previousElementSibling;
      if (prev && prev.hasAttribute('data-nav-page')) return null;
      return document.querySelector('.screens-stage');
    };

    // Hand the layer underneath back to AppShell: drop our progress variable
    // and restore its own transition. Safe to call at any point.
    const releaseUnder = () => {
      if (!under) return;
      under.style.removeProperty('--swipe');
      under.style.transition = underTransition;
      under = null;
    };

    // Single source of truth: every change of x paints the page and the layer below.
    const unsubscribe = x.on('change', (v) => {
      const px = Math.max(0, v);
      el.style.transform = px === 0 ? '' : `translate3d(${px}px, 0, 0)`;
      // AppShell derives the layer's scale, shift and dimming from --swipe.
      if (under) under.style.setProperty('--swipe', String(Math.min(1, px / width())));
    });

    const handlePointerDown = (e) => {
      if (e.button > 0 || popped) return;
      const rect = el.getBoundingClientRect();
      // Only initiate within 28px of the page's (possibly moving) left edge
      if (e.clientX - rect.left > 28 || e.clientX < rect.left) return;

      // Interruptible: catch the page mid-flight and carry on from where it is.
      const interrupted = !!running;
      if (running) {
        running.stop();
        running = null;
      }

      tracker.reset();
      tracker.add(e.clientX, e.clientY);
      gesture = {
        // Respect the grab offset so the page doesn't jump under the finger
        originX: e.clientX - x.get(),
        startX: e.clientX,
        startY: e.clientY,
        pointerId: e.pointerId,
        isDragging: interrupted
      };
      if (interrupted) {
        try { el.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
      }
    };

    const handlePointerMove = (e) => {
      const g = gesture;
      if (!g || e.pointerId !== g.pointerId) return;

      if (!g.isDragging) {
        const dx = e.clientX - g.startX;
        const dy = e.clientY - g.startY;
        if (dx > 8 && dx > Math.abs(dy)) {
          g.isDragging = true;
          // Re-anchor so tracking starts exactly here, without an 8px jump
          g.originX = e.clientX - x.get();
          try { el.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
        } else if (Math.abs(dy) > 8) {
          gesture = null;
          return;
        }
      }

      if (g.isDragging) {
        if (!under) {
          under = findUnder();
          if (under) {
            underTransition = under.style.transition;
            under.style.transition = 'none';
          }
        }
        tracker.add(e.clientX, e.clientY);
        x.set(Math.max(0, e.clientX - g.originX));
      }
    };

    const handlePointerUp = () => {
      const g = gesture;
      gesture = null;
      if (!g || !g.isDragging) return;

      const w = width();
      const current = x.get();
      const velocity = tracker.get().x;
      // Decide from where the gesture is heading, and never against its direction
      const projected = current + project(velocity, 0.99);
      const commit = velocity > -200 && (projected > w * 0.5 || velocity > 600);

      if (commit) {
        running = animate(x, w, {
          ...springs.flick,
          velocity,
          restDelta: 1,
          restSpeed: 10,
          onComplete: () => {
            running = null;
            popped = true;
            // Hide before removal so the exit can't flash a frame
            el.style.visibility = 'hidden';
            if (onPopRef.current) onPopRef.current({ instant: true });
            // The layer is released when this page unmounts (cleanup below),
            // by which time AppShell has already switched it to its rest
            // state. The timeout only covers a pop that didn't happen.
            setTimeout(() => {
              if (el.isConnected) {
                el.style.visibility = '';
                el.style.transform = '';
                x.jump(0);
                popped = false;
              }
              releaseUnder();
            }, 800);
          }
        });
      } else {
        running = animate(x, 0, {
          ...springs.content,
          velocity,
          onComplete: () => {
            running = null;
            el.style.transform = '';
            releaseUnder();
          }
        });
      }
    };

    el.addEventListener('pointerdown', handlePointerDown);
    el.addEventListener('pointermove', handlePointerMove);
    el.addEventListener('pointerup', handlePointerUp);
    el.addEventListener('pointercancel', handlePointerUp);

    return () => {
      el.removeEventListener('pointerdown', handlePointerDown);
      el.removeEventListener('pointermove', handlePointerMove);
      el.removeEventListener('pointerup', handlePointerUp);
      el.removeEventListener('pointercancel', handlePointerUp);
      if (running) running.stop();
      unsubscribe();
      releaseUnder();
    };
  }, [enabled]);

  return targetRef;
}

export default useEdgeBack;
