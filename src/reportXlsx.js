// Minimal, standards-compatible Office Open XML workbook, using a ZIP store
// container. Inline strings never become executable spreadsheet formulas.
import { reportSheets } from './reportExportData.js';
const encode = value => new TextEncoder().encode(value);
const esc = value => String(value ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
const xml = body => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + body;
const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const relns = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkgns = 'http://schemas.openxmlformats.org/package/2006/relationships';

function crc32(bytes) {
  let crc = -1;
  for (const byte of bytes) {
    crc ^= byte;
    for(let j=0;j<8;j++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ -1) >>> 0;
}
function block(size, fill) {
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  fill((i,n)=>view.setUint16(i,n,true),(i,n)=>view.setUint32(i,n,true));
  return bytes;
}
function concat(parts) {
  const out=new Uint8Array(parts.reduce((sum,p)=>sum+p.length,0));
  let at=0; for(const p of parts) {out.set(p,at);at+=p.length;} return out;
}
function zip(entries) {
  const local=[], central=[]; let offset=0;
  for (const [name, content] of entries) {
    const n=encode(name), data=encode(content), crc=crc32(data);
    const lh=block(30,(u16,u32)=>{u32(0,0x04034b50);u16(4,20);u16(10,0);u16(12,0x21);u32(14,crc);u32(18,data.length);u32(22,data.length);u16(26,n.length);});
    const ch=block(46,(u16,u32)=>{u32(0,0x02014b50);u16(4,20);u16(6,20);u16(14,0x21);u32(16,crc);u32(20,data.length);u32(24,data.length);u16(28,n.length);u32(42,offset);});
    local.push(lh,n,data); central.push(ch,n);offset+=lh.length+n.length+data.length;
  }
  const directory=concat(central);
  const end=block(22,(u16,u32)=>{u32(0,0x06054b50);u16(8,entries.length);u16(10,entries.length);u32(12,directory.length);u32(16,offset);});
  return concat([...local,directory,end]);
}

function sheet(s) {
  const cols=s.widths.map((width,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+width+'" customWidth="1"/>').join('');
  const rows=s.rows.map((r,i)=>'<row r="'+(i+1)+'">'+r.map((value,j)=>{
    const ref=String.fromCharCode(65+j)+(i+1), style=i===0?' s="1"':'';
    if(value==null) return '<c r="'+ref+'"'+style+'/>';
    if(typeof value==='number'&&Number.isFinite(value)) return '<c r="'+ref+'"'+style+'><v>'+value+'</v></c>';
    return '<c r="'+ref+'" t="inlineStr"'+style+'><is><t xml:space="preserve">'+esc(value)+'</t></is></c>';
  }).join('')+'</row>').join('');
  return xml('<worksheet xmlns="'+ns+'"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>'+cols+'</cols><sheetData>'+rows+'</sheetData></worksheet>');
}
export function makeXlsx(snapshot) {
  const sheets=reportSheets(snapshot);
  const overrides=sheets.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('');
  return zip([
    ['[Content_Types].xml',xml('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'+overrides+'</Types>')],
    ['_rels/.rels',xml('<Relationships xmlns="'+pkgns+'"><Relationship Id="rId1" Type="'+relns+'/officeDocument" Target="xl/workbook.xml"/></Relationships>')],
    ['xl/workbook.xml',xml('<workbook xmlns="'+ns+'" xmlns:r="'+relns+'"><bookViews><workbookView/></bookViews><sheets>'+sheets.map((s,i)=>'<sheet name="'+esc(s.name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>')],
    ['xl/_rels/workbook.xml.rels',xml('<Relationships xmlns="'+pkgns+'">'+sheets.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+relns+'/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+'<Relationship Id="rId'+(sheets.length+1)+'" Type="'+relns+'/styles" Target="styles.xml"/></Relationships>')],
    ['xl/styles.xml',xml('<styleSheet xmlns="'+ns+'"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF234757"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>')],
    ...sheets.map((s,i)=>['xl/worksheets/sheet'+(i+1)+'.xml',sheet(s)])
  ]);
}
