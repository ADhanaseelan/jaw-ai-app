import { Capacitor, registerPlugin } from '@capacitor/core';
import { FORMAT, reportFilename } from './reportExportData.js';
import { makePdf } from './reportPdf.js';
import { makeXlsx } from './reportXlsx.js';

const PdfDownload = registerPlugin('PdfDownload');
const toBase64 = bytes => {
  // Avoid a single large spread / stack overflow for long reports.
  let binary='';
  for(let i=0;i<bytes.length;i+=8192) binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(binary);
};

export async function downloadReport(snapshot, format, action) {
  const meta=FORMAT[format];
  if(!meta || !['open','share'].includes(action)) throw Error('Choose an export format and action.');
  const bytes=format==='pdf'?new TextEncoder().encode(makePdf(snapshot)):makeXlsx(snapshot);
  const filename=reportFilename(snapshot,format);
  if(Capacitor.getPlatform()==='android') {
    const result=await PdfDownload.save({filename,base64:toBase64(bytes),format,action});
    return {...result, filename:result.filename || filename};
  }
  const file=new File([bytes],filename,{type:meta.mime});
  const url=URL.createObjectURL(file);
  // Keep a durable local download even when no installed file viewer exists.
  const link=document.createElement('a');link.href=url;link.download=filename;
  document.body.appendChild(link);link.click();link.remove();
  if(action==='share' && navigator.canShare?.({files:[file]})) {
    try { await navigator.share({files:[file],title:'FactoryLive report'}); } catch { /* file already downloaded */ }
  } else if(action==='open' && format==='pdf') window.open(url,'_blank','noopener,noreferrer');
  setTimeout(()=>URL.revokeObjectURL(url),60000);
  return {filename,location:'Downloads',opened:false,shared:false};
}
