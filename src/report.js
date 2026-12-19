import { Capacitor } from '@capacitor/core';
import { registerPlugin } from '@capacitor/core';
const PdfDownload = registerPlugin('PdfDownload');
import { machine, alerts, isSample, status } from './data';
import { niceMax } from './LineChart';
import { TODAY } from './reportData';

// Small one-page A4 PDF writer (ASCII only), so no PDF library is needed.
const NAVY = '0.110 0.192 0.275';
const INK = '0.090 0.125 0.169';
const GREY = '0.329 0.376 0.427';
const LIGHT = '0.949 0.957 0.969';
const WHITE = '1 1 1';
const BLUE = '0.184 0.373 0.769';
const RED = '0.937 0.420 0.420';

function makePdf(report, rows) {
  let ops = [];
  const pages = [ops];
  const esc = (v) => String(v).replace(/[^\x20-\x7e]/g, '-').replace(/[\\()]/g, '\\$&');
  const rect = (x, y, w, h, color) => ops.push(`${color} rg ${x} ${y} ${w} ${h} re f`);
  const text = (x, y, value, size = 11, color = INK, bold = false) =>
    ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${color} rg ${x} ${y} Td (${esc(value)}) Tj ET`);
  const line = (points, color, width = 1.5) =>
    ops.push(`${color} RG ${width} w ${points.map(([x, y], i) => `${x.toFixed(1)} ${y.toFixed(1)} ${i ? 'l' : 'm'}`).join(' ')} S`);
  const newPage = () => {
    ops = [];
    pages.push(ops);
  };

  rect(0, 752, 595, 90, NAVY);
  text(40, 806, `Jaw AI - ${report.mode} Report`, 22, WHITE, true);
  text(40, 786, `${report.title}  |  Nithil Innovations`, 11, WHITE);
  text(40, 768, `${machine.plant}, ${machine.name}  |  Generated ${new Date().toLocaleString('en-GB')}`, 10, WHITE);

  const { totals } = report;
  [['Production', `${totals.tonnes.toLocaleString('en-US')} t`], ['Runtime', `${totals.run} h`], ['Downtime', `${totals.down} h`]].forEach(([label, value], i) => {
    const x = 40 + i * 175;
    rect(x, 672, 165, 60, LIGHT);
    text(x + 12, 712, label, 10, GREY);
    text(x + 12, 686, value, 22, INK, true);
  });

  // Graph: production (blue) against target (red), in time order.
  text(40, 645, 'Production and target (t)', 13, NAVY, true);
  const max = niceMax(Math.max(100, ...report.rows.flatMap((r) => [r.tonnes, r.target])) * 1.05);
  const n = report.rows.length;
  const px = (i) => (n === 1 ? 312 : 80 + (i * 465) / (n - 1));
  const py = (v) => 470 + (v / max) * 155;
  for (let i = 0; i <= 4; i += 1) {
    line([[80, py((max * i) / 4)], [545, py((max * i) / 4)]], '0.82 0.84 0.87', 0.5);
    text(44, py((max * i) / 4) - 3, Math.round((max * i) / 4), 9, GREY);
  }
  const gap = Math.max(1, Math.ceil(n / 7));
  report.rows.forEach((r, i) => { if (i % gap === 0) text(px(i) - 14, 455, r.label, 9, GREY); });
  [['target', RED], ['tonnes', BLUE]].forEach(([key, color]) => {
    if (n === 0) return;
    if (n === 1) rect(px(0) - 3, py(report.rows[0][key]) - 3, 6, 6, color);
    else line(report.rows.map((r, i) => [px(i), py(r[key])]), color);
  });
  rect(400, 444, 10, 3, BLUE);
  text(414, 442, 'Production', 9, GREY);
  rect(480, 444, 10, 3, RED);
  text(494, 442, 'Target', 9, GREY);

  let y = 415;
  // A table that continues on a new page when it reaches the bottom.
  const table = (title, columns, body) => {
    const head = () => {
      rect(40, y - 6, 515, 20, NAVY);
      columns.forEach(([label, x]) => text(x, y, label, 10, WHITE, true));
      y -= 22;
    };
    if (y < 130) { newPage(); y = 800; }
    text(40, y, title, 13, NAVY, true);
    y -= 26;
    head();
    body.forEach((cells, i) => {
      if (y < 60) { newPage(); y = 800; head(); }
      if (i % 2) rect(40, y - 6, 515, 20, LIGHT);
      cells.forEach((cell, c) => text(columns[c][1], y, cell));
      y -= 20;
    });
    y -= 22;
  };

  table('Production list', [[report.column, 48], ['Tonnes', 230], ['Downtime (h)', 400]], rows.map((r) => [r.label, r.tonnes.toLocaleString('en-US'), r.down]));
  table('Downtime reasons', [['Reason', 48], ['Share', 230]], report.reasons.map(([k, v]) => [k, `${v}%`]));
  // The alert list holds today's alerts only.
  if (report.mode === 'Day' && report.days[0] === TODAY) {
    table("Today's alerts", [['Time', 48], ['Alarm name', 130], ['Type', 440]], alerts.map((a) => a.slice(0, 3)));
  }

  if (isSample || status.simulated || status.cloudMode) {
    pages.forEach((page) => {
      ops = page;
      text(40, 32, status.cloudMode ? 'Report data from legacy backend, not verified against original plant.' : 'Demo report: sample or simulated data, not actual plant readings.', 9, GREY);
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

export async function downloadReport(report, rows) {
  const pdf = makePdf(report, rows);
  const name = `jaw-ai-${report.mode.toLowerCase()}-report-${report.days[0]}.pdf`;
  if (Capacitor.isNativePlatform()) {
    // Save directly into the device's Downloads/JawAI folder; no share sheet.
    const result = await PdfDownload.save({ filename: name, base64: btoa(pdf) });
    return result.location + '/' + result.filename;
  } else {
    const url = URL.createObjectURL(new Blob([pdf], { type: 'application/pdf' }));
    // Open in a new viewer tab on web; preserve a download fallback for browsers
    // that block pop-ups. Native Android uses ACTION_VIEW after saving.
    const opened = window.open(url, '_blank', 'noopener,noreferrer');
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    // The download always starts, and the PDF also opens if pop-ups are allowed.
    void opened;
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return name;
  }
}
