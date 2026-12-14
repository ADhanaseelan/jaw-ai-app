import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { Session, Login, Dashboard, Alerts, Camera, Settings, Nav } from './screens';
import Reports from './Reports';
import './style.css';

const PAGES = { dashboard: Dashboard, alerts: Alerts, camera: Camera, reports: Reports, settings: Settings };

// The browser and Android storage can fail; the app must still open.
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* ignore */ } },
};

document.documentElement.dataset.theme = store.get('theme') || 'light';

function App() {
  const [user, setUser] = useState(() => store.get('user'));
  const [hash, setHash] = useState(location.hash);

  useEffect(() => {
    const onHash = () => setHash(location.hash);
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);

  if (!user) {
    // DEMO sign-in: the password is never stored or sent. Replace with your server's login.
    return <Login onLogin={(id, keep) => { if (keep) store.set('user', id); location.replace('#dashboard'); setUser(id); }} />;
  }

  const key = hash.slice(1) in PAGES ? hash.slice(1) : 'dashboard';
  const Page = PAGES[key];
  const logout = () => { store.set('user', null); location.replace('#'); setUser(null); };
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
