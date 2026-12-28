// Authenticated export-request API. Uses the same in-memory Admin session.
import { API_URL, exportRequest } from './liveApi.js';

export const createExportRequest = username => exportRequest('/api/export-requests', {
  method:'POST', body:{username}
});
export const listExportRequests = () => exportRequest('/api/export-requests');
export const rejectExportRequest = id => exportRequest('/api/export-requests/'+encodeURIComponent(id)+'/reject', {method:'POST'});
export const approveExportRequest = (id,pdf_base64) =>
  exportRequest('/api/export-requests/'+encodeURIComponent(id)+'/approve',{method:'POST',body:{pdf_base64}});
export async function downloadApprovedReport(id) {
  const response = await exportRequest('/api/export-requests/'+encodeURIComponent(id)+'/pdf',{binary:true});
  const blob = await response.blob();
  const href = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = href; a.download = 'jaw-ai-approved-report.pdf';
    document.body.appendChild(a); a.click(); a.remove();
  } finally {
    setTimeout(()=>URL.revokeObjectURL(href),1000);
  }
}
export { API_URL };
