import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { Session, Login, Dashboard, Alerts, Camera, Settings, Nav } from './screens';
import Reports from './Reports';
import { API_URL, login, hasSession, clearSession, setExpiredHandler, useLiveData } from './api';
import './style.css';
import './responsive.css';
import './color-theme.css';

const PAGES = { dashboard: Dashboard, alerts: Alerts, camera: Camera, reports: Reports, settings: Settings };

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
  useLiveData(Boolean(user));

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
        <Page key={key} store={store} />
        <Nav active={key} />
      </div>
    </Session.Provider>
  );
}

render(<App />, document.getElementById('app'));
