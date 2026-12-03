import { useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Download } from 'lucide-react';
import { PrintControls, AutoPrintOverlay } from './PrintControls.jsx';
import { useAutoBridgePrint, printChunked } from './useBridgePrint.js';
// The PDF builder + label display helpers live in itemLabelPdf.js (like
// boxLabelPdf.js) so non-component code — the packer's burrito-wrap reprint —
// can share them without this component file exporting non-components.
import {
  buildItemLabelPdf, brandTag, realSku, lotStr, codeStr, labelLayout, topLine, labelTitle, weekTag,
  qrDataUrl, QR_SIZE_LOT, QR_SIZE_FULL, QR_SIZE_CODE, CODE_DIV, codeFontPt,
} from './itemLabelPdf.js';

function Label({ item, tag, sellerName, week, prefer }) {
  const sku = realSku(item);
  // Consignment plants print the seller's name alongside the brand tag so the
  // bench knows whose plant it is (the SKU carries the seller code too).
  const top = topLine(item, tag, sellerName, prefer);

  // QR, not CODE128 — same swap as the PDF builder (see itemLabelPdf.js):
  // a barcode squeezed into the 2"×1" label was too fine to print/scan.
  // Rendered through the shared qrDataUrl into an <img> so preview and PDF
  // can't drift — and because qrcode's own toCanvas stomps the target's
  // CSS size (sets style.width to the pixel count), blowing up the layout.
  const qrSrc = useMemo(
    () => (sku ? qrDataUrl(document.createElement('canvas'), sku) : null),
    [sku],
  );

  const lot = lotStr(item);
  const layout = labelLayout(item, prefer);
  const code = codeStr(item);
  // The big left mark of the lineup layout.
  const big = layout === 'lot' ? lot : '';
  const titleLine = labelTitle(item);
  // The PDF prints the whole name: smaller when long, on two lines when
  // longer still. The preview mirrors that in CSS — a long title drops a
  // size and may take two lines.
  const longTitle = titleLine.length > (big ? 22 : 34);

  // Sized to a standard 2" x 1" thermal label. This is both the on-screen
  // preview and the printed size. When the plant has a lineup number, it fills
  // the left; the name/SKU/QR stack on the right. Known acceptable drift:
  // this preview fits the title via CSS in the app font, while the PDF fits
  // by canvas/vector measure — the size step or wrap point can differ by a
  // character or two. Geometry and the QR itself are shared, so nothing
  // scannable can drift.
  return (
    <div className="thebae-label bg-white border border-gray-300"
         style={{ width: '2in', height: '1in', padding: '0.06in', boxSizing: 'border-box' }}>
      {layout === 'code' ? (
        <div className="flex items-stretch h-full w-full">
          <div className="flex flex-col items-center justify-center border-r border-gray-300 min-w-0" style={{ width: `${CODE_DIV - 0.06}in`, paddingRight: '0.04in' }}>
            <span className="font-bold text-black leading-none" style={{ fontSize: `${codeFontPt(code)}pt`, fontFamily: 'Helvetica, Arial, sans-serif' }}>{code}</span>
            <div className={`${titleLine.length > 30 ? 'text-[6pt]' : 'text-[7pt]'} leading-tight text-gray-700 line-clamp-2 break-words w-full text-center`} style={{ marginTop: '0.05in' }}>{titleLine}</div>
          </div>
          <div className="flex-1 min-w-0 flex flex-col items-center justify-between text-center pl-1">
            {top ? <div className="text-[6pt] font-bold text-black leading-none truncate w-full">{top}</div> : <div />}
            {/* Courier, shrunk to the column like the PDF's fitFontPt (0.6 em a character). */}
            <div className="font-bold text-black leading-none whitespace-nowrap"
                 style={{ fontFamily: 'Courier New, Courier, monospace', fontSize: `${Math.min(9, (0.6 * 72) / (Math.max(1, sku.length) * 0.6))}pt` }}>{sku}</div>
            {qrSrc && <img src={qrSrc} alt="" style={{ width: `${QR_SIZE_CODE}in`, height: `${QR_SIZE_CODE}in` }} />}
          </div>
        </div>
      ) : big ? (
        <div className="flex items-stretch h-full w-full">
          <div className="flex flex-col items-center justify-center pr-1 border-r border-gray-300" style={{ width: '0.78in' }}>
            <span className="font-extrabold text-black leading-none"
                  style={{ fontSize: big.length >= 4 ? '30pt' : big.length === 3 ? '38pt' : '46pt' }}>{big}</span>
            {week && (
              <span className="font-bold text-black leading-none"
                    style={{ fontSize: '8pt', marginTop: '0.02in', padding: '0.02in 0.05in', border: '0.012in solid #000', borderRadius: '0.03in' }}>
                {week}
              </span>
            )}
          </div>
          <div className="flex-1 min-w-0 flex flex-col items-center justify-between text-center pl-1">
            {top && <div className="text-[6pt] font-bold text-black leading-none truncate w-full">{top}</div>}
            <div className={`${longTitle ? 'text-[6pt]' : 'text-[7pt]'} leading-tight text-gray-700 line-clamp-2 break-words w-full`}>{titleLine}</div>
            <div className="font-mono font-bold text-gray-900 leading-none" style={{ fontSize: '10.5pt' }}>{sku}</div>
            {qrSrc && <img src={qrSrc} alt="" style={{ width: `${QR_SIZE_LOT}in`, height: `${QR_SIZE_LOT}in` }} />}
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-center justify-between text-center h-full w-full">
          {top && <div className="text-[6pt] font-bold text-black leading-none">{top}</div>}
          <div className={`${longTitle ? 'text-[6.5pt]' : 'text-[8pt]'} leading-tight text-gray-700 line-clamp-2 break-words w-full`}>{titleLine}</div>
          <div className="font-mono font-bold text-gray-900 tracking-wider leading-none" style={{ fontSize: '14pt' }}>{sku}</div>
          {qrSrc && <img src={qrSrc} alt="" style={{ width: `${QR_SIZE_FULL}in`, height: `${QR_SIZE_FULL}in` }} />}
        </div>
      )}
    </div>
  );
}

