import {useEffect, useRef, useState} from 'preact/hooks';
import {Capacitor} from '@capacitor/core';
import {App as NativeApp} from '@capacitor/app';
import {ArrowLeft, CheckCircle2, Factory, UsersRound} from 'lucide-preact';

const emptyUser = plants => ({username:'',password:'',role:'operator',plant_id:plants[0]?.id || ''});
const emptyPlant = () => ({name:'',client:'',district:'',location:''});

export default function AdminCreation({kind,plants,onCreate,onBack,onView}) {
  const isPlant=kind==='plant';
  const [fields,setFields]=useState(()=>isPlant?emptyPlant():emptyUser(plants));
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [saved,setSaved]=useState('');
  const set=(name,value)=>{setFields(old=>({...old,[name]:value}));setError('');};
  const nativeBack=useRef(null);
  nativeBack.current=()=>{if(!busy)onBack();};
  useEffect(()=>{
    if(!Capacitor.isNativePlatform())return;
    let disposed=false,listener;
    NativeApp.addListener('backButton',()=>nativeBack.current?.()).then(handle=>{
      if(disposed)handle.remove();else listener=handle;
    }).catch(err=>console.warn('Create page Back unavailable',err));
    return ()=>{disposed=true;listener?.remove();};
  },[]);
  const submit=async event=>{
    event.preventDefault();
    if(busy)return;
    setBusy(true);setError('');
    try{
      await onCreate(fields);
      setSaved((isPlant?fields.name:fields.username).trim());
      setFields(isPlant?emptyPlant():emptyUser(plants));
    }catch(e){setError(e?.message || 'Unable to save this record.');}
    finally{setBusy(false);}
  };
  const Icon=isPlant?Factory:UsersRound;
  const title=isPlant?'Create plant':'Create user';
  return <div class="admin-create-page">
    <button class="admin-create-back" type="button" disabled={busy} onClick={onBack}><ArrowLeft size={18}/> Back</button>
    <div class="admin-create-heading"><h2>{title}</h2><Icon size={24}/></div>
    {saved?<section class="admin-panel admin-create-result" role="status">
      <CheckCircle2 size={34}/><h3>{isPlant?'Plant':'User'} created</h3>
      <p><strong>{saved}</strong> was saved to this device.</p>
      <div class="admin-create-buttons">
        <button type="button" class="admin-outline" onClick={()=>setSaved('')}>Create another</button>
        <button type="button" class="admin-action" onClick={onView}>{isPlant?'View plants':'View users'}</button>
      </div>
    </section>:<section class="admin-panel">
      <form class="admin-create-form" onSubmit={submit}>
        {isPlant?<>
          <label>Plant name<input required maxLength={64} value={fields.name} onInput={e=>set('name',e.currentTarget.value)} placeholder="e.g. Plant 5"/></label>
          <label>Company name<input required maxLength={80} value={fields.client} onInput={e=>set('client',e.currentTarget.value)} placeholder="Company / client"/></label>
          <label>District<input required maxLength={64} value={fields.district} onInput={e=>set('district',e.currentTarget.value)} placeholder="e.g. Salem"/></label>
          <label>Location (optional)<input maxLength={120} value={fields.location} onInput={e=>set('location',e.currentTarget.value)} placeholder="Site address or division"/></label>
        </>:<>
          <label>Username<input required minLength={3} maxLength={40} autoComplete="off" value={fields.username} onInput={e=>set('username',e.currentTarget.value)} placeholder="employee_name"/></label>
          <label>Temporary password<input type="password" required minLength={12} maxLength={128} autoComplete="new-password" value={fields.password} onInput={e=>set('password',e.currentTarget.value)} placeholder="Minimum 12 characters"/></label>
          <label>Access role<select value={fields.role} onChange={e=>set('role',e.currentTarget.value)}><option value="operator">Employee / User</option><option value="admin">Administrator</option></select></label>
          <label>Assigned plant<select required value={fields.plant_id} onChange={e=>set('plant_id',e.currentTarget.value)}>{plants.map(p=><option key={p.id} value={p.id}>{p.name} · {p.client}</option>)}</select></label>
        </>}
        <p class="admin-muted">{isPlant?'Saved locally. Machine and gateway setup are not connected yet.':'Local demo record only. Password is not saved or used for sign-in.'}</p>
        {error&&<p class="admin-error" role="alert">{error}</p>}
        <div class="admin-create-buttons">
          <button type="button" disabled={busy} class="admin-outline" onClick={onBack}>Cancel</button>
          <button type="submit" disabled={busy} class="admin-action">{busy?'Saving…':title}</button>
        </div>
      </form>
    </section>}
  </div>;
}
