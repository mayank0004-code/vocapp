import React, { useCallback, useEffect, useState, lazy, Suspense } from 'react';
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut
} from 'firebase/auth';
import { deleteToken } from 'firebase/messaging';
import { auth, provider, messaging, clearLocalData } from './firebase';
import { clearPracticeHintsCache } from './services/ai';
import { isLegalPath, normalizeAppPath } from './config/legal';
import Login from './pages/Login';
import LegalPage from './pages/LegalPage';
const AppShell = lazy(() => import('./app/AppShell'));

async function safeDeletePushToken() {
  if (!messaging || typeof Notification === 'undefined' || Notification.permission !== 'granted') {
    return;
  }
  try {
    await Promise.race([
      deleteToken(messaging),
      new Promise((resolve) => setTimeout(resolve, 1500))
    ]);
  } catch {
    // Offline or unsupported push runtime — never block sign-out / deletion.
  }
}

async function cleanupLocalSession() {
  await safeDeletePushToken();
  try {
    clearPracticeHintsCache();
  } catch {
    // ignore
  }
  try {
    sessionStorage.removeItem('vocapp.chunkReloadAt');
    localStorage.removeItem('vocapp.ui');
  } catch {
    // ignore
  }
  try {
    await signOut(auth);
  } catch {
    // Auth user may already be deleted server-side.
  }
  await clearLocalData();
  window.location.assign('/');
}

function App() {
  const [currentUser, setCurrentUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [redirectError, setRedirectError] = useState(null);
  const [pathname, setPathname] = useState(() => (
    typeof window !== 'undefined' ? normalizeAppPath(window.location.pathname) : '/'
  ));

  const navigate = useCallback((to, { replace = false } = {}) => {
    const safePath = normalizeAppPath(to);
    if (typeof window !== 'undefined' && window.location.pathname !== safePath) {
      if (replace) window.history.replaceState({}, '', safePath);
      else window.history.pushState({}, '', safePath);
    }
    setPathname(safePath);
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setPathname(normalizeAppPath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    getRedirectResult(auth).catch((err) => {
      if (err?.code !== 'auth/popup-closed-by-user') {
        setRedirectError(err);
      }
    });
  }, []);

  useEffect(() => {
    return onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
      setLoading(false);
    });
  }, []);

  const login = () => signInWithPopup(auth, provider);
  const loginWithRedirect = () => signInWithRedirect(auth, provider);
  const logout = () => cleanupLocalSession();
  const handleAccountDeleted = () => cleanupLocalSession();

  // Legal pages render immediately (logged-out or logged-in, even while auth loads).
  if (isLegalPath(pathname)) {
    return (
      <LegalPage
        kind={pathname === '/terms' ? 'terms' : 'privacy'}
        isSignedIn={Boolean(currentUser)}
        onBack={() => navigate('/')}
        onNavigate={navigate}
      />
    );
  }

  if (loading) return null;

  if (!currentUser) {
    return (
      <Login
        login={login}
        loginWithRedirect={loginWithRedirect}
        redirectError={redirectError}
        onOpenLegal={navigate}
      />
    );
  }

  return (
    <Suspense fallback={null}>
      <AppShell
        currentUser={currentUser}
        logout={logout}
        onOpenLegal={navigate}
        onAccountDeleted={handleAccountDeleted}
      />
    </Suspense>
  );
}

export default App;
