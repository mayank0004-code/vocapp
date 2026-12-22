import React, { createContext, useContext, useState, useEffect, useCallback, useRef, Suspense } from 'react';
import { m, AnimatePresence, PresenceContext } from 'framer-motion';
import { springs } from '../motion/springs';
import { getOpenSheetCount } from '../ui/sheetState';
import { isLegalPath } from '../config/legal';
import PageErrorBoundary from './PageErrorBoundary';

const NavStackContext = createContext(null);

export function NavStackProvider({ children }) {
  const [stack, setStack] = useState([]);
  const stackRef = useRef(stack);
  useEffect(() => {
    stackRef.current = stack;
  }, [stack]);

  // True when the page being removed should vanish without its slide-out:
  // the swipe gesture (ours or the OS's) has already animated it away.
  const [instantExit, setInstantExit] = useState(false);
  // Set when pop() itself consumes a history entry, so the resulting
  // popstate isn't treated as a second "back".
  const skipNextPopStateRef = useRef(false);
  const lastPathRef = useRef(typeof window !== 'undefined' ? window.location.pathname : '/');

  // Browser / OS back handling
  useEffect(() => {
    const handlePopState = () => {
      const nextPath = typeof window !== 'undefined' ? window.location.pathname : '/';
      if (isLegalPath(lastPathRef.current) || isLegalPath(nextPath)) {
        lastPathRef.current = nextPath;
        return;
      }
      lastPathRef.current = nextPath;
      if (skipNextPopStateRef.current) {
        skipNextPopStateRef.current = false;
        return;
      }
      // On touch devices the OS back gesture plays its own transition, so
      // don't replay ours on top of it.
      const isTouch = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
      setInstantExit(isTouch);
      setStack(prev => (prev.length > 0 ? prev.slice(0, -1) : prev));
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const push = useCallback((page) => {
    // page: { id, title, component, props, hideTab }
    // A double-tap (or a tap during the slide-in) must not stack the same
    // page twice.
    const current = stackRef.current;
    const top = current[current.length - 1];
    if (top && page.id && top.id === page.id) return;
    stackRef.current = [...current, page];
    window.history.pushState({ pageId: page.id || Date.now() }, '');
    setInstantExit(false);
    setStack(prev => [...prev, page]);
  }, []);

  // In-app back: remove the page right away, then consume the history entry
  // push() created so the browser/OS back button stays in sync.
  // `page` (optional) makes it a no-op if that page is no longer on top,
  // which stops a finished swipe from popping twice.
  const pop = useCallback((opts, page) => {
    const current = stackRef.current;
    if (current.length === 0) return;
    if (page && current[current.length - 1] !== page) return;
    stackRef.current = current.slice(0, -1);
    setInstantExit(opts?.instant === true);
    setStack(stackRef.current);
    if (window.history.state && window.history.state.pageId !== undefined) {
      skipNextPopStateRef.current = true;
      window.history.back();
    }
  }, []);

  // Escape closes only the top page, and never while a sheet or other
  // overlay above it is handling Escape itself.
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (stackRef.current.length === 0 || getOpenSheetCount() > 0) return;
      const el = document.activeElement;
      if (el && /^(INPUT|TEXTAREA|SELECT)$/i.test(el.tagName)) {
        el.blur();
        return;
      }
      pop();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pop]);

  const popToRoot = useCallback(() => {
    const depth = stackRef.current.length;
    if (depth > 0 && window.history.state && window.history.state.pageId !== undefined) {
      window.history.go(-depth);
    }
    setStack([]);
  }, []);

  const topPage = stack[stack.length - 1] || null;
  const isTabBarHidden = !!topPage?.hideTab;
  const hasPushed = stack.length > 0;

  return (
    <NavStackContext.Provider value={{ push, pop, popToRoot, stack, topPage, isTabBarHidden, hasPushed, instantExit }}>
      {children}
    </NavStackContext.Provider>
  );
}

const PAGE_VARIANTS = {
  exit: (instant) => ({
    x: '100%',
    transition: instant ? { duration: 0 } : springs.content
  })
};

export function NavPagesLayer() {
  const { stack, pop, instantExit } = useNav();

  return (
    <AnimatePresence custom={instantExit}>
      {stack.map((page, index) => {
        const isTop = index === stack.length - 1;
        const Component = page.component;

        return (
          <m.div
            key={page.key || page.id || index}
            initial={{ x: '100%' }}
            animate={{
              x: isTop ? '0%' : '-20%',
              opacity: isTop ? 1 : 0.6,
              scale: isTop ? 1 : 0.98
            }}
            custom={instantExit}
            variants={PAGE_VARIANTS}
            exit="exit"
            transition={springs.content}
            data-nav-page=""
            inert={!isTop ? true : undefined}
            aria-hidden={!isTop}
            style={{
              position: 'absolute',
              inset: 0,
              background: 'var(--bg)',
              zIndex: 35 + index,
              boxShadow: '-24px 0 48px rgba(0,0,0,0.45)',
              overflowY: 'auto',
              WebkitOverflowScrolling: 'touch',
              // Vertical scrolling stays native; horizontal moves reach the
              // edge-swipe handler instead of being cancelled by the browser.
              touchAction: 'pan-y',
              paddingBottom: page.hideTab ? '40px' : '96px'
            }}
          >
            <PresenceContext.Provider value={null}>
              <PageErrorBoundary onBack={() => pop(undefined, page)}>
                <Suspense fallback={<PageLoading />}>
                  <Component {...page.props} onBack={(opts) => pop(opts, page)} />
                </Suspense>
              </PageErrorBoundary>
            </PresenceContext.Provider>
          </m.div>
        );
      })}
    </AnimatePresence>
  );
}

// Shown only if a split page hasn't finished downloading yet
function PageLoading() {
  return (
    <div style={{ height: '100%', display: 'grid', placeItems: 'center' }}>
      <span className="spin" style={{ width: '22px', height: '22px', borderColor: 'var(--line)', borderTopColor: 'var(--acc2)' }} />
    </div>
  );
}

export function useNav() {
  const ctx = useContext(NavStackContext);
  if (!ctx) {
    throw new Error('useNav must be used within a NavStackProvider');
  }
  return ctx;
}

export default NavStackProvider;
