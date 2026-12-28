import {useEffect,useState} from 'preact/hooks';
import {FileText,Send,RefreshCw,Download,CheckCircle2,XCircle} from 'lucide-preact';
import {adminListUsers} from './liveApi.js';
import {createExportRequest,listExportRequests,rejectExportRequest,approveExportRequest,downloadApprovedReport} from './exportRequestApi.js';
import {approvedPdfBase64} from './exportRequestPdf.js';
import './export-requests.css';

// Operator approval is an intentional second action, never a background upload.
export default function ExportRequests({account}) {
  const admin=account.role==='admin';
  const [users,setUsers]=useState([]);
  const [selected,setSelected]=useState('');
  const [requests,setRequests]=useState([]);
  const [files,setFiles]=useState({});
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [error,setError]=useState('');
  const refresh=async()=>{
    const results=await listExportRequests();
    setRequests(results.requests||[]);
    if(admin){
      const result=await adminListUsers();
      setUsers((result.users||[]).filter(u=>u.role==='operator'&&u.active));
    }
  };
  useEffect(()=>{
    let active=true;
    const load=async()=>{
      try {
        const results=await listExportRequests();
        if(active)setRequests(results.requests||[]);
        if(admin) {
          const result=await adminListUsers();
          if(active)setUsers((result.users||[]).filter(u=>u.role==='operator'&&u.active));
        }
      }catch(e){if(active)setError(e.message);}
    };
    load();
    return()=>{active=false;};
  },[account.username,account.role]);
  const act=async(task)=>{
    if(busy)return;
    setBusy(true);setError('');setMessage('');
    try{await task();await refresh();}
    catch(e){setError(e?.message||'Unable to process request.');}
    finally{setBusy(false);}
  };
  const send=()=>act(async()=>{
    if(!selected)throw Error('Choose an active registered operator.');
    await createExportRequest(selected);
    setMessage('30-day report request sent. Operator approval is required.');
  });
  const reject=id=>act(async()=>{
    await rejectExportRequest(id);
    setMessage('Request rejected. No file was shared.');
  });
  const approve=r=>act(async()=>{
    const file=files[r.id];
    if(!file)throw Error('Choose a local Jaw AI JSON report before approving.');
    const {base64,count}=await approvedPdfBase64(file,r);
    await approveExportRequest(r.id,base64);
    setFiles(old=>({...old,[r.id]:null}));
    setMessage('Approved and sent '+count+' selected local records as PDF.');
  });
  const download=id=>act(async()=>{
    await downloadApprovedReport(id);
    setMessage('Approved PDF downloaded.');
  });
  return <section class="admin-panel export-request-panel">
    <div class="admin-panel-heading"><h3><FileText size={18}/> Data export requests</h3>
      <button type="button" class="admin-outline" disabled={busy} onClick={()=>act(refresh)}><RefreshCw size={15}/> Refresh</button>
    </div>
    <p class="admin-muted">30-day production, runtime and downtime report. A registered operator must select a local Jaw AI JSON file and explicitly approve before sharing its PDF. No automatic phone access.</p>
    {admin&&<div class="export-request-create">
      <label>Registered operator
        <select aria-label="Choose operator for export request" value={selected} onChange={e=>setSelected(e.currentTarget.value)}>
          <option value="">Choose operator</option>
          {users.map(u=><option key={u.username} value={u.username}>{u.name||u.username} ({u.username})</option>)}
        </select>
      </label>
      <button type="button" class="admin-action" disabled={busy||!selected} onClick={send}><Send size={16}/> Request 30-day PDF</button>
    </div>}
    {error&&<p role="alert" class="admin-error">{error}</p>}
    {message&&<p role="status" class="admin-success">{message}</p>}
    <div class="export-request-list">
      {!requests.length&&<p class="admin-muted">No data export requests yet.</p>}
      {requests.map(r=><article class="export-request-card" key={r.id}>
        <div class="export-request-top"><strong>{admin?'To: '+r.recipient:'From: '+r.requester}</strong><span class={'export-request-status status-'+r.status}>{r.status}</span></div>
        <small>{r.start_date} to {r.end_date} · PDF · Local Jaw AI data</small>
        {!admin&&r.status==='pending'&&<div class="export-request-controls">
          <p>Review this request before sharing. Only records dated within this period will be included.</p>
          <label>Choose your local Jaw AI report (.json)
            <input type="file" accept=".json,application/json" disabled={busy}
              onChange={e=>setFiles(old=>({...old,[r.id]:e.currentTarget.files?.[0]||null}))}/>
          </label>
          {files[r.id]&&<small>Selected: {files[r.id].name}. Nothing is sent until you approve.</small>}
          <div class="export-request-actions">
            <button type="button" class="admin-outline" disabled={busy} onClick={()=>reject(r.id)}><XCircle size={16}/> Reject</button>
            <button type="button" class="admin-action" disabled={busy||!files[r.id]} onClick={()=>approve(r)}><CheckCircle2 size={16}/> Approve & send PDF</button>
          </div>
        </div>}
        {admin&&r.status==='fulfilled'&&<button type="button" class="admin-outline" disabled={busy} onClick={()=>download(r.id)}><Download size={16}/> Download approved PDF</button>}
      </article>)}
    </div>
  </section>;
}