// prefer: 'code' — tags printed from the For Sale tab put the plant's code
// first even when it also has a lineup number (itemLabelPdf labelLayout).
export function LabelSheet({ items, sellers, sales, onClose, showToast, prefer = 'lot' }) {
  // Resolve sellerId → name once so both the preview and the PDF can print the
  // seller on consignment labels. Empty for Folia / any non-consignment batch.
  const sellerNameById = useMemo(
    () => new Map((sellers || []).map(s => [s.id, s.name])),
    [sellers],
  );
  // saleId → sale, for the "WK N" chip under lineup numbers (week comes from
  // the sale's date). Optional — without it the chip falls back to soldAt /
  // the print date.
  const saleById = useMemo(
    () => new Map((sales || []).map(s => [s.id, s])),
    [sales],
  );
  const buildLabelPdf = (its) => buildItemLabelPdf(its, sellerNameById, saleById, { prefer });

  // Print directly on open when the printer's ready — skip the preview grid.
  // Only when the bridge is offline (or the direct print fails) do we fall back
  // to showing the preview below so the operator can browser-print. Large
  // batches are split into per-job chunks so they fit under the request cap.
  // media: force 2"×1" so the printer uses the label size, not its CUPS default
  // (the iDPRT defaults to 4×6, which is why prints came out 4×6).
  const printDirect = (printViaBridge) =>
    printChunked({ items, buildPdf: buildLabelPdf, role: 'label', media: 'Custom.2x1in', printViaBridge });
  const auto = useAutoBridgePrint({ printDirect, onClose, showToast });

  const handleDownloadPdf = () => {
    const pdf = buildLabelPdf(items);
    const stamp = new Date().toISOString().slice(0, 10);
    pdf.save(`${document.documentElement.getAttribute('data-brand') || 'bae-gin'}-labels-${stamp}.pdf`);
  };

  // Browser-print fallback (used when the bridge is offline or errors): open
  // the PDF in a new tab with the print dialog already triggered. Sidesteps
  // browser CSS print quirks and matches the downloaded PDF exactly.
  const printInBrowser = (pdf) => {
    pdf.autoPrint();
    const url = pdf.output('bloburl');
    const win = window.open(url, '_blank');
    if (!win) {
      // Pop-up blocked — fall back to the browser's own print dialog on the
      // on-screen preview.
      window.print();
    }
  };

  // Auto-printing (or still checking the printer): show a minimal overlay
  // instead of the preview grid. The grid only renders in the 'preview' phase.
  if (auto.phase !== 'preview') {
    return createPortal(
      <AutoPrintOverlay
        label={auto.phase === 'checking'
          ? 'Connecting to printer…'
          : `Printing ${items.length} ${items.length === 1 ? 'label' : 'labels'}…`}
        onCancel={onClose}
      />,
      document.body,
    );
  }

  // Render through a portal so this becomes a direct child of <body>.
  // That lets the @media print rules reliably hide everything except the
  // sheet itself — otherwise the React root (also a body child) contains the
  // sheet and gets hidden along with it.
  return createPortal(
    <div className="fixed inset-0 z-50 bg-gray-100 overflow-auto thebae-label-sheet">
      <div className="thebae-no-print sticky top-0 bg-white border-b border-gray-200 px-4 py-3 flex items-center gap-2">
        <h2 className="text-base font-semibold text-gray-900">
          Labels <span className="text-gray-400 font-normal">· {items.length} {items.length === 1 ? 'item' : 'items'} · 2″ × 1″</span>
        </h2>
        {auto.error && <span className="text-xs text-red-600 truncate max-w-[20rem]" title={auto.error}>{auto.error}</span>}
        <div className="ml-auto flex gap-2">
          <button onClick={onClose} className="px-3 py-1.5 text-sm rounded-lg hover:bg-gray-200 text-gray-700">
            Close
          </button>
          <PrintControls printDirect={printDirect} buildPdf={() => buildLabelPdf(items)} onBrowserPrint={printInBrowser} />
          <button
            onClick={handleDownloadPdf}
            className="flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white"
          >
            <Download className="w-4 h-4" /> Download PDF
          </button>
        </div>
      </div>
      <div className="p-4 flex flex-wrap gap-2 justify-center thebae-label-grid">
        {items.map(item => (
          <Label
            key={item.id}
            item={item}
            tag={brandTag()}
            sellerName={item.sellerId ? sellerNameById.get(item.sellerId) : null}
            week={weekTag(item, saleById)}
            prefer={prefer}
          />
        ))}
      </div>
      <style>{`
        @media print {
          .thebae-no-print { display: none !important; }
          body > *:not(.thebae-label-sheet) { display: none !important; }
          .thebae-label-sheet {
            position: static !important;
            overflow: visible !important;
            background: white !important;
            padding: 0 !important;
          }
          .thebae-label-grid {
            display: block !important;
            gap: 0 !important;
            padding: 0 !important;
          }
          .thebae-label {
            width: 2in !important;
            height: 1in !important;
            margin: 0 !important;
            border: none !important;
            page-break-after: always !important;
            break-after: page !important;
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }
          .thebae-label:last-child {
            page-break-after: auto !important;
            break-after: auto !important;
          }
          @page { size: 2in 1in; margin: 0; }
        }
      `}</style>
    </div>,
    document.body
  );
}
