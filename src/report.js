import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { machine, reports, reasons, isSample } from './data';

// Tiny one-page, text-only PDF writer (ASCII), so no PDF library is needed.
function makePdf(lines) {
  const esc = (s) => s.replace(/[\\()]/g, '\\$&');
  const text = `BT /F1 13 Tf 56 780 Td 20 TL ${lines.map((l) => `(${esc(l)}) Tj T*`).join(' ')} ET`;
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objs.map((o, i) => {
    const at = pdf.length;
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return at;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return pdf;
}

export async function downloadReport(period) {
  const r = reports[period];
  const pdf = makePdf([
    `Jaw AI - ${period} report${isSample ? ' (SAMPLE DATA)' : ''}`,
    `${machine.plant}, ${machine.name}`,
    '',
    `Production: ${r.tonnes} t`,
    `Runtime: ${r.run} h`,
    `Downtime: ${r.down} h`,
    '',
    `Production ${r.unit} (t):`,
    ...r.bars.map(([k, v]) => `  ${k}: ${v}`),
    '',
    'Downtime reasons:',
    ...reasons.map(([k, v]) => `  ${k}: ${v}%`),
  ]);
  const name = `jaw-ai-${period.toLowerCase()}-report.pdf`;
  if (Capacitor.isNativePlatform()) {
    const { uri } = await Filesystem.writeFile({ path: name, data: btoa(pdf), directory: Directory.Cache });
    await Share.share({ title: name, files: [uri] });
  } else {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([pdf], { type: 'application/pdf' }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
}
