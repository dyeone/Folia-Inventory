import { useState } from 'react';
import { Thermometer, Snowflake, Loader2, Copy, RotateCcw } from 'lucide-react';
import { api } from '../api.js';
import { scanRecipientHeat, heatFlagsFresh, HOT_AT_F, COLD_BELOW_F } from './heatCheck.js';
import { copyText } from './labelPdf.js';

const THRESHOLD_F = HOT_AT_F;
// The cold list can be most of the Ready tab in winter — show the coldest
// few and fold the rest behind "Show all".
const COLD_PREVIEW = 10;

// 'YYYY-MM-DD' as a LOCAL calendar day (the repo-wide convention — new
// Date('YYYY-MM-DD') reads UTC midnight, which shifts a day in US zones).
function dayLabel(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || '');
  if (!m) return '';
  return new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString(undefined, { weekday: 'short' });
}

// One recipient: temperature chip, copyable name / @username, place, the
// day it peaks (or bottoms out), and its box codes.
function RecipientRow({ r, temp, tempClass, tempTitle, dayText, border, hover, showToast }) {
  return (
    <div className={`bg-white rounded-lg border ${border} px-2.5 py-2 flex items-center gap-2 text-sm`}>
      <span
        className={`shrink-0 min-w-[3.2rem] text-center font-extrabold tabular-nums px-1.5 py-0.5 rounded-md text-white ${tempClass}`}
        title={tempTitle}
      >
        {temp}°F
      </span>
      <div className="flex-1 min-w-0">
        <button
          type="button"
          onClick={() => copyText(r.buyer, showToast, 'name')}
          title={`Copy name: ${r.buyer}`}
          className={`max-w-full font-semibold text-gray-900 truncate ${hover} flex items-center gap-1`}
        >
          <span className="truncate">{r.buyer}</span>
          <Copy className="w-3 h-3 text-gray-400 shrink-0" />
        </button>
        <div className="text-xs text-gray-500 truncate">
          {r.buyerUsername && (
            <button
              type="button"
              onClick={() => copyText(r.buyerUsername, showToast, 'username')}
              title={`Copy username: ${r.buyerUsername}`}
              className={hover}
            >
              @{r.buyerUsername}
            </button>
          )}
          {r.buyerUsername ? ' · ' : ''}{r.place} {r.zip}
          {dayText ? ` · ${dayText}` : ''}
          {' · '}{r.boxCodes.join(', ')}
        </div>
      </div>
    </div>
  );
}

