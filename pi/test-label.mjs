#!/usr/bin/env node
// Print a test label through the same path the bridge uses: PDF → TSPL
// (mac-app/bridge/tspl.js) → raw CUPS queue.
//
//   node test-label.mjs <queue> <4x6|2x1> [density 0–15]

import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir, hostname } from 'node:os';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const { pdfToTspl } = await import(resolve(here, '../mac-app/bridge/tspl.js'));

const [queue, size = '4x6', densityArg] = process.argv.slice(2);
if (!queue || !['4x6', '2x1'].includes(size)) {
  console.error('usage: node test-label.mjs <queue> <4x6|2x1> [density 0-15]');
  process.exit(2);
}
const density = /^\d{1,2}$/.test(densityArg || '') && Number(densityArg) <= 15 ? Number(densityArg) : undefined;

const pdfText = (s) => s.replace(/[\\()]/g, (c) => `\\${c}`);

// A one-page PDF with a border, a few lines of Helvetica and a dark bar (shows
// whether the darkness is right).
function testPdf(wPt, hPt, lines) {
  const ops = ['2 w', `4 4 ${wPt - 8} ${hPt - 8} re S`];
  for (const { size: fs, x, y, text } of lines) {
    ops.push(`BT /F1 ${fs} Tf ${x} ${y} Td (${pdfText(text)}) Tj ET`);
  }
  ops.push(`${wPt * 0.55} ${hPt * 0.08} ${wPt * 0.38} ${Math.max(6, hPt * 0.06)} re f`);
  const stream = ops.join('\n');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wPt} ${hPt}] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>`,
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

const stamp = new Date().toLocaleString('en-US', { dateStyle: 'short', timeStyle: 'short' });
const pdf = size === '4x6'
  ? testPdf(288, 432, [
    { size: 22, x: 20, y: 380, text: 'theBAE TEST LABEL' },
    { size: 14, x: 20, y: 350, text: '4 x 6 shipping printer' },
    { size: 11, x: 20, y: 320, text: `Queue: ${queue}` },
    { size: 11, x: 20, y: 302, text: `Station: ${hostname()}` },
    { size: 11, x: 20, y: 284, text: stamp },
    { size: 11, x: 20, y: 60, text: 'Border should sit just inside the label.' },
  ])
  : testPdf(144, 72, [
    { size: 13, x: 10, y: 46, text: 'theBAE TEST' },
    { size: 8, x: 10, y: 32, text: `2x1 - ${queue}` },
    { size: 7, x: 10, y: 20, text: stamp },
  ]);

const dir = mkdtempSync(join(tmpdir(), 'thebae-test-label-'));
try {
  const pdfPath = join(dir, 'test.pdf');
  writeFileSync(pdfPath, pdf);
  const tsplPath = join(dir, 'test.tspl');
  writeFileSync(tsplPath, await pdfToTspl(pdfPath, { media: `Custom.${size}in`, density }));
  const out = execFileSync('lp', ['-d', queue, '-o', 'raw', '-t', `thebae-test-${size}`, tsplPath], { encoding: 'utf8' });
  console.log(out.trim());
} finally {
  rmSync(dir, { recursive: true, force: true });
}
