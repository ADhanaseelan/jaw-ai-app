import { render, Component } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { Session, Screen, Login, Dashboard, Alerts, Camera, Settings, Nav } from './screens';
import Reports from './Reports';
import AdminPortal from './AdminPortal';
import { API_URL, login, hasSession, clearSession, setExpiredHandler, useLiveData, refresh } from './api';
import { status } from './data';
import './style.css';
import './responsive.css';
import './color-theme.css';
import './admin.css';

// The standalone review APK does not authenticate against or contact live AWS.
const ADMIN_DEMO = import.meta.env.MODE === 'admin-demo';
// Development-only switch: set false to restore the demo login before backend work.
const ADMIN_DEMO_SKIP_LOGIN = ADMIN_DEMO && true;
const DEMO_USER = 'demo';
const DEMO_PASSWORD = 'demo123';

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
    console.error('Jaw AI page render error', error);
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
  const [user, setUser] = useState(() => ADMIN_DEMO_SKIP_LOGIN ? DEMO_USER : ADMIN_DEMO ? null : (!API_URL || hasSession() ? store.get('user') : null));
  const [hash, setHash] = useState(location.hash);
  const [role, setRole] = useState(null);

  useEffect(() => {
    const onHash = () => setHash(location.hash);
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);

  const logout = () => {
    if (ADMIN_DEMO_SKIP_LOGIN) { location.replace('#dashboard'); setUser(DEMO_USER); return; }
    clearSession(); store.set('user', null); status.role = null; setRole(null); location.replace('#'); setUser(null);
  };
  setExpiredHandler(logout);
  const dataVersion = useLiveData(Boolean(user));
  // Role comes from signed backend login / authenticated live payload, never username text.
  useEffect(() => { if (user && API_URL) refresh().then(() => setRole(status.role)).catch(() => {}); }, [user]);
  const serverRole = API_URL ? (status.role || role) : 'operator';

  const signIn = async (id, password, keep) => {
    if (ADMIN_DEMO) {
      // Explicit demo-only check; not a real authorization method.
      if (id.trim() !== DEMO_USER || password !== DEMO_PASSWORD) {
        throw new Error('Incorrect demo credentials. Use the demo account.');
      }
      setRole('admin');
      status.role = 'admin';
      setUser(DEMO_USER);
      location.replace('#dashboard');
      return;
    }
    // Without a server this is a DEMO sign-in: the password is not checked, stored or sent.
    const result = API_URL ? await login(id, password, keep) : { user: id, role: 'operator' };
    store.set('user', keep ? result.user : null);
    setRole(result.role);
    status.role = result.role;
    location.replace('#dashboard');
    setUser(result.user);
  };
  if (!user && !ADMIN_DEMO_SKIP_LOGIN) return <Login onLogin={signIn} />;

  if (ADMIN_DEMO || serverRole === 'admin') return <AdminPortal user={user} onLogout={logout} dataVersion={dataVersion} demo={ADMIN_DEMO} />;

  const key = hash.slice(1) in PAGES ? hash.slice(1) : 'dashboard';
  const Page = PAGES[key];
  return (
    <Session.Provider value={{ user, onLogout: logout }}>
      <div class="shell">
        <PageErrorBoundary key={key}>
          <Page store={store} />
        </PageErrorBoundary>
        <Nav active={key} />
      </div>
    </Session.Provider>
  );
}

render(<App />, document.getElementById('app'));