// Shipping-tab weather check: scan every Ready recipient's 5-day forecast.
//   Hot  — highs at or above 90°F: names/usernames copyable so the desk can
//          message them about delaying or accepting the heat risk.
//   Cold — lows below 50°F: those boxes need a heat pack + insulation; box
//          codes copyable for the packers.
// Weather comes from key-less client-side APIs (see heatCheck.js); both
// verdicts are published to the packers (set-heat-flags), which badge the
// boxes "insulate" / "heat pack".
export function HeatCheckPanel({ boxes, showToast }) {
  const [phase, setPhase] = useState('idle'); // idle | running | done
  const [result, setResult] = useState(null);
  const [checkedAt, setCheckedAt] = useState(null);

  const [flagged, setFlagged] = useState(null); // packer flags published? true | false | null
  const [showAllCold, setShowAllCold] = useState(false);

  const run = async () => {
    if (phase === 'running') return;
    setPhase('running');
    setFlagged(null);
    setShowAllCold(false);
    try {
      const r = await scanRecipientHeat(boxes, THRESHOLD_F);
      setResult(r);
      setCheckedAt(new Date());
      setPhase('done');
      // Publish the verdict for the packer devices (they badge hot boxes
      // "extra insulation" via the box-notes poll). An EMPTY map publishes
      // too — a re-check that found nothing hot must clear stale flags.
      const byBox = {};
      for (const h of r.hot) for (const id of h.boxIds || []) byBox[id] = h.maxTemp;
      const coldByBox = {};
      for (const c of r.cold) for (const id of c.boxIds || []) coldByBox[id] = c.minTemp;
      // A recipient that merely FAILED to check (rate-limited zip, failed
      // forecast chunk) must not lose a still-fresh flag from the previous
      // scan — the wholesale replace would silently unflag a hot/cold box.
      try {
        const failedIds = new Set(r.failed.flatMap(f => f.boxIds || []));
        if (failedIds.size) {
          const prev = await api.getBoxNotesWithMeta();
          if (prev.heat && heatFlagsFresh(prev.heat.checkedAt)) {
            for (const [id, t] of Object.entries(prev.heat.byBox || {})) {
              if (failedIds.has(id) && byBox[id] == null) byBox[id] = t;
            }
            for (const [id, t] of Object.entries(prev.heat.coldByBox || {})) {
              if (failedIds.has(id) && coldByBox[id] == null && byBox[id] == null) coldByBox[id] = t;
            }
          }
        }
      } catch { /* carry-over is best-effort */ }
      try {
        await api.setHeatFlags(byBox, coldByBox);
        setFlagged(true);
      } catch {
        setFlagged(false);
        showToast?.('Checked, but couldn’t send the flags to the packers — re-check to retry');
      }
    } catch (e) {
      showToast?.(`Heat check failed: ${e.message || 'network error'}`);
      setPhase(result ? 'done' : 'idle');
    }
  };

  const copyAll = (field, label) => {
    const list = (result?.hot || []).map(h => h[field]).filter(Boolean);
    if (!list.length) { showToast?.(`No ${label} to copy`); return; }
    copyText(list.join('\n'), showToast, `${list.length} ${label}`);
  };
  const copyColdCodes = () => {
    const list = (result?.cold || []).flatMap(c => c.boxCodes).filter(Boolean);
    if (!list.length) { showToast?.('No box codes to copy'); return; }
    copyText(list.join('\n'), showToast, `${list.length} box ${list.length === 1 ? 'code' : 'codes'}`);
  };

  const hot = result?.hot || [];
  const cold = result?.cold || [];
  const coldShown = showAllCold ? cold : cold.slice(0, COLD_PREVIEW);

  return (
    <div className="rounded-xl border border-orange-200 bg-orange-50/60 px-3.5 py-2.5">
      <div className="flex items-center gap-2 flex-wrap">
        <Thermometer className="w-4 h-4 text-orange-600 shrink-0" />
        <span className="text-sm font-semibold text-gray-800">Weather check</span>
        <span className="text-xs text-gray-500">
          {phase === 'done' && result
            ? `${result.checked} recipients checked for the next 5 days · ${hot.length} hit ${THRESHOLD_F}°F+ · ${cold.length} drop below ${COLD_BELOW_F}°F${result.failed.length ? ` · ${result.failed.length} unchecked` : ''}${flagged === true ? ' · packer flags sent ✓' : flagged === false ? ' · packer flags NOT sent' : ''} · ${checkedAt?.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
            : `forecast the next 5 days for every Ready recipient (${boxes.length} ${boxes.length === 1 ? 'box' : 'boxes'})`}
        </span>
        <button
          type="button"
          onClick={run}
          disabled={phase === 'running' || boxes.length === 0}
          className="ml-auto text-xs font-medium px-2.5 py-1.5 rounded-md border border-orange-300 text-orange-700 bg-white hover:bg-orange-100 active:bg-orange-200 disabled:opacity-50 flex items-center gap-1"
        >
          {phase === 'running'
            ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Checking…</>
            : phase === 'done'
              ? <><RotateCcw className="w-3.5 h-3.5" /> Re-check</>
              : <><Thermometer className="w-3.5 h-3.5" /> Check weather</>}
        </button>
      </div>

      {phase === 'done' && result && (
        hot.length === 0 && cold.length === 0 ? (
          <div className="mt-2 text-sm text-emerald-700 font-medium">
            No recipients above {THRESHOLD_F}°F or below {COLD_BELOW_F}°F in the next 5 days — clear to ship. 🌤
          </div>
        ) : (
          <>
            {hot.length > 0 && (
              <div className="mt-2.5">
                <div className="flex items-center gap-2 flex-wrap mb-2">
                  <span className="text-sm font-semibold text-orange-800">
                    {hot.length} {hot.length === 1 ? 'recipient hits' : 'recipients hit'} {THRESHOLD_F}°F or more
                  </span>
                  <button
                    type="button"
                    onClick={() => copyAll('buyer', 'names')}
                    className="text-xs font-medium px-2 py-1 rounded-md border border-gray-300 text-gray-600 bg-white hover:bg-gray-50 flex items-center gap-1"
                  >
                    <Copy className="w-3 h-3" /> Copy all names
                  </button>
                  <button
                    type="button"
                    onClick={() => copyAll('buyerUsername', 'usernames')}
                    className="text-xs font-medium px-2 py-1 rounded-md border border-gray-300 text-gray-600 bg-white hover:bg-gray-50 flex items-center gap-1"
                  >
                    <Copy className="w-3 h-3" /> Copy all @usernames
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
                  {hot.map(h => (
                    <RecipientRow
                      key={`${h.buyerUsername || h.buyer}|${h.zip}`}
                      r={h}
                      temp={h.maxTemp}
                      tempClass={h.maxTemp >= 100 ? 'bg-red-700' : h.maxTemp >= 95 ? 'bg-red-500' : 'bg-orange-500'}
                      tempTitle={`5-day high${h.peakDay ? ` on ${h.peakDay}` : ''}`}
                      dayText={h.peakDay ? `peaks ${dayLabel(h.peakDay)}` : ''}
                      border="border-orange-200"
                      hover="hover:text-orange-700"
                      showToast={showToast}
                    />
                  ))}
                </div>
              </div>
            )}

            {cold.length > 0 && (
              <div className="mt-2.5 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-2">
                <div className="flex items-center gap-2 flex-wrap mb-2">
                  <span className="flex items-start gap-1.5 text-sm font-semibold text-sky-900">
                    <Snowflake className="w-4 h-4 mt-0.5 text-sky-600 shrink-0" />
                    <span>{cold.length} {cold.length === 1 ? 'recipient drops' : 'recipients drop'} below {COLD_BELOW_F}°F — add a heat pack + insulation</span>
                  </span>
                  <button
                    type="button"
                    onClick={copyColdCodes}
                    className="text-xs font-medium px-2 py-1 rounded-md border border-gray-300 text-gray-600 bg-white hover:bg-gray-50 flex items-center gap-1"
                  >
                    <Copy className="w-3 h-3" /> Copy box codes
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
                  {coldShown.map(c => (
                    <RecipientRow
                      key={`${c.buyerUsername || c.buyer}|${c.zip}`}
                      r={c}
                      temp={c.minTemp}
                      tempClass={c.minTemp <= 32 ? 'bg-indigo-700' : c.minTemp < 40 ? 'bg-sky-700' : 'bg-sky-500'}
                      tempTitle={`5-day low${c.lowDay ? ` on ${c.lowDay}` : ''}`}
                      dayText={c.lowDay ? `low ${dayLabel(c.lowDay)}` : ''}
                      border="border-sky-200"
                      hover="hover:text-sky-700"
                      showToast={showToast}
                    />
                  ))}
                </div>
                {cold.length > COLD_PREVIEW && (
                  <button
                    type="button"
                    onClick={() => setShowAllCold(v => !v)}
                    className="mt-1.5 text-xs font-medium text-sky-700 hover:text-sky-900"
                  >
                    {showAllCold ? 'Show fewer' : `Show all ${cold.length}`}
                  </button>
                )}
              </div>
            )}
          </>
        )
      )}

      {phase === 'done' && result && result.failed.length > 0 && (
        <div className="mt-1.5 text-xs text-gray-500">
          Couldn’t check: {result.failed.map(f => `${f.buyer}${f.zip ? ` (${f.zip})` : ' (no zip)'}`).join(', ')}
        </div>
      )}
    </div>
  );
}
