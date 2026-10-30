import React, { useRef, useState, useEffect, useLayoutEffect } from 'react';
import { m, useMotionValue, animate } from 'framer-motion';
import { springs, project } from '../motion/springs';
import { haptics } from '../motion/haptics';
import { useLayout } from '../motion/useLayout';

export function SwipeTabs({
  tabs = [], // [{ id, label, count }]
  activeIndex = 0,
  onChange = () => {},
  stickyTop = 0, // offset below a sticky bar above (e.g. 'var(--topH)')
  children // Array of tab pane elements
}) {
  const [currentIndex, setCurrentIndex] = useState(activeIndex);
  const indexRef = useRef(activeIndex);
  indexRef.current = currentIndex;
  // Panes other than the current one collapse to zero height once the slide
  // has finished, so a short tab never inherits the height of a long one.
  // These stay expanded while they are on screen (leaving or being dragged).
  const [openPanes, setOpenPanes] = useState(() => new Set([activeIndex]));
  const containerRef = useRef(null);
  const widthRef = useRef(0);
  const [width, setWidth] = useState(0);
  const x = useMotionValue(0);
  const suppressClickRef = useRef(false);
  const { isTouch } = useLayout();

  const panes = React.Children.toArray(children);
  const count = panes.length;

  const slideTo = (index, velocity = 0) => {
    const controls = animate(x, -index * widthRef.current, { ...springs.content, velocity });
    controls.then(() => setOpenPanes(new Set([index])));
  };

  // Keep the track aligned with the container width
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      widthRef.current = el.clientWidth;
      setWidth(el.clientWidth);
      x.jump(-indexRef.current * widthRef.current);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const goTo = (index, velocity = 0) => {
    const next = Math.max(0, Math.min(Math.max(count, tabs.length) - 1, index));
    setOpenPanes(prev => new Set([...prev, next]));
    if (next !== currentIndex) {
      haptics.switch();
      setCurrentIndex(next);
      onChange(next);
    }
    slideTo(next, velocity);
  };

  // Follow index changes made by the parent
  useEffect(() => {
    if (activeIndex === currentIndex) return;
    setCurrentIndex(activeIndex);
    setOpenPanes(prev => new Set([...prev, activeIndex]));
    slideTo(activeIndex);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex]);

  const handleTabClick = (index) => {
    if (index === currentIndex) return;
    goTo(index);
  };

  const swipeEnabled = isTouch && count > 1;

  return (
    // overflow-x: clip (not hidden) so the sticky header keeps sticking to the
    // page scroller; `hidden` would make this div the scroll container.
    <div style={{ width: '100%', overflowX: 'clip' }} ref={containerRef}>
      {/* Sticky Segmented Header */}
      <div
        style={{
          position: 'sticky',
          top: stickyTop,
          zIndex: 4,
          background: 'rgba(11, 11, 13, 0.86)',
          WebkitBackdropFilter: 'blur(20px) saturate(180%)',
          backdropFilter: 'blur(20px) saturate(180%)',
          borderBottom: '0.5px solid var(--line)'
        }}
        role="tablist"
      >
        <div style={{ position: 'relative', display: 'flex' }}>
          {tabs.map((tab, idx) => {
            const isActive = idx === currentIndex;
            return (
              <button
                key={tab.id || idx}
                role="tab"
                aria-selected={isActive}
                onClick={() => handleTabClick(idx)}
                style={{
                  flex: 1,
                  height: '46px',
                  fontSize: '14.5px',
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  color: isActive ? 'var(--fg)' : 'var(--mute)',
                  whiteSpace: 'nowrap',
                  cursor: 'pointer',
                  transition: 'color 0.2s ease'
                }}
              >
                {tab.label}
                {tab.count !== undefined && (
                  <i
                    className="num"
                    style={{
                      fontStyle: 'normal',
                      fontSize: '11.5px',
                      color: isActive ? 'var(--fg2)' : 'var(--mute)',
                      background: isActive ? 'var(--card3)' : 'var(--card2)',
                      padding: '2px 7px',
                      borderRadius: '9px',
                      fontWeight: 600,
                      transition: 'background 0.2s, color 0.2s'
                    }}
                  >
                    {tab.count}
                  </i>
                )}
              </button>
            );
          })}

          {/* Sliding Underline Indicator */}
          <m.span
            animate={{
              left: `${(currentIndex / Math.max(1, tabs.length)) * 100}%`,
              width: `${100 / Math.max(1, tabs.length)}%`
            }}
            transition={springs.content}
            style={{
              position: 'absolute',
              bottom: '-0.5px',
              height: '2.5px',
              borderRadius: '2px',
              background: 'var(--fg)'
            }}
          />
        </div>
      </div>

      {/* Horizontal Pager Panes */}
      {count > 0 && (
        <m.div
          drag={swipeEnabled ? 'x' : false}
          dragDirectionLock
          dragMomentum={false}
          dragElastic={0.18}
          dragConstraints={{ left: -(count - 1) * width, right: 0 }}
          onDragStart={() => {
            suppressClickRef.current = true;
            setOpenPanes(prev => new Set([...prev, currentIndex - 1, currentIndex + 1].filter(i => i >= 0 && i < count)));
          }}
          onDragEnd={(_, info) => {
            setTimeout(() => { suppressClickRef.current = false; }, 0);
            const w = widthRef.current || 1;
            const projected = -x.get() / w - project(info.velocity.x, 0.99) / w;
            const target = Math.round(Math.max(currentIndex - 1, Math.min(currentIndex + 1, projected)));
            goTo(target, info.velocity.x);
          }}
          // A swipe must not also open the row it started on
          onClickCapture={(e) => {
            if (suppressClickRef.current) {
              e.stopPropagation();
              e.preventDefault();
            }
          }}
          style={{
            x,
            display: 'flex',
            alignItems: 'flex-start',
            width: `${count * 100}%`,
            willChange: 'transform'
          }}
        >
          {panes.map((child, idx) => {
            const open = openPanes.has(idx) || idx === currentIndex;
            return (
              <div
                key={idx}
                role="tabpanel"
                aria-hidden={idx !== currentIndex}
                inert={idx !== currentIndex ? true : undefined}
                style={{
                  width: `${100 / count}%`,
                  flexShrink: 0,
                  minWidth: 0,
                  height: open ? 'auto' : 0,
                  overflow: open ? 'visible' : 'hidden'
                }}
              >
                {child}
              </div>
            );
          })}
        </m.div>
      )}
    </div>
  );
}

export default SwipeTabs;
