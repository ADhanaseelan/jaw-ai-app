import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { machine, reports, reasons, alerts, isSample } from './data';

// Small one-page A4 PDF writer (ASCII only), so no PDF library is needed.
const NAVY = '0.110 0.192 0.275';
const INK = '0.090 0.125 0.169';
const GREY = '0.329 0.376 0.427';
const LIGHT = '0.949 0.957 0.969';
const WHITE = '1 1 1';
const GREEN = '0.180 0.620 0.275';
const AMBER = '0.604 0.325 0';

function makePdf(period) {
  const r = reports[period];
  let ops = [];
  const pages = [ops];
  const esc = (v) => String(v).replace(/[^\x20-\x7e]/g, '-').replace(/[\\()]/g, '\\$&');
  const rect = (x, y, w, h, color) => ops.push(`${color} rg ${x} ${y} ${w} ${h} re f`);
  const text = (x, y, value, size = 11, color = INK, bold = false) =>
    ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${color} rg ${x} ${y} Td (${esc(value)}) Tj ET`);

  rect(0, 752, 595, 90, NAVY);
  text(40, 806, `Jaw AI - ${period} Report`, 22, WHITE, true);
  text(40, 786, 'Nithil Innovations  |  Kannan Blue Metals', 11, WHITE);
  text(40, 768, `${machine.plant}, ${machine.name}  |  Generated ${new Date().toLocaleString('en-GB')}`, 10, WHITE);

  [['Production', `${r.tonnes} t`], ['Runtime', `${r.run} h`], ['Downtime', `${r.down} h`]].forEach(([label, value], i) => {
    const x = 40 + i * 175;
    rect(x, 672, 165, 60, LIGHT);
    text(x + 12, 712, label, 10, GREY);
    text(x + 12, 686, value, 22, INK, true);
  });

  let y = 640;
  // A table with a label, a value and a bar that shows the value's size.
  const table = (title, head, rows, max, color) => {
    text(40, y, title, 13, NAVY, true);
    y -= 26;
    rect(40, y - 6, 515, 20, NAVY);
    text(48, y, head[0], 10, WHITE, true);
    text(230, y, head[1], 10, WHITE, true);
    y -= 22;
    rows.forEach(([label, value, shown], i) => {
      if (i % 2) rect(40, y - 6, 515, 20, LIGHT);
      text(48, y, label);
      text(230, y, shown);
      rect(310, y - 1, Math.round((value / max) * 235), 8, color);
      y -= 20;
    });
    y -= 22;
  };

  const total = Math.max(...r.bars.map((b) => b[1]));
  table(`Production ${r.unit}`, ['Period', 'Tonnes'], r.bars.map(([k, v]) => [k, v, v.toLocaleString('en-US')]), total, GREEN);
  table('Downtime reasons', ['Reason', 'Share'], reasons.map(([k, v]) => [k, v, `${v}%`]), 100, AMBER);

  // The alert list holds today's alerts, so it belongs to the Day report only.
  if (period === 'Day') {
    // The alerts start on their own page so that a long list is not cut off.
    ops = [];
    pages.push(ops);
    y = 800;
    text(40, y, "Today's alerts", 13, NAVY, true);
    y -= 26;
    rect(40, y - 6, 515, 20, NAVY);
    [['Time', 48], ['Alarm name', 130], ['Type', 440]].forEach(([h, x]) => text(x, y, h, 10, WHITE, true));
    y -= 22;
    alerts.forEach(([time, name, type], i) => {
      if (y < 60) {
        ops = [];
        pages.push(ops);
        y = 800;
      }
      if (i % 2) rect(40, y - 6, 515, 20, LIGHT);
      text(48, y, time);
      text(130, y, name);
      text(440, y, type, 11, type === 'Alarm' ? '0.639 0.129 0.098' : AMBER, true);
      y -= 20;
    });
  }

  if (isSample) {
    pages.forEach((page) => {
      ops = page;
      text(40, 32, 'Demo report: sample data, not actual plant readings.', 9, GREY);
    });
  }

  const font = (name) => `<< /Type /Font /Subtype /Type1 /BaseFont /${name} >>`;
  // Objects 1-4 are shared; each page then adds a page object and its content.
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    font('Helvetica'),
    font('Helvetica-Bold'),
  ];
  pages.forEach((page, i) => {
    const stream = page.join('\n');
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`);
    objs.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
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
  const pdf = makePdf(period);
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
