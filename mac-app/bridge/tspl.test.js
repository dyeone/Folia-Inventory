import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { parseMedia, parsePgm, rotateQuarter, toBitmap, buildTspl, pdfToTspl } from './tspl.js';

// The header the macOS D530 Pro driver (rastertolabeltspl) sends for a 4×6
// label at Darkness 2 — captured with cupsfilter, 2026-12-02.
const MAC_DRIVER_4X6_DENSITY_2 =
  'SIZE 102 mm,152 mm\r\nREFERENCE 0,0\r\nDIRECTION 0,0\r\nGAP 3.0 mm,0.0 mm\r\n' +
  'SET TEAR ON\r\nOFFSET 0 mm\r\nDENSITY 2\r\nSPEED 4\r\nCLS\r\nBITMAP 0,0,150,1800,1,';
const MAC_DRIVER_2X1 =
  'SIZE 51 mm,25 mm\r\nREFERENCE 0,0\r\nDIRECTION 0,0\r\nGAP 3.0 mm,0.0 mm\r\n' +
  'SET TEAR ON\r\nOFFSET 0 mm\r\nSPEED 4\r\nCLS\r\nBITMAP 0,0,75,300,1,';

const gray = (w, h, fill = 255) => ({ w, h, px: Buffer.alloc(w * h, fill) });

test('label sizes the web sends parse to inches', () => {
  assert.deepEqual(parseMedia('Custom.4x6in'), { wIn: 4, hIn: 6 });
  assert.deepEqual(parseMedia('Custom.2x1in'), { wIn: 2, hIn: 1 });
  assert.deepEqual(parseMedia('w288h432'), { wIn: 4, hIn: 6 });
  assert.deepEqual(parseMedia('Custom.50.8x25.4mm'), { wIn: 2, hIn: 1 });
  assert.equal(parseMedia(''), null);
  assert.equal(parseMedia('Letter'), null);
  assert.equal(parseMedia(undefined), null);
});

test('headers match the Mac driver byte for byte', () => {
  const big = toBitmap(gray(1200, 1800));
  const head = buildTspl([big], { wIn: 4, hIn: 6, density: 2 }).subarray(0, MAC_DRIVER_4X6_DENSITY_2.length);
  assert.equal(head.toString('latin1'), MAC_DRIVER_4X6_DENSITY_2);

  const small = buildTspl([toBitmap(gray(600, 300))], { wIn: 2, hIn: 1 });
  assert.equal(small.subarray(0, MAC_DRIVER_2X1.length).toString('latin1'), MAC_DRIVER_2X1);
  assert.equal(small.subarray(-13).toString('latin1'), '\r\nPRINT 1,1\r\n');
});

test('darkness outside 0–15 is left to the printer; copies ride on PRINT', () => {
  const bm = [toBitmap(gray(16, 8)), toBitmap(gray(16, 8))];
  for (const density of [undefined, -1, 16, 2.5]) {
    assert.ok(!buildTspl(bm, { wIn: 2, hIn: 1, density }).toString('latin1').includes('DENSITY'));
  }
  const out = buildTspl(bm, { wIn: 2, hIn: 1, copies: 3 }).toString('latin1');
  assert.equal(out.match(/PRINT 1,3\r\n/g).length, 2);
  assert.equal(out.match(/CLS\r\n/g).length, 2);
});

test('dark dots print as 0 bits, MSB first; row padding stays blank', () => {
  const p = gray(10, 2);
  p.px[0] = 0;          // row 0, x 0  → black
  p.px[9] = 100;        // row 0, x 9  → black (darker than mid-gray)
  p.px[10 + 1] = 200;   // row 1, x 1  → light gray stays blank
  const { bytesPerRow, rows, data } = toBitmap(p);
  assert.equal(bytesPerRow, 2);
  assert.equal(rows, 2);
  assert.deepEqual([...data], [0b01111111, 0b10111111, 0xff, 0xff]);
});

test('a smaller page is centred on the label', () => {
  const p = gray(2, 2, 0); // 2×2 black square
  const { data } = toBitmap(p, 8, 4);
  // columns 3–4, rows 1–2
  assert.deepEqual([...data], [0xff, 0b11100111, 0b11100111, 0xff]);
});

test('a quarter turn moves the right edge to the top', () => {
  // 3 wide × 2 tall, only the top-right dot dark
  const p = { w: 3, h: 2, px: Buffer.from([255, 255, 0, 255, 255, 255]) };
  const r = rotateQuarter(p);
  assert.equal(r.w, 2);
  assert.equal(r.h, 3);
  assert.deepEqual([...r.px], [0, 255, 255, 255, 255, 255]); // now top-left
});

