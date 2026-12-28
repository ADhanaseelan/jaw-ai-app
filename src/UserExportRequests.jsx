import {useEffect,useState} from 'preact/hooks';
import {listMyExportRequests,rejectMyExportRequest,approveMyExportRequest} from './api.js';
import {approvedPdfBase64} from './exportRequestPdf.js';
import './export-requests.css';

// User App inbox: consent is required for every requested report.
export default function UserExportRequests(){
  const [items,setItems]=useState([]);
  const [selected,setSelected]=useState({});
  const [error,setError]=useState('');
  const [info,setInfo]=useState('');
  const [busy,setBusy]=useState(false);
  const refresh=async()=>setItems((await listMyExportRequests()).requests||[]);
  useEffect(()=>{
    let mounted=true;
    listMyExportRequests().then(data=>{if(mounted)setItems(data.requests||[]);})
      .catch(e=>{if(mounted)setError(e.message);});
    return()=>{mounted=false;};
  },[]);
  const perform=async fn=>{
    if(busy)return;
    setBusy(true);setError('');setInfo('');
    try{await fn();await refresh();}
    catch(e){setError(e.message||'Export request failed.');}
    finally{setBusy(false);}
  };
  return <section class="card export-request-panel" aria-label="Your data export requests">
    <div class="row"><h2>Data export requests</h2><button type="button" disabled={busy} onClick={()=>perform(refresh)}>Refresh</button></div>
    <p class="muted">An administrator may request a 30-day production report. Nothing is shared unless you select a local Jaw AI JSON export and approve.</p>
    {error&&<p class="bad" role="alert">{error}</p>}
    {info&&<p role="status">{info}</p>}
    <div class="export-request-list">
      {!items.length&&<p class="muted">No requests for your account.</p>}
      {items.map(r=><article class="export-request-card" key={r.id}>
        <div class="export-request-top"><strong>{r.requester}</strong><span class={'export-request-status status-'+r.status}>{r.status}</span></div>
        <small>{r.start_date} – {r.end_date} · PDF</small>
        {r.status==='pending'&&<div class="export-request-controls">
          <label>Choose a local Jaw AI JSON export
            <input type="file" accept=".json,application/json" disabled={busy}
              onChange={e=>setSelected(v=>({...v,[r.id]:e.currentTarget.files?.[0]||null}))}/>
          </label>
          {selected[r.id]&&<small>Selected file: {selected[r.id].name}</small>}
          <div class="export-request-actions">
            <button type="button" disabled={busy} onClick={()=>perform(async()=>{await rejectMyExportRequest(r.id);setInfo('Rejected. No data shared.');})}>Reject</button>
            <button type="button" disabled={busy||!selected[r.id]} onClick={()=>perform(async()=>{
              const {base64,count}=await approvedPdfBase64(selected[r.id],r);
              await approveMyExportRequest(r.id,base64);
              setSelected(v=>({...v,[r.id]:null}));
              setInfo('Approved and sent '+count+' local records.');
            })}>Approve & send PDF</button>
          </div>
        </div>}
      </article>)}
    </div>
  </section>;
}
