'use strict';
/* 한 달 출석부를 엑셀·PDF·이미지로, 방 QR 을 그림으로 */
const INK = { blue: '#0b8fc0', deep: '#0b7ba6', navy: '#16384f', wash: '#e6f3f1', line: '#c7dce3', red: '#d5281c' };
const HEAD = 'dasan-head,"Apple SD Gothic Neo",sans-serif', BODY = 'dasan-body,"Apple SD Gothic Neo",sans-serif';
const fontsReady = () => Promise.all(['40px dasan-head', '40px dasan-body'].map(f => document.fonts.load(f, '출석'))).catch(() => {});

function monthOf(r, ym) {
  const days = Rooms.days(r).filter(d => d.startsWith(ym));
  const gone = Object.values(r.m).filter(m => m.removed && days.some(d => Rooms.here(r, d, m.id)));
  const who = [...Rooms.list(r), ...gone].map(m => ({ name: m.name, on: days.map(d => Rooms.here(r, d, m.id)) }));
  return { title: `${r.name} 출석부 ${ym.slice(0, 4)}년 ${+ym.slice(5)}월`, days, who };
}
const md = d => `${+d.slice(5, 7)}/${+d.slice(8)}`;
const sum = a => a.filter(Boolean).length;

/* 엑셀 */
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function zip(files, type) {
  const en = new TextEncoder(), out = [], dir = []; let off = 0;
  const head = (size, a) => { const v = new DataView(new ArrayBuffer(size)); for (const [o, l, x] of a) l === 2 ? v.setUint16(o, x, true) : v.setUint32(o, x, true); return new Uint8Array(v.buffer); };
  for (const [name, text] of files) {
    const N = en.encode(name), b = en.encode(text); let c = ~0;
    for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8);
    c = ~c >>> 0;
    out.push(head(30, [[0, 4, 0x04034b50], [4, 2, 20], [6, 2, 2048], [12, 2, 33], [14, 4, c], [18, 4, b.length], [22, 4, b.length], [26, 2, N.length]]), N, b);
    dir.push(head(46, [[0, 4, 0x02014b50], [4, 2, 20], [6, 2, 20], [8, 2, 2048], [14, 2, 33], [16, 4, c], [20, 4, b.length], [24, 4, b.length], [28, 2, N.length], [42, 4, off]]), N);
    off += 30 + N.length + b.length;
  }
  const len = dir.reduce((a, b) => a + b.length, 0);
  return new Blob([...out, ...dir, head(22, [[0, 4, 0x06054b50], [8, 2, files.length], [10, 2, files.length], [12, 4, len], [16, 4, off]])], { type });
}
const xe = s => String(s).replace(/[\u0000-\u001f]/g, ' ').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const col = i => i > 25 ? col(Math.floor(i / 26) - 1) + col(i % 26) : String.fromCharCode(65 + i);
function toXlsx(t) {
  const n = t.days.length, last = t.who.length + 3, end = last + 1;
  const s = (c, r, st, v) => `<c r="${col(c)}${r}" s="${st}"` + (v === '' ? '/>' : ` t="inlineStr"><is><t xml:space="preserve">${xe(v)}</t></is></c>`);
  const f = (c, r, st, q, v) => `<c r="${col(c)}${r}" s="${st}"><f>${xe(q)}</f><v>${v}</v></c>`;
  const rows = [`<row r="1" ht="30" customHeight="1">${s(0, 1, 1, t.title)}</row>`,
    `<row r="3">${s(0, 3, 2, '이름')}${t.days.map((d, i) => s(i + 1, 3, 2, md(d))).join('')}${s(n + 1, 3, 2, '계')}</row>`,
    ...t.who.map((w, k) => `<row r="${k + 4}">${s(0, k + 4, 3, w.name)}${w.on.map((v, i) => s(i + 1, k + 4, 5, v ? '출' : '')).join('')}${f(n + 1, k + 4, 4, `COUNTIF(B${k + 4}:${col(n)}${k + 4},"출")`, sum(w.on))}</row>`),
    `<row r="${end}">${s(0, end, 6, '출석 인원')}${t.days.map((d, i) => f(i + 1, end, 6, `COUNTIF(${col(i + 1)}4:${col(i + 1)}${last},"출")`, sum(t.who.map(w => w.on[i])))).join('')}${s(n + 1, end, 6, '')}</row>`];
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', P = 'http://schemas.openxmlformats.org/package/2006/', C = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
  const font = [[11, '16384F', ''], [16, '0B7BA6', '<b/>'], [11, 'FFFFFF', '<b/>'], [11, 'D5281C', '<b/>'], [11, '16384F', '<b/>']].map(([z, c, b]) => `<font>${b}<sz val="${z}"/><color rgb="FF${c}"/><name val="맑은 고딕"/></font>`).join('');
  const xf = [[0, 0, 0, 'left'], [1, 0, 0, 'left'], [2, 2, 1, 'center'], [0, 0, 1, 'left'], [0, 0, 1, 'center'], [3, 0, 1, 'center'], [4, 3, 1, 'center']].map(([a, b, c, h]) => `<xf numFmtId="0" fontId="${a}" fillId="${b}" borderId="${c}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="${h}" vertical="center"/></xf>`).join('');
  const line = ['left', 'right', 'top', 'bottom'].map(q => `<${q} style="thin"><color rgb="FFC7DCE3"/></${q}>`).join('');
  return zip([
    ['[Content_Types].xml', `<Types xmlns="${P}content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${C}sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${C}styles+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${C}worksheet+xml"/></Types>`],
    ['_rels/.rels', `<Relationships xmlns="${P}relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `<workbook xmlns="${M}" xmlns:r="${R}"><sheets><sheet name="출석" sheetId="1" r:id="rId1"/></sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<Relationships xmlns="${P}relationships"><Relationship Id="rId1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${R}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `<styleSheet xmlns="${M}"><fonts count="5">${font}</fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${['0B8FC0', 'E6F3F1'].map(c => `<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/></patternFill></fill>`).join('')}</fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>${line}<diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="7">${xf}</cellXfs></styleSheet>`],
    ['xl/worksheets/sheet1.xml', `<worksheet xmlns="${M}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane xSplit="1" ySplit="3" topLeftCell="B4" activePane="bottomRight" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="20" customHeight="1"/><cols><col min="1" max="1" width="18" customWidth="1"/><col min="2" max="${n + 2}" width="8" customWidth="1"/></cols><sheetData>${rows.join('')}</sheetData><pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${n > 10 ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/></worksheet>`],
  ].map(([a, b]) => [a, X + b]), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}

/* 표 그림 (폭 1240 기준): PDF 와 이미지가 같은 모양 */
const ROW = 44, TOP = 188;
function canvas(w, h, k = 1) { const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k); const x = c.getContext('2d'); x.scale(k, k); x.textBaseline = 'middle'; return [c, x]; }
const toBlob = (c, type, q) => new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(Error('그림')), type, q));
const fit = (x, s, w) => { if (x.measureText(s).width <= w) return s; while (s.length > 1 && x.measureText(s + '…').width > w) s = s.slice(0, -1); return s + '…'; };
function drawTable(t, from, to, total, h, k) {
  const [c, x] = canvas(1240, h, k), n = t.days.length, W = 250, S = 90, w = Math.min(120, (1120 - W - S) / Math.max(1, n)), small = w < 50 ? 15 : 22;
  const box = (color, X, Y, a, b) => { x.fillStyle = color; x.fillRect(X, Y, a, b); };
  const put = (s, X, Y, a, size, color = INK.navy, left) => { x.font = `${size}px ${BODY}`; x.fillStyle = color; x.textAlign = left ? 'left' : 'center'; x.fillText(fit(x, String(s), a - 10), left ? X + 12 : X + a / 2, Y); };
  box('#fff', 0, 0, 1240, h);
  x.font = `42px ${HEAD}`; x.fillStyle = INK.deep; x.textAlign = 'left'; x.fillText(fit(x, t.title, 1120), 60, 86); box(INK.deep, 60, 124, 1120, 5);
  let y = TOP - 46;
  box(INK.wash, 60, y, 1120, 46); put('이름', 60, y + 23, W, 22, INK.navy, true); put('계', 1180 - S, y + 23, S, 22); t.days.forEach((d, i) => put(md(d), 60 + W + i * w, y + 23, w, small));
  y += 46;
  for (let i = from; i < to + (total ? 1 : 0); i++) {
    const mid = y + ROW / 2, p = t.who[i];
    if (i === to) { box(INK.wash, 60, y, 1120, ROW); put('출석 인원', 60, mid, W, 22, INK.navy, true); t.days.forEach((d, j) => put(sum(t.who.map(q => q.on[j])), 60 + W + j * w, mid, w, small + 1)); }
    else {
      put(p.name, 60, mid, W, 22, INK.navy, true); put(sum(p.on), 1180 - S, mid, S, 22);
      const r = Math.min(15, w / 2 - 3);
      p.on.forEach((v, j) => { if (!v) return; const X = 60 + W + j * w; x.fillStyle = INK.red; x.beginPath(); x.arc(X + w / 2, mid, r, 0, 7); x.fill(); put('출', X + w / 2 - 40, mid + 1, 80, r * 1.2, '#fff'); });
    }
    y += ROW; box(INK.line, 60, y - 1.5, 1120, 1.5);
  }
  return c;
}
async function toPng(t) { await fontsReady(); const h = TOP + (t.who.length + 1) * ROW + 40; return toBlob(drawTable(t, 0, t.who.length, true, h, Math.min(1.6, Math.sqrt(14e6 / (1240 * h)))), 'image/png'); }
async function toPdf(t) {
  await fontsReady();
  const per = 34, n = t.who.length, pages = [];
  for (let a = 0; ; a += per) { const b = Math.min(n, a + per), total = b === n && b - a < per; pages.push([a, b, total]); if (total) break; }
  const en = new TextEncoder(), out = [], at = []; let len = 0;
  const put = b => { if (typeof b === 'string') b = en.encode(b); out.push(b); len += b.length; };
  const obj = (i, head, body) => { at[i] = len; put(`${i} 0 obj\n${head}`); if (body) { put('\nstream\n'); put(body); put('\nendstream'); } put('\nendobj\n'); };
  put('%PDF-1.4\n'); put(new Uint8Array([37, 226, 227, 207, 211, 10]));
  obj(1, '<</Type/Catalog/Pages 2 0 R>>'); obj(2, `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => 3 + i * 3 + ' 0 R').join(' ')}]>>`);
  for (const [i, [a, b, total]] of pages.entries()) {
    const c = drawTable(t, a, b, total, 1754, 1.6), j = new Uint8Array(await (await toBlob(c, 'image/jpeg', .92)).arrayBuffer()), o = 3 + i * 3, s = en.encode('q 595.28 0 0 841.89 0 0 cm /I Do Q');
    obj(o, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 595.28 841.89]/Resources<</XObject<</I ${o + 2} 0 R>>>>/Contents ${o + 1} 0 R>>`);
    obj(o + 1, `<</Length ${s.length}>>`, s);
    obj(o + 2, `<</Type/XObject/Subtype/Image/Width ${c.width}/Height ${c.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${j.length}>>`, j);
    c.width = 0;
  }
  const x = len, m = 3 + pages.length * 3;
  put(`xref\n0 ${m}\n0000000000 65535 f \n` + Array.from({ length: m - 1 }, (_, i) => String(at[i + 1]).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<</Size ${m}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`);
  return new Blob(out, { type: 'application/pdf' });
}

/* 방 QR */
function drawQr(x, text, X, Y, size) {
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(), s = Math.floor(size / (n + 8)), o = Math.floor((size - s * n) / 2);
  x.fillStyle = '#fff'; x.fillRect(X, Y, size, size); x.fillStyle = '#000';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) x.fillRect(X + o + c * s, Y + o + r * s, s, s);
}
function qrCanvas(text, size = 900) { const [c, x] = canvas(size, size); drawQr(x, text, 0, 0, size); return c; }
async function poster(r) {
  await fontsReady();
  const [c, x] = canvas(1240, 1754);
  x.fillStyle = INK.blue; x.fillRect(0, 0, 1240, 1754); x.fillStyle = '#fff'; x.textAlign = 'center';
  x.font = `58px ${BODY}`; x.fillText('다산교회 소그룹출석', 620, 150);
  let z = 120; do { x.font = `${z}px ${HEAD}`; z -= 6; } while (x.measureText(r.name).width > 1080 && z > 50); x.fillText(r.name, 620, 280);
  x.beginPath(); x.moveTo(210, 400); x.arcTo(1070, 400, 1070, 1300, 40); x.arcTo(1070, 1300, 170, 1300, 40); x.arcTo(170, 1300, 170, 400, 40); x.arcTo(170, 400, 1070, 400, 40); x.fill();
  drawQr(x, Rooms.url(r), 210, 440, 820); x.fillStyle = '#fff';
  x.font = `78px ${HEAD}`; x.fillText('휴대폰으로 찍으면 출석됩니다', 620, 1400); x.font = `46px ${BODY}`;
  x.fillText('앱이 있으면 앱에서 ‘QR 찍고 출석’을 누르세요.', 620, 1515); x.fillText('앱이 없으면 휴대폰 카메라로 찍으세요.', 620, 1585);
  return toBlob(c, 'image/png');
}
