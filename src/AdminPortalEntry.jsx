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

try{document.documentElement.dataset.theme=localStorage.getItem('theme')||'light';}catch{}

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
  return <div class="shell login"><form onSubmit={submit}>
    <img class="login-logo on-light" src="./logo.png" alt="Nithil Innovations"/>
    <img class="login-logo on-dark" src="./logo-light.png" alt="Nithil Innovations"/>
    <h1>Login</h1><p class="lead">Sign in to your plant workspace.</p>
    <div class="field"><User size={18}/><input aria-label="Username" autoComplete="username" autoCapitalize="none" placeholder="Username" required value={username} onInput={e=>setUsername(e.currentTarget.value)}/></div>
    <div class="field"><Lock size={18}/><input aria-label="Password" type={show?'text':'password'} autoComplete="current-password" required placeholder="Password" value={password} onInput={e=>setPassword(e.currentTarget.value)}/><button type="button" class="eye" aria-label={show?'Hide password':'Show password'} onClick={()=>setShow(v=>!v)}>{show?<Eye size={18}/>:<EyeOff size={18}/>}</button></div>
    {!API_URL&&<p class="bad" role="alert">API server not configured. Set VITE_API_URL and rebuild.</p>}
    {error&&<p class="bad" role="alert">{error}</p>}
    <button class="signin" disabled={busy||!API_URL}>{busy?'Signing in…':'Sign In'}</button>
  </form></div>;
}
function App(){
  const [account,setAccount]=useState(null);
  setExpiredHandler(()=>{clearSession();setAccount(null);});
  const logout=()=>{const pending=signOut();setAccount(null);pending.catch(()=>{});};
  return account?<AdminPortal key={account.username} account={account} onLogout={logout}/>:<Login onLogin={setAccount}/>;
}
render(<App/>,document.getElementById('app'));
