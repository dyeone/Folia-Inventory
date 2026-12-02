// PDF → TSPL for the Phomemo D530 Pro label printers, for machines with no
// vendor driver (the Raspberry Pi printer station runs Linux; Phomemo's
// driver is Mac/Windows only).
//
// The D530 Pro speaks TSPL. This mirrors what the macOS driver
// (rastertolabeltspl) sends, captured with cupsfilter on 2026-12-02:
//
//   SIZE 102 mm,152 mm          label size, whole mm
//   REFERENCE 0,0
//   DIRECTION 0,0
//   GAP 3.0 mm,0.0 mm           die-cut labels with a 3 mm gap
//   SET TEAR ON
//   OFFSET 0 mm
//   DENSITY 2                   only when a darkness is set (0–15)
//   SPEED 4
//   CLS
//   BITMAP 0,0,<bytes/row>,<rows>,1,<1 bit per dot, 0 = black>
//   PRINT 1,1
//
// at 300 dpi. Pages are drawn with poppler's pdftoppm (apt: poppler-utils),
// scaled down only when bigger than the label, turned a quarter when the page
// and the label disagree on portrait/landscape, and centred.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const exec = promisify(execFile);

export const DPI = 300;
const RENDER_TIMEOUT_MS = 60_000;

// 'Custom.4x6in' | 'Custom.51x25mm' | 'w288h432' | '4x6' → { wIn, hIn }, or null.
export function parseMedia(media) {
  if (typeof media !== 'string') return null;
  const s = media.trim();
  let m = /^(?:custom\.)?(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)(in|mm|pt)?$/i.exec(s);
  if (m) {
    const unit = (m[3] || 'in').toLowerCase();
    const per = unit === 'mm' ? 25.4 : unit === 'pt' ? 72 : 1;
    const wIn = Number(m[1]) / per;
    const hIn = Number(m[2]) / per;
    return wIn > 0 && hIn > 0 ? { wIn, hIn } : null;
  }
  m = /^w(\d+(?:\.\d+)?)h(\d+(?:\.\d+)?)$/i.exec(s);
  if (m) {
    const wIn = Number(m[1]) / 72;
    const hIn = Number(m[2]) / 72;
    return wIn > 0 && hIn > 0 ? { wIn, hIn } : null;
  }
  return null;
}

// Binary PGM (P5, 8-bit) → { w, h, px } where px is one byte per dot, 0 = black.
export function parsePgm(buf) {
  let pos = 0;
  const tokens = [];
  while (tokens.length < 4) {
    while (pos < buf.length && /\s/.test(String.fromCharCode(buf[pos]))) pos++;
    if (buf[pos] === 0x23) { // '#' comment to end of line
      while (pos < buf.length && buf[pos] !== 0x0a) pos++;
      continue;
    }
    const start = pos;
    while (pos < buf.length && !/\s/.test(String.fromCharCode(buf[pos]))) pos++;
    if (start === pos) throw new Error('truncated PGM header');
    tokens.push(buf.subarray(start, pos).toString('latin1'));
  }
  const [magic, ws, hs, maxs] = tokens;
  if (magic !== 'P5') throw new Error(`not a binary PGM (${magic})`);
  const w = Number(ws), h = Number(hs), max = Number(maxs);
  if (!(w > 0 && h > 0) || max !== 255) throw new Error(`unsupported PGM ${w}x${h} max ${max}`);
  pos += 1; // the single whitespace after maxval
  const px = buf.subarray(pos, pos + w * h);
  if (px.length !== w * h) throw new Error('truncated PGM data');
  return { w, h, px };
}

// A quarter turn counter-clockwise (the way CUPS lays a landscape page on
// portrait media): the page's right edge becomes the top.
export function rotateQuarter({ w, h, px }) {
  const out = Buffer.alloc(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) out[(w - 1 - x) * h + y] = px[row + x];
  }
  return { w: h, h: w, px: out };
}

// Gray page → a TSPL bitmap on a labelW × labelH canvas (dots), centred. Dots
// darker than mid-gray print. Bits: 0 = print (black), 1 = blank, MSB first;
// rows are padded to whole bytes with blank bits.
export function toBitmap(page, labelW = page.w, labelH = page.h) {
  const bytesPerRow = Math.ceil(labelW / 8);
  const data = Buffer.alloc(bytesPerRow * labelH, 0xff);
  const offX = Math.floor((labelW - page.w) / 2);
  const offY = Math.floor((labelH - page.h) / 2);
  for (let y = 0; y < page.h; y++) {
    const ty = y + offY;
    if (ty < 0 || ty >= labelH) continue;
    const src = y * page.w;
    const dst = ty * bytesPerRow;
    for (let x = 0; x < page.w; x++) {
      if (page.px[src + x] >= 128) continue;
      const tx = x + offX;
      if (tx < 0 || tx >= labelW) continue;
      data[dst + (tx >> 3)] &= ~(0x80 >> (tx & 7));
    }
  }
  return { bytesPerRow, rows: labelH, data };
}

