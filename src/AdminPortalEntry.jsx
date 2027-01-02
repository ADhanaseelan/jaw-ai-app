// Archived standalone admin entry; intentionally not imported by the User App.
import { render } from 'preact';
import { useState } from 'preact/hooks';
import { User, Lock, Eye, EyeOff } from 'lucide-preact';
import NithilApp from './NithilApp.jsx';
import { API_URL,signIn,signOut,clearSession,setExpiredHandler } from './liveApi.js';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/space-grotesk/600.css';
import '@fontsource/space-grotesk/700.css';
import './nithil-app.css';

try{const t=localStorage.getItem('theme')||'light';document.documentElement.dataset.theme=t==='system'?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):t;}catch{}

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
  return <div class="nt-login">
    <div class="nt-login-photo" aria-hidden="true"><img src="./login-plant.jpg" alt=""/><span class="nt-hazard"/></div>
    <div class="nt-login-brand"><img src="./nithil-logo.png" alt="Nithil Innovations"/></div>
    <div class="nt-login-welcome"><h2>Welcome back</h2><p>Sign in to your plant workspace.</p></div>
    <form onSubmit={submit}>
      <label for="admin-uid">Username</label>
      <div class="nt-field-box"><User size={18}/><input id="admin-uid" autoComplete="username" autoCapitalize="none" placeholder="Enter your username" required value={username} onInput={e=>setUsername(e.currentTarget.value)}/></div>
      <label for="admin-pwd">Password</label>
      <div class="nt-field-box"><Lock size={18}/><input id="admin-pwd" type={show?'text':'password'} autoComplete="current-password" required placeholder="Enter your password" value={password} onInput={e=>setPassword(e.currentTarget.value)}/><button type="button" aria-label={show?'Hide password':'Show password'} onClick={()=>setShow(v=>!v)}>{show?<Eye size={18}/>:<EyeOff size={18}/>}</button></div>
      {!API_URL&&<p class="nt-err" role="alert">API server not configured. Set VITE_API_URL and rebuild.</p>}
      {error&&<p class="nt-err" role="alert">{error}</p>}
      <button class="nt-btn" disabled={busy||!API_URL}>{busy?'Signing in…':'Log in'}</button>
    </form></div>;
}
function App(){
  const [account,setAccount]=useState(null);
  setExpiredHandler(()=>{clearSession();setAccount(null);});
  const logout=()=>{const pending=signOut();setAccount(null);pending.catch(()=>{});};
  return account?<NithilApp key={account.username} account={account} onLogout={logout}/>:<Login onLogin={setAccount}/>;
}
render(<App/>,document.getElementById('app'));
