import {useEffect,useState} from 'preact/hooks';
import {FileText,RefreshCw,CheckCircle2,XCircle} from 'lucide-preact';
import {listOperatorExportRequests,rejectOperatorExportRequest,approveOperatorExportRequest} from './api.js';
import {generateApprovedPdf} from './operatorExportData.js';
import './operator-export.css';

export default function OperatorExportRequests(){
  const [requests,setRequests]=useState([]);
  const [selectedFiles,setSelectedFiles]=useState({});
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [success,setSuccess]=useState('');
  const refresh=async()=>{
    const data=await listOperatorExportRequests();
    setRequests(data.requests||[]);
  };
  useEffect(()=>{
    let mounted=true;
    let running=false;
    const load=async()=>{
      if(running)return;
      running=true;
      try{
        const data=await listOperatorExportRequests();
        if(mounted){setRequests(data.requests||[]);setError('');}
      }catch(e){if(mounted)setError(e?.message||'Could not load export requests.');}
      finally{running=false;}
    };
    load();
    // Poll only while this Settings screen is mounted and visible.
    const timer=setInterval(()=>{if(document.visibilityState==='visible')load();},60000);
    return()=>{mounted=false;clearInterval(timer);};
  },[]);
  const action=async work=>{
    if(busy)return;
    setBusy(true);setError('');setSuccess('');
    try{await work();await refresh();}
    catch(e){setError(e?.message||'Could not complete request.');}
    finally{setBusy(false);}
  };
  const reject=id=>action(async()=>{
    await rejectOperatorExportRequest(id);
    setSuccess('Rejected. No local data was uploaded.');
  });
  const approve=req=>action(async()=>{
    const chosen=selectedFiles[req.id];
    if(!chosen)throw Error('Choose the local Jaw AI report file first.');
    const {pdf_base64,recordCount}=await generateApprovedPdf(chosen,req);
    // Explicit user click is the only path to upload the PDF.
    await approveOperatorExportRequest(req.id,pdf_base64);
    setSelectedFiles(s=>({...s,[req.id]:null}));
    setSuccess('Approved and shared '+recordCount+' selected local readings.');
  });
  return <section class="card operator-export" aria-label="Data export requests">
    <div class="operator-export-heading">
      <h2><FileText size={19}/> Data export requests</h2>
      <button type="button" disabled={busy} onClick={()=>action(refresh)}><RefreshCw size={16}/> Refresh</button>
    </div>
    <p class="muted">Admin can request a 30-day machine report. Choose an existing local Jaw AI JSON file and approve before any PDF is sent. You can reject without sharing.</p>
    {error&&<p role="alert" class="operator-export-error">{error}</p>}
    {success&&<p role="status" class="operator-export-success">{success}</p>}
    <div class="operator-export-list">
      {!requests.length&&<p class="muted">No export requests for this account.</p>}
      {requests.map(req=><article class="operator-export-item" key={req.id}>
        <div class="operator-export-top"><strong>Requested by {req.requester}</strong><span class={'operator-export-status is-'+req.status}>{req.status}</span></div>
        <small>{req.start_date} to {req.end_date} · PDF</small>
        {req.status==='pending'&&<div class="operator-export-fields">
          <label>Local Jaw AI JSON report
            <input type="file" accept=".json,application/json" disabled={busy}
              onChange={e=>setSelectedFiles(prev=>({...prev,[req.id]:e.currentTarget.files?.[0]||null}))}/>
          </label>
          {selectedFiles[req.id]&&<small>Selected: {selectedFiles[req.id].name}. Nothing is sent until approval.</small>}
          <div class="operator-export-buttons">
            <button type="button" disabled={busy} onClick={()=>reject(req.id)}><XCircle size={16}/> Reject</button>
            <button type="button" disabled={busy||!selectedFiles[req.id]} onClick={()=>approve(req)}><CheckCircle2 size={16}/> Approve & send PDF</button>
          </div>
        </div>}
      </article>)}
    </div>
  </section>;
}