// TSPL job for bitmaps that all share one label size.
export function buildTspl(bitmaps, { wIn, hIn, density, speed = 4, gapMm = 3, copies = 1 }) {
  const mm = (inches) => Math.round(inches * 25.4);
  const lines = [
    `SIZE ${mm(wIn)} mm,${mm(hIn)} mm`,
    'REFERENCE 0,0',
    'DIRECTION 0,0',
    `GAP ${Number(gapMm).toFixed(1)} mm,0.0 mm`,
    'SET TEAR ON',
    'OFFSET 0 mm',
  ];
  if (Number.isInteger(density) && density >= 0 && density <= 15) lines.push(`DENSITY ${density}`);
  lines.push(`SPEED ${speed}`);
  const parts = [Buffer.from(lines.join('\r\n') + '\r\n', 'latin1')];
  const n = Math.max(1, Math.min(50, parseInt(copies, 10) || 1));
  for (const b of bitmaps) {
    parts.push(Buffer.from(`CLS\r\nBITMAP 0,0,${b.bytesPerRow},${b.rows},1,`, 'latin1'));
    parts.push(b.data);
    parts.push(Buffer.from(`\r\nPRINT 1,${n}\r\n`, 'latin1'));
  }
  return Buffer.concat(parts);
}

async function renderPages(pdfPath, dir, prefix, dpi, page) {
  const args = ['-gray', '-r', String(dpi)];
  if (page) args.push('-f', String(page), '-l', String(page));
  args.push(pdfPath, join(dir, prefix));
  try {
    await exec('pdftoppm', args, { timeout: RENDER_TIMEOUT_MS, killSignal: 'SIGKILL', maxBuffer: 1 << 20 });
  } catch (e) {
    if (e.code === 'ENOENT') throw new Error('pdftoppm not installed (sudo apt install poppler-utils)');
    throw new Error(`could not read the label PDF: ${(e.stderr || e.message || '').toString().trim()}`);
  }
  // pdftoppm zero-pads page numbers to the page count's width: p-1.pgm or p-01.pgm.
  return readdirSync(dir)
    .filter((f) => f.startsWith(`${prefix}-`) && f.endsWith('.pgm'))
    .sort((a, b) => parseInt(a.slice(prefix.length + 1), 10) - parseInt(b.slice(prefix.length + 1), 10))
    .map((f) => parsePgm(readFileSync(join(dir, f))));
}

const isLandscape = (w, h) => w > h;

// Lay a rendered page the same way up as the label.
function orient(page, labelW, labelH) {
  if (page.w === page.h || labelW === labelH) return page;
  return isLandscape(page.w, page.h) === isLandscape(labelW, labelH) ? page : rotateQuarter(page);
}

// The whole job: a PDF file → TSPL bytes. `media` is the label loaded in the
// printer (the web sends 'Custom.2x1in' / 'Custom.4x6in'); without it each
// page prints at its own size.
export async function pdfToTspl(pdfPath, { media, density, speed, gapMm, copies } = {}) {
  const label = parseMedia(media);
  const dir = mkdtempSync(join(tmpdir(), 'thebae-tspl-'));
  try {
    const pages = await renderPages(pdfPath, dir, 'p', DPI);
    if (!pages.length) throw new Error('the label PDF has no pages');

    if (!label) {
      // No label size given: each page is its own label. Group runs of
      // same-size pages under one SIZE header.
      const jobs = [];
      for (const p of pages) {
        const wIn = p.w / DPI, hIn = p.h / DPI;
        const last = jobs[jobs.length - 1];
        if (last && last.w === p.w && last.h === p.h) last.bitmaps.push(toBitmap(p));
        else jobs.push({ w: p.w, h: p.h, wIn, hIn, bitmaps: [toBitmap(p)] });
      }
      return Buffer.concat(jobs.map((j) =>
        buildTspl(j.bitmaps, { wIn: j.wIn, hIn: j.hIn, density, speed, gapMm, copies })));
    }

    const labelW = Math.round(label.wIn * DPI);
    const labelH = Math.round(label.hIn * DPI);
    const bitmaps = [];
    for (let i = 0; i < pages.length; i++) {
      let page = orient(pages[i], labelW, labelH);
      // Bigger than the label (beyond rounding)? Draw that page again, smaller.
      const scale = Math.min(labelW / page.w, labelH / page.h);
      if (scale < 0.99) {
        const again = await renderPages(pdfPath, dir, `s${i + 1}`, DPI * scale, i + 1);
        if (again.length) page = orient(again[0], labelW, labelH);
      }
      bitmaps.push(toBitmap(page, labelW, labelH));
    }
    return buildTspl(bitmaps, { wIn: label.wIn, hIn: label.hIn, density, speed, gapMm, copies });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
