import { Capacitor, registerPlugin } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { adminReportFilename, buildAdminReportPdf } from './adminReportPdf.js';
const PdfDownload=registerPlugin('PdfDownload');

function reportDocument(snapshot){
  if(!snapshot.rows.length)throw new Error('No matching report records to export.');
  const date=new Date();
  return {filename:adminReportFilename(snapshot,date),pdf:buildAdminReportPdf(snapshot,date)};
}
export async function downloadAdminReport(snapshot){
  const {filename,pdf}=reportDocument(snapshot);
  if(Capacitor.isNativePlatform()){
    const result=await PdfDownload.save({filename,base64:btoa(pdf)});
    return (result.location||'Downloads/JawAI')+'/'+(result.filename||filename);
  }
  const url=URL.createObjectURL(new Blob([pdf],{type:'application/pdf'}));
  const anchor=document.createElement('a');
  anchor.href=url;anchor.download=filename;
  document.body.appendChild(anchor);anchor.click();anchor.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
  return filename;
}
export async function shareAdminReport(snapshot){
  const {filename,pdf}=reportDocument(snapshot);
  if(Capacitor.isNativePlatform()){
    const capability=await Share.canShare();
    if(!capability.value)throw new Error('Sharing is unavailable on this device. Use Download PDF instead.');
    // Capacitor Share allows files in the app cache directory by default.
    const saved=await Filesystem.writeFile({path:filename,data:btoa(pdf),directory:Directory.Cache});
    await Share.share({title:'Jaw AI demo report',text:'Jaw AI offline demo report - sample data only',files:[saved.uri],dialogTitle:'Share report PDF'});
    return 'Share sheet closed.';
  }
  const file=new File([pdf],filename,{type:'application/pdf'});
  if(!navigator.share||!navigator.canShare?.({files:[file]}))throw new Error('File sharing is not supported in this browser. Use Download PDF instead.');
  await navigator.share({title:'Jaw AI demo report',files:[file]});
  return 'Share sheet closed.';
}
