import {useEffect,useRef,useState} from 'preact/hooks';
import {Capacitor} from '@capacitor/core';
import {App as NativeApp} from '@capacitor/app';
import {ArrowLeft,CheckCircle2,Factory,UsersRound,HardDrive,ImagePlus} from 'lucide-preact';

const labels={plant:'Plant',machine:'Machine',user:'User'};
const initial=(kind,plants,record)=>kind==='user'?{username:'',password:'',role:'operator',plant_id:plants[0]?.id||'',name:'',email:'',phone:''}:kind==='plant'?{name:'',client:'',district:'',location:'',image:'',...record}: {name:'',type:'',plantId:plants[0]?.id||'',...record};
const input=(label,key,opts={})=>({label,key,...opts});
const plantFields=[
  ['Plant identification',[input('Plant name','name',{required:true,maxLength:64}),input('Company name','client',{required:true,maxLength:80}),input('Plant code','code',{maxLength:40}),input('Production capacity (t/h)','capacity',{type:'number',min:0,step:'any'})]],
  ['Site address',[input('Division / location','location',{maxLength:120}),input('Full address','address',{maxLength:240,wide:true}),input('District','district',{required:true,maxLength:64}),input('State','state',{maxLength:64}),input('Postal code','postalCode',{maxLength:12}),input('Latitude','latitude',{type:'number',step:'any',min:-90,max:90}),input('Longitude','longitude',{type:'number',step:'any',min:-180,max:180})]],
  ['Site contact',[input('Contact person','contact',{maxLength:80}),input('Phone','phone',{type:'tel',maxLength:25}),input('Email','email',{type:'email',maxLength:100})]]
];
const machineFields=[
  ['Machine identification',[input('Machine name','name',{required:true,maxLength:64}),input('Machine type','type',{required:true,maxLength:64}),input('Machine code','code',{maxLength:40}),input('Manufacturer','manufacturer',{maxLength:80}),input('Model','model',{maxLength:60}),input('Serial number','serial',{maxLength:80})]],
  ['Specifications',[input('Rated capacity (t/h)','capacity',{type:'number',min:0,step:'any'}),input('Motor rating (kW)','ratedKw',{type:'number',min:0,step:'any'}),input('Camera ID (optional)','cameraId',{maxLength:80}),input('Notes','notes',{maxLength:240,wide:true})]]
];
const userFields=[input('Full name','name',{maxLength:80}),input('Username','username',{required:true,minLength:3,maxLength:40,autoComplete:'off'}),input('Temporary password','password',{type:'password',required:true,minLength:12,maxLength:128,autoComplete:'new-password'}),input('Email','email',{type:'email',maxLength:100}),input('Phone','phone',{type:'tel',maxLength:25})];
async function resizeLogo(file){
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>10*1024*1024)throw Error('Choose a JPG, PNG or WebP image under 10 MB.');
  const url=URL.createObjectURL(file);
  try{
    const img=new Image();img.src=url;await img.decode();
    if(!img.naturalWidth||!img.naturalHeight)throw Error('Invalid logo.');
    const scale=Math.min(1,512/Math.max(img.naturalWidth,img.naturalHeight));
    const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
    const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
    let image=canvas.toDataURL('image/jpeg',.8);if(image.length>210000)image=canvas.toDataURL('image/jpeg',.5);
    if(image.length>210000)throw Error('Logo is too large. Choose a simpler image.');return image;
  }finally{URL.revokeObjectURL(url);}
}
export function RecordForm({kind,plants,record,onSubmit,onCancel,submitLabel}){
  const [fields,setFields]=useState(()=>initial(kind,plants,record));
  const [busy,setBusy]=useState(false),[imageBusy,setImageBusy]=useState(false),[error,setError]=useState('');
  const set=(name,value)=>{setFields(old=>({...old,[name]:value}));setError('');};
  const field=({label,key,wide,...opts})=><label key={key} class={wide?'wide':''}>{label}<input value={fields[key]??''} onInput={e=>set(key,e.currentTarget.value)} {...opts}/></label>;
  const plantSelect=key=><label class="wide">Assigned plant<select required disabled={kind==='machine'&&!!record} value={fields[key]} onChange={e=>set(key,e.currentTarget.value)}><option value="" disabled>Choose plant</option>{plants.map(p=><option key={p.id} value={p.id}>{p.name} · {p.client}</option>)}</select></label>;
  const submit=async e=>{e.preventDefault();if(busy||imageBusy)return;setBusy(true);setError('');try{await onSubmit(fields);setFields(initial(kind,plants,record));}catch(err){setError(err?.message||'Unable to save record.');}finally{setBusy(false);}};
  return <form class="admin-create-form" onSubmit={submit}>
    {kind==='plant'&&<div class="admin-logo-upload wide">
      {fields.image?<img src={fields.image} alt="Company logo preview"/>:<ImagePlus size={31}/>}
      <div><strong>Company logo</strong><small>JPG, PNG or WebP · optional placeholder if omitted</small><input type="file" accept="image/jpeg,image/png,image/webp" aria-label="Company logo" disabled={imageBusy||busy} onChange={async e=>{const file=e.currentTarget.files?.[0];if(!file)return;setImageBusy(true);setError('');try{set('image',await resizeLogo(file));}catch(err){setError(err.message||'Unable to read logo.');}finally{setImageBusy(false);}}}/>{fields.image&&<button type="button" class="admin-link" onClick={()=>set('image','')}>Remove logo</button>}</div>
    </div>}
    {kind==='machine'&&plantSelect('plantId')}
    {kind==='user'?<>{userFields.map(field)}<label>Access role<select value={fields.role} onChange={e=>set('role',e.currentTarget.value)}><option value="operator">Employee / User</option><option value="admin">Administrator</option></select></label>{plantSelect('plant_id')}<p class="admin-muted wide">Demo account only. Password is discarded and cannot be used for login.</p></>: (kind==='plant'?plantFields:machineFields).map(([title,items])=><><h3 class="admin-form-section wide" key={title}>{title}</h3>{items.map(field)}</>)}
    {error&&<p class="admin-error wide" role="alert">{error}</p>}
    <div class="admin-create-buttons wide"><button type="button" class="admin-outline" disabled={busy||imageBusy} onClick={onCancel}>Cancel</button><button type="submit" class="admin-action" disabled={busy||imageBusy}>{imageBusy?'Preparing logo…':busy?'Saving…':submitLabel}</button></div>
  </form>;
}
export default function AdminCreation({kind,plants,onCreate,onBack,onView,onApprovals,modalOpen}){
  const [saved,setSaved]=useState(false),[formKey,setFormKey]=useState(0);
  const nativeBack=useRef(null);nativeBack.current=()=>{if(!modalOpen)onBack();};
  useEffect(()=>{if(!Capacitor.isNativePlatform())return;let disposed=false,handle;NativeApp.addListener('backButton',()=>nativeBack.current?.()).then(h=>disposed?h.remove():handle=h).catch(()=>{});return()=>{disposed=true;handle?.remove();};},[]);
  const pending=kind!=='machine',Icon=kind==='plant'?Factory:kind==='machine'?HardDrive:UsersRound;
  return <div class="admin-create-page"><button class="admin-create-back" type="button" onClick={onBack}><ArrowLeft size={18}/> Back</button>
    <div class="admin-create-heading"><h2>Create {kind}</h2><Icon size={24}/></div>
    {saved?<section class="admin-panel admin-create-result" role="status"><CheckCircle2 size={34}/><h3>{pending?'Submitted for approval':labels[kind]+' created'}</h3><p>{pending?'An admin must approve this request before it appears in the directory.':'Machine saved locally. No live telemetry is connected.'}</p><div class="admin-create-buttons"><button type="button" class="admin-outline" onClick={()=>{setSaved(false);setFormKey(k=>k+1);}}>Create another</button><button type="button" class="admin-action" onClick={pending?onApprovals:onView}>{pending?'Open approvals':'View plants'}</button></div></section>:<section class="admin-panel"><RecordForm key={formKey} kind={kind} plants={plants} submitLabel={pending?'Submit for approval':'Create machine'} onSubmit={async values=>{await onCreate(values);setSaved(true);}} onCancel={onBack}/></section>}
  </div>;
}
