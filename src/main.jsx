import { render, Component } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { Session, Screen, Login, Dashboard, Alerts, Camera, Settings, Nav } from './screens';
import Reports from './Reports';
import { useDeviceAlerts } from './deviceAlerts.js';
import { API_URL, login, hasSession, clearSession, setExpiredHandler, useLiveData } from './api';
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
  const [user, setUser] = useState(() => (!API_URL || hasSession() ? store.get('user') : null));
  const [hash, setHash] = useState(location.hash);

  useEffect(() => {
    const onHash = () => setHash(location.hash);
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);

  const logout = () => { clearSession(); store.set('user', null); location.replace('#'); setUser(null); };
  setExpiredHandler(logout);
  const telemetryVersion = useLiveData(Boolean(user));
  useDeviceAlerts(user, telemetryVersion, API_URL);

  const signIn = async (id, password, keep) => {
    // Without a server this is a DEMO sign-in: the password is not checked, stored or sent.
    const name = API_URL ? await login(id, password, keep) : id;
    store.set('user', keep ? name : null);
    location.replace('#dashboard');
    setUser(name);
  };
  if (!user) return <Login onLogin={signIn} />;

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
