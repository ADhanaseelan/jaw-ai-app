import { render, Component } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { Session, Screen, Login, Dashboard, Alerts, Camera, Settings, Nav } from './screens';
import Reports from './Reports';
import UserExportRequests from './UserExportRequests.jsx';
import { useDeviceAlerts } from './deviceAlerts.js';
import { API_URL, login, restoreSession, clearSession, logoutSession, getSessionExpiry, checkSessionExpiry, setExpiredHandler, useLiveData } from './api';
import './style.css';
import './responsive.css';
import './color-theme.css';

const PAGES = { dashboard: Dashboard, alerts: Alerts, camera: Camera, reports: Reports, settings: Settings };

class PageErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error) {
    console.error('FactoryLive page render error', error);
  }
  render({ children }, { error }) {
    if (!error) return children;
    return <Screen title="Page unavailable" sub="This screen could not load">
      <div class="card page-recovery" role="alert">
        <h2>Unable to show this page</h2>
        <p class="muted">The page encountered a display error. Other screens remain available.</p>
        <button type="button" class="tab" onClick={() => {
          this.setState({ error: null });
          location.hash = '#dashboard';
        }}>Return to Dashboard</button>
      </div>
    </Screen>;
  }
}

// The browser and Android storage can fail; the app must still open.
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* ignore */ } },
};

document.documentElement.dataset.theme = store.get('theme') || 'light';

function App() {
  const [user, setUser] = useState(() => API_URL ? null : store.get('user'));
  const [restoring, setRestoring] = useState(Boolean(API_URL));
  const [sessionError, setSessionError] = useState('');
  useEffect(() => {
    if (!API_URL) return undefined;
    let mounted = true;
    restoreSession().then(name => {
      if (mounted) setUser(name);
    }).catch(() => {
      if (mounted) setSessionError('Saved sign-in could not be verified. Check the network and reopen the app, or sign in again.');
    }).finally(() => { if (mounted) setRestoring(false); });
    return () => { mounted = false; };
  }, []);
  const [hash, setHash] = useState(location.hash);

  useEffect(() => {
    const onHash = () => setHash(location.hash);
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);

  const logout = async (expired = false) => {
    setRestoring(true);
    setUser(null);
    store.set('user', null);
    location.replace('#');
    setSessionError(expired ? 'Session ended. Please sign in again.' : '');
    try {
      if (expired) await clearSession();
      else if (!await logoutSession()) setSessionError('Signed out on this device. Server revocation could not be confirmed; the session expires within 20 days.');
    } catch { setSessionError('Saved sign-in could not be cleared. Clear app storage before sharing this device.'); }
    finally { setRestoring(false); }
  };
  setExpiredHandler(() => { void logout(true); });
  useEffect(() => {
    if (!API_URL || !user) return undefined;
    const resume = () => { checkSessionExpiry(); };
    window.addEventListener('focus', resume);
    document.addEventListener('visibilitychange', resume);
    let cancelled = false, handle;
    // Android can suspend browser timers; check again on native resume.
    import('@capacitor/app').then(({App}) => App.addListener('appStateChange', ({isActive}) => {
      if (isActive) resume();
    })).then(listener => { if (cancelled) listener.remove(); else handle = listener; }).catch(() => {});
    return () => { cancelled = true; handle?.remove(); window.removeEventListener('focus',resume); document.removeEventListener('visibilitychange',resume); };
  }, [user]);
  const telemetryVersion = useLiveData(Boolean(user));
  useDeviceAlerts(user, telemetryVersion, API_URL);

  const signIn = async (id, password, keep) => {
    // Without a server this is a DEMO sign-in: the password is not checked, stored or sent.
    const name = API_URL ? await login(id, password, keep) : id;
    if (!API_URL) store.set('user', keep ? name : null);
    setSessionError('');
    location.replace('#dashboard');
    setUser(name);
  };
  if (restoring) return <div class="shell login session-loading" role="status"><img src="./factorylive-logo.webp" alt="FactoryLive" /><p>Opening FactoryLive…</p></div>;
  if (!user) return <Login onLogin={signIn} initialError={sessionError} />;

  const key = hash.slice(1) in PAGES ? hash.slice(1) : 'dashboard';
  const Page = PAGES[key];
  return (
    <Session.Provider value={{ user, onLogout: () => logout(false), expiresAt: getSessionExpiry() }}>
      <div class="shell">
        <PageErrorBoundary key={key}>
          <Page store={store} />
          {key==='settings' && API_URL && <UserExportRequests />}
        </PageErrorBoundary>
        <Nav active={key} />
      </div>
    </Session.Provider>
  );
}

render(<App />, document.getElementById('app'));