test('PGM headers with comments parse', () => {
  const buf = Buffer.concat([Buffer.from('P5\n# made by test\n3 1\n255\n'), Buffer.from([0, 128, 255])]);
  assert.deepEqual(parsePgm(buf), { w: 3, h: 1, px: Buffer.from([0, 128, 255]) });
  assert.throws(() => parsePgm(Buffer.from('P6\n1 1\n255\nxxx')), /not a binary PGM/);
});

// ─── With poppler installed: a real PDF end to end ─────────────────────────

function havePdftoppm() {
  try { execFileSync('pdftoppm', ['-v'], { stdio: 'ignore' }); return true; } catch { return false; }
}

// A tiny hand-made PDF: pages of the given size (points), each with a filled
// black box at (x, y, w, h) in points from the bottom-left.
function makePdf(pages) {
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', null];
  const kids = [];
  for (const { w, h, box } of pages) {
    const stream = `0 g ${box.join(' ')} re f`;
    const pageId = objs.length + 1;
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents ${pageId + 1} 0 R >>`);
    objs.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    kids.push(`${pageId} 0 R`);
  }
  objs[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`;
  let out = '%PDF-1.4\n';
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

function bitmapAt(tspl, which = 0) {
  const s = tspl.toString('latin1');
  let at = -1;
  for (let i = 0; i <= which; i++) at = s.indexOf('BITMAP ', at + 1);
  const m = /^BITMAP 0,0,(\d+),(\d+),1,/.exec(s.slice(at));
  const start = at + m[0].length, bpr = +m[1], rows = +m[2];
  const dark = (x, y) => ((tspl[start + y * bpr + (x >> 3)] >> (7 - (x & 7))) & 1) === 0;
  return { bpr, rows, dark };
}

test('a 2×1 PDF batch renders at 300 dpi with the box where it was drawn', { skip: !havePdftoppm() && 'pdftoppm not installed' }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'tspl-test-'));
  try {
    const pdf = join(dir, 'labels.pdf');
    // 2×1 in = 144×72 pt; a 36×36 pt box in the bottom-left corner.
    writeFileSync(pdf, makePdf([{ w: 144, h: 72, box: [0, 0, 36, 36] }, { w: 144, h: 72, box: [108, 36, 36, 36] }]));
    const t = await pdfToTspl(pdf, { media: 'Custom.2x1in' });
    assert.equal(t.toString('latin1').match(/BITMAP /g).length, 2);
    const a = bitmapAt(t, 0);
    assert.equal(a.bpr, 75);
    assert.equal(a.rows, 300);
    assert.ok(a.dark(10, 290), 'page 1: bottom-left is black');
    assert.ok(!a.dark(590, 10), 'page 1: top-right is blank');
    const b = bitmapAt(t, 1);
    assert.ok(b.dark(590, 10), 'page 2: top-right is black');
    assert.ok(!b.dark(10, 290), 'page 2: bottom-left is blank');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a letter page on 4×6 stock is shrunk to fit; a 6×4 page is turned upright', { skip: !havePdftoppm() && 'pdftoppm not installed' }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'tspl-test-'));
  try {
    const letter = join(dir, 'letter.pdf');
    writeFileSync(letter, makePdf([{ w: 612, h: 792, box: [0, 0, 612, 792] }])); // all black
    const t = await pdfToTspl(letter, { media: 'Custom.4x6in' });
    const a = bitmapAt(t);
    assert.equal(a.bpr, 150);
    assert.equal(a.rows, 1800);
    // 8.5×11 shrinks to the label's width (4 × 5.18 in) and sits centred top to bottom.
    assert.ok(a.dark(600, 900), 'centre is black');
    assert.ok(!a.dark(600, 20), 'top margin is blank (page shorter than the label)');
    assert.ok(a.dark(5, 900) && a.dark(1194, 900), 'full width is used');

    const wide = join(dir, 'wide.pdf');
    // 6×4 in landscape, black box on the right third.
    writeFileSync(wide, makePdf([{ w: 432, h: 288, box: [288, 0, 144, 288] }]));
    const r = bitmapAt(await pdfToTspl(wide, { media: 'Custom.4x6in' }));
    assert.equal(r.bpr, 150);
    assert.equal(r.rows, 1800);
    assert.ok(r.dark(600, 100), 'the right edge became the top');
    assert.ok(!r.dark(600, 1700), 'the left edge became the bottom');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
