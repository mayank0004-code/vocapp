import React, { useEffect, useState, lazy, Suspense } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { auth, provider, clearLocalData } from './firebase';
import Login from './pages/Login';
// Only the interface in use is downloaded and parsed.
const Dashboard = lazy(() => import('./pages/Dashboard'));
const AppShell = lazy(() => import('./app/AppShell'));

function App() {
  const [currentUser, setCurrentUser] = useState(null);
  const [loading, setLoading] = useState(true);

  // Dual-mode UI switch: 'v2' (redesign) is default. Set localStorage['vocapp.ui'] = 'v1' or ?ui=v1 for classic UI fallback.
  const [uiVersion] = useState(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const queryUI = params.get('ui');
      if (queryUI === 'v2' || queryUI === 'v1') {
        localStorage.setItem('vocapp.ui', queryUI);
        return queryUI;
      }
      return localStorage.getItem('vocapp.ui') || 'v2';
    } catch {
      return 'v2';
    }
  });

  useEffect(() => {
    return onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
      setLoading(false);
    });
  }, []);

  const login = () => signInWithPopup(auth, provider);
  const logout = async () => {
    await signOut(auth);
    await clearLocalData();
    window.location.reload();
  };

  if (loading) return null;

  if (!currentUser) {
    return <Login login={login} />;
  }

  return (
    <Suspense fallback={null}>
      {uiVersion === 'v2' ? (
        <AppShell currentUser={currentUser} logout={logout} />
      ) : (
        <Dashboard currentUser={currentUser} logout={logout} />
      )}
    </Suspense>
  );
}

export default App;
