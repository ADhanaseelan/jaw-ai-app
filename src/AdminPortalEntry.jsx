// Archived standalone admin entry; intentionally not imported by the User App.
import { render } from 'preact';
import { useState } from 'preact/hooks';
import { User, Lock, Eye, EyeOff } from 'lucide-preact';
import AdminPortal from './AdminPortal.jsx';
import { API_URL,signIn,signOut,clearSession,setExpiredHandler } from './liveApi.js';
import './style.css';
import './responsive.css';
import './color-theme.css';
import './admin.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/space-grotesk/600.css';
import '@fontsource/space-grotesk/700.css';
import './admin-nithil.css';

try{document.documentElement.dataset.theme=localStorage.getItem('theme')||'light';}catch{}
document.documentElement.classList.add('nta');

function Login({onLogin}){
  const [username,setUsername]=useState('');
  const [password,setPassword]=useState('');
  const [show,setShow]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const submit=async e=>{
    e.preventDefault();setBusy(true);setError('');
    try{const account=await signIn(username.trim(),password);setPassword('');onLogin(account);}
    catch(e){setError(e.message);}finally{setBusy(false);}
  };
  return <div class="shell login nta-login">
    <div class="login-photo" aria-hidden="true"><img src="./login-plant.jpg" alt=""/><span class="hazard"/></div>
    <div class="login-brand"><img src="./nithil-logo.png" alt="Nithil Innovations"/></div>
    <div class="login-welcome"><h2>Welcome back</h2><p>Sign in to your plant workspace.</p></div>
    <form onSubmit={submit}>
    <label class="field-label" for="admin-uid">Username</label>
    <div class="field"><User size={18}/><input id="admin-uid" autoComplete="username" autoCapitalize="none" placeholder="Enter your username" required value={username} onInput={e=>setUsername(e.currentTarget.value)}/></div>
    <label class="field-label" for="admin-pwd">Password</label>
    <div class="field"><Lock size={18}/><input id="admin-pwd" type={show?'text':'password'} autoComplete="current-password" required placeholder="Enter your password" value={password} onInput={e=>setPassword(e.currentTarget.value)}/><button type="button" class="eye" aria-label={show?'Hide password':'Show password'} onClick={()=>setShow(v=>!v)}>{show?<Eye size={18}/>:<EyeOff size={18}/>}</button></div>
    {!API_URL&&<p class="bad" role="alert">API server not configured. Set VITE_API_URL and rebuild.</p>}
    {error&&<p class="bad" role="alert">{error}</p>}
    <button class="signin" disabled={busy||!API_URL}>{busy?'Signing in…':'Log in'}</button>
  </form></div>;
}
function App(){
  const [account,setAccount]=useState(null);
  setExpiredHandler(()=>{clearSession();setAccount(null);});
  const logout=()=>{const pending=signOut();setAccount(null);pending.catch(()=>{});};
  return account?<AdminPortal key={account.username} account={account} onLogout={logout}/>:<Login onLogin={setAccount}/>;
}
render(<App/>,document.getElementById('app'));
