// Archived standalone admin entry; intentionally not imported by the User App.
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { User, Lock, Eye, EyeOff } from 'lucide-preact';
import AdminPortal from './AdminPortal.jsx';
import { API_URL,signIn,signOut,clearSession,setExpiredHandler,restoreAdminSession,checkAdminSession } from './liveApi.js';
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
  const [restoring,setRestoring]=useState(Boolean(API_URL));
  const [restoreError,setRestoreError]=useState('');
  setExpiredHandler(()=>{clearSession();setAccount(null);setRestoreError('Your 10-hour Admin session ended. Sign in again.');});
  useEffect(()=>{
    let mounted=true;
    if(!API_URL)return undefined;
    restoreAdminSession().then(saved=>{if(mounted)setAccount(saved);})
      .catch(e=>{if(mounted)setRestoreError(e.message);})
      .finally(()=>{if(mounted)setRestoring(false);});
    return()=>{mounted=false;};
  },[]);
  useEffect(()=>{
    if(!account)return undefined;
    const check=()=>{checkAdminSession();};
    window.addEventListener('focus',check);
    document.addEventListener('visibilitychange',check);
    let cancelled=false,listener=null;
    import('@capacitor/app').then(({App})=>App.addListener('appStateChange',({isActive})=>{
      if(isActive)check();
    })).then(result=>{if(cancelled)result.remove();else listener=result;}).catch(()=>{});
    return()=>{cancelled=true;listener?.remove();window.removeEventListener('focus',check);
      document.removeEventListener('visibilitychange',check);};
  },[account]);
  const logout=()=>{const pending=signOut();setAccount(null);pending.catch(()=>{});};
  if(restoring)return <div class="shell login" role="status"><p>Validating Admin session…</p></div>;
  return account?<AdminPortal key={account.username} account={account} onLogout={logout}/>:<>
    {restoreError&&<div class="shell login"><p class="bad" role="alert">{restoreError}</p></div>}
    <Login onLogin={value=>{setRestoreError('');setAccount(value);}}/>
  </>;
}
render(<App/>,document.getElementById('app'));
