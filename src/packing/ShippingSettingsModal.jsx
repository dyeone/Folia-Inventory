import { useEffect, useState } from 'react';
import { X, Save, Truck, MapPin, Package, AlertCircle, FlaskConical, Ruler, Plus, Trash2, GripVertical, Printer } from 'lucide-react';
import { api } from '../api.js';

// Stable id for a new box-size preset. crypto.randomUUID is available in
// every browser this app targets; the fallback keeps dev/test from throwing.
function newId() {
  try { return crypto.randomUUID(); } catch { return `bs_${Math.random().toString(36).slice(2)}`; }
}

// Edits the id='shipping' row of app_settings. Holds:
//   - shipFrom: the warehouse address that ShipStation prints as "From"
//   - defaults: per-carrier serviceCode + packageCode + weightOz + dims
//   - testMode: when true, every label call passes testLabel:true (no charge)
//
// All admin-gated. Ship-from is required before any label can be bought,
// so the BuyLabelModal links here when fields are missing.

const EMPTY = {
  shipFrom: {
    name: '', company: '', street1: '', street2: '',
    city: '', state: '', zip: '', country: 'US', phone: '',
  },
  carriers: {
    usps: {
      carrierCode: 'stamps_com',
      serviceCode: 'usps_priority_mail',
      packageCode: 'package',
      confirmation: 'delivery',
    },
    ups: {
      carrierCode: 'ups_walleted',
      serviceCode: 'ups_2nd_day_air_saver',
      packageCode: 'package',
      confirmation: 'delivery',
    },
  },
  defaultPackage: { weightOz: 32, length: 12, width: 9, height: 6 },
  // Reusable packaging presets the operator picks from per box. Each:
  // { id, name, length, width, height, weightOz? }. weightOz is just a
  // suggested default — actual weight is set per box.
  boxSizes: [],
  testMode: true,
};

// "Labels print only at the printer station" lives in its own row
// (app_settings 'print_routing'), read by /api/bridge on every bridge poll; the
// station's last check-in is 'print_station'. See api/_lib/printRouting.js.
const ROUTING_ID = 'print_routing';
const STATION_ID = 'print_station';
// The station checks in about every 30 s while it runs.
const STATION_FRESH_MS = 2 * 60_000;

// "just now" / "3 min ago" / "2 h ago" for the station's last check-in.
function agoText(ms) {
  const min = Math.floor(ms / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  return h < 48 ? `${h} h ago` : `${Math.floor(h / 24)} days ago`;
}

export function ShippingSettingsModal({ onClose, onSaved }) {
  const [data, setData] = useState(EMPTY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  // Drag-to-reorder state for the box-size list. draggingId is the row
  // being dragged (drives the dimmed style); dragHandleId gates which row
  // is `draggable` so a drag only starts from the grip — never from inside
  // one of the text inputs. Native HTML5 DnD, matching PhotoGallery.
  const [draggingId, setDraggingId] = useState(null);
  const [dragHandleId, setDragHandleId] = useState(null);
  // Printer-station switch: what's saved, what's toggled here, and whether the
  // station is checking in (null = never seen). routing stays null if it
  // couldn't load, so Save never overwrites a value it didn't read.
  const [routing, setRouting] = useState(null); // { saved, value } | null
  const [station, setStation] = useState({ up: false, ago: null });

  useEffect(() => {
    (async () => {
      // Fetched alongside the shipping row; a failure only hides the switch.
      const printerRows = Promise.all([
        api.getSettings(ROUTING_ID).catch(() => null),
        api.getSettings(STATION_ID).catch(() => null),
      ]);
      try {
        const row = await api.getSettings('shipping');
        setData({ ...EMPTY, ...(row?.data || {}),
          shipFrom: { ...EMPTY.shipFrom, ...(row?.data?.shipFrom || {}) },
          carriers: {
            usps: { ...EMPTY.carriers.usps, ...(row?.data?.carriers?.usps || {}) },
            ups: { ...EMPTY.carriers.ups, ...(row?.data?.carriers?.ups || {}) },
          },
          defaultPackage: { ...EMPTY.defaultPackage, ...(row?.data?.defaultPackage || {}) },
          boxSizes: Array.isArray(row?.data?.boxSizes) ? row.data.boxSizes : [],
        });
      } catch (e) {
        setErr(e.message || 'Failed to load settings');
      }
      const [routingRow, stationRow] = await printerRows;
      if (routingRow) {
        const on = routingRow.data?.stationOnly === true;
        setRouting({ saved: on, value: on });
      }
      const seen = Date.parse(stationRow?.data?.lastSeen || '');
      const age = Number.isNaN(seen) ? null : Math.max(0, Date.now() - seen);
      setStation({ up: age != null && age < STATION_FRESH_MS, ago: age == null ? null : agoText(age) });
      setLoading(false);
    })();
  }, []);

  const setShipFrom = (patch) => setData(d => ({ ...d, shipFrom: { ...d.shipFrom, ...patch } }));
  const setCarrier = (carrier, patch) =>
    setData(d => ({ ...d, carriers: { ...d.carriers, [carrier]: { ...d.carriers[carrier], ...patch } } }));
  const setPkg = (patch) => setData(d => ({ ...d, defaultPackage: { ...d.defaultPackage, ...patch } }));
  const addBoxSize = () => setData(d => ({
    ...d,
    boxSizes: [...(d.boxSizes || []), { id: newId(), name: '', length: '', width: '', height: '', weightOz: '' }],
  }));
  const updateBoxSize = (id, patch) => setData(d => ({
    ...d,
    boxSizes: (d.boxSizes || []).map(b => (b.id === id ? { ...b, ...patch } : b)),
  }));
  const removeBoxSize = (id) => setData(d => ({
    ...d,
    boxSizes: (d.boxSizes || []).filter(b => b.id !== id),
  }));
  // Move the currently-dragged row so it lands at the drop target's slot.
  // The persisted array order is the order the shipping tab's per-box size
  // picker lists presets in, so reordering here re-sorts that dropdown.
  const moveBoxSize = (dropTargetId) => {
    if (!draggingId || draggingId === dropTargetId) return;
    setData(d => {
      const list = [...(d.boxSizes || [])];
      const fromIdx = list.findIndex(b => b.id === draggingId);
      const toIdx = list.findIndex(b => b.id === dropTargetId);
      if (fromIdx < 0 || toIdx < 0) return d;
      const [moved] = list.splice(fromIdx, 1);
      list.splice(toIdx, 0, moved);
      return { ...d, boxSizes: list };
    });
  };

  const validShipFrom = ['name', 'street1', 'city', 'state', 'zip', 'country']
    .every(k => data.shipFrom?.[k]?.trim());

  const handleSave = async () => {
    setErr('');
    setSaving(true);
    try {
      // Drop incomplete rows and coerce numeric strings before persisting.
      const boxSizes = (data.boxSizes || [])
        .map(b => ({
          id: b.id || newId(),
          name: (b.name || '').trim(),
          length: parseFloat(b.length) || 0,
          width: parseFloat(b.width) || 0,
          height: parseFloat(b.height) || 0,
          weightOz: b.weightOz === '' || b.weightOz == null ? null : (parseFloat(b.weightOz) || 0),
        }))
        .filter(b => b.name && b.length > 0 && b.width > 0 && b.height > 0);
      await api.putSettings('shipping', { ...data, boxSizes });
      if (routing && routing.value !== routing.saved) {
        await api.putSettings(ROUTING_ID, { stationOnly: routing.value });
      }
      onSaved?.();
      onClose();
    } catch (e) {
      setErr(e.message || 'Save failed');
    }
    setSaving(false);
  };

  return (
    <div className="fixed inset-0 z-40 bg-black/40 flex items-stretch sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div className="bg-white w-full max-w-3xl h-full sm:h-[92vh] sm:rounded-2xl flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="border-b border-gray-200 px-4 sm:px-5 py-3 sm:py-4 flex items-center justify-between flex-shrink-0">
          <h3 className="font-semibold text-gray-900 text-base sm:text-lg flex items-center gap-2">
            <Truck className="w-5 h-5 text-emerald-600" /> Shipping Settings
          </h3>
          <button onClick={onClose} className="p-2 -mr-1 text-gray-500 hover:bg-gray-100 rounded-lg" aria-label="Close">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-6">
          {loading ? (
            <div className="text-sm text-gray-500 text-center py-12">Loading…</div>
          ) : (
            <>
              {/* Test mode toggle — surfaces at the top so it's obvious */}
              <div className={`rounded-xl border p-3 flex items-start gap-3 ${
                data.testMode ? 'bg-amber-50 border-amber-200' : 'bg-emerald-50 border-emerald-200'
              }`}>
                <FlaskConical className={`w-5 h-5 mt-0.5 ${data.testMode ? 'text-amber-600' : 'text-emerald-600'}`} />
                <div className="flex-1">
                  <div className="font-medium text-sm text-gray-900">
                    {data.testMode ? 'Test mode is ON' : 'LIVE mode — labels will be charged'}
                  </div>
                  <div className="text-xs text-gray-600 mt-0.5">
                    {data.testMode
                      ? 'ShipStation returns a placeholder label and your account is not charged.'
                      : 'Every "Buy label" purchase deducts from your ShipStation balance.'}
                  </div>
                </div>
                <label className="inline-flex items-center cursor-pointer flex-shrink-0">
                  <input
                    type="checkbox"
                    checked={data.testMode}
                    onChange={(e) => setData(d => ({ ...d, testMode: e.target.checked }))}
                    className="sr-only peer"
                  />
                  <div className="w-10 h-5 bg-gray-300 peer-checked:bg-amber-500 rounded-full relative transition">
                    <div className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full transition ${data.testMode ? 'translate-x-5' : ''}`} />
                  </div>
                </label>
              </div>

              {routing && (
                <StationOnlySwitch
                  on={routing.value}
                  station={station}
                  onChange={(value) => setRouting(r => ({ ...r, value }))}
                />
              )}

              <Section icon={MapPin} title="Ship-from address" subtitle="Printed as the From on every label">
                <div className="grid sm:grid-cols-2 gap-3">
                  <Field label="Name" value={data.shipFrom.name} onChange={(v) => setShipFrom({ name: v })} required />
                  <Field label="Company" value={data.shipFrom.company} onChange={(v) => setShipFrom({ company: v })} />
                  <Field label="Street 1" value={data.shipFrom.street1} onChange={(v) => setShipFrom({ street1: v })} required className="sm:col-span-2" />
                  <Field label="Street 2" value={data.shipFrom.street2} onChange={(v) => setShipFrom({ street2: v })} className="sm:col-span-2" />
                  <Field label="City" value={data.shipFrom.city} onChange={(v) => setShipFrom({ city: v })} required />
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="State" value={data.shipFrom.state} onChange={(v) => setShipFrom({ state: v.toUpperCase() })} required maxLength={2} />
                    <Field label="ZIP" value={data.shipFrom.zip} onChange={(v) => setShipFrom({ zip: v })} required />
                  </div>
                  <Field label="Country" value={data.shipFrom.country} onChange={(v) => setShipFrom({ country: v.toUpperCase() })} required maxLength={2} />
                  <Field label="Phone" value={data.shipFrom.phone} onChange={(v) => setShipFrom({ phone: v })} placeholder="Required by some carriers" />
                </div>
                {!validShipFrom && (
                  <div className="flex items-start gap-2 mt-3 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded p-2">
                    <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                    Required fields missing — labels can't be purchased until this is filled in.
                  </div>
                )}
              </Section>

              <Section icon={Package} title="Default package" subtitle="Pre-fills the weight + dimensions on every label; override per-box.">
                <div className="grid grid-cols-4 gap-3">
                  <Field label="Weight (oz)" type="number" value={data.defaultPackage.weightOz} onChange={(v) => setPkg({ weightOz: parseFloat(v) || 0 })} />
                  <Field label="Length (in)" type="number" value={data.defaultPackage.length} onChange={(v) => setPkg({ length: parseFloat(v) || 0 })} />
                  <Field label="Width (in)" type="number" value={data.defaultPackage.width} onChange={(v) => setPkg({ width: parseFloat(v) || 0 })} />
                  <Field label="Height (in)" type="number" value={data.defaultPackage.height} onChange={(v) => setPkg({ height: parseFloat(v) || 0 })} />
                </div>
              </Section>

              <Section icon={Ruler} title="Box sizes" subtitle="The presets you pick from per box when comparing rates. Drag the handle to reorder; that's the order they're listed in per box. Add every box you actually ship in.">
                <div className="space-y-2">
                  {(data.boxSizes || []).length === 0 && (
                    <div className="text-xs text-gray-500 italic py-1">No box sizes yet — add the ones you ship in below.</div>
                  )}
                  {(data.boxSizes || []).map((b) => (
                    <div
                      key={b.id}
                      draggable={dragHandleId === b.id}
                      onDragStart={() => setDraggingId(b.id)}
                      onDragEnd={() => { setDraggingId(null); setDragHandleId(null); }}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => moveBoxSize(b.id)}
                      className={`flex items-end gap-2 bg-gray-50 border border-gray-200 rounded-lg p-2 ${draggingId === b.id ? 'opacity-50' : ''}`}
                    >
                      <button
                        type="button"
                        onMouseDown={() => setDragHandleId(b.id)}
                        onMouseUp={() => setDragHandleId(null)}
                        className="p-1.5 mb-0.5 -ml-0.5 text-gray-400 hover:text-gray-600 cursor-grab active:cursor-grabbing flex-shrink-0"
                        aria-label="Drag to reorder"
                        title="Drag to reorder"
                      >
                        <GripVertical className="w-4 h-4" />
                      </button>
                      <label className="flex-1 min-w-0">
                        <div className="text-[11px] font-medium text-gray-600 mb-1">Name</div>
                        <input
                          value={b.name ?? ''}
                          onChange={(e) => updateBoxSize(b.id, { name: e.target.value })}
                          placeholder="e.g. Small mailer"
                          className="w-full px-2 py-1.5 border border-gray-300 rounded text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                      </label>
                      {[['length', 'L'], ['width', 'W'], ['height', 'H']].map(([k, lbl]) => (
                        <label key={k} className="w-14 flex-shrink-0">
                          <div className="text-[11px] font-medium text-gray-600 mb-1">{lbl} (in)</div>
                          <input
                            type="number"
                            value={b[k] ?? ''}
                            onChange={(e) => updateBoxSize(b.id, { [k]: e.target.value })}
                            className="w-full px-2 py-1.5 border border-gray-300 rounded text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                          />
                        </label>
                      ))}
                      <label className="w-20 flex-shrink-0">
                        <div className="text-[11px] font-medium text-gray-600 mb-1">Wt (oz)</div>
                        <input
                          type="number"
                          value={b.weightOz ?? ''}
                          onChange={(e) => updateBoxSize(b.id, { weightOz: e.target.value })}
                          placeholder="opt"
                          className="w-full px-2 py-1.5 border border-gray-300 rounded text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => removeBoxSize(b.id)}
                        className="p-1.5 mb-0.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded flex-shrink-0"
                        aria-label="Remove box size"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={addBoxSize}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-emerald-700 hover:bg-emerald-50 border border-emerald-200 rounded-lg"
                  >
                    <Plus className="w-4 h-4" /> Add box size
                  </button>
                </div>
              </Section>

              <Section icon={Truck} title="USPS defaults">
                <div className="grid sm:grid-cols-2 gap-3">
                  <Field label="Carrier code" value={data.carriers.usps.carrierCode} onChange={(v) => setCarrier('usps', { carrierCode: v })} />
                  <Field label="Service code" value={data.carriers.usps.serviceCode} onChange={(v) => setCarrier('usps', { serviceCode: v })} />
                  <Field label="Package code" value={data.carriers.usps.packageCode} onChange={(v) => setCarrier('usps', { packageCode: v })} />
                  <Field label="Confirmation" value={data.carriers.usps.confirmation} onChange={(v) => setCarrier('usps', { confirmation: v })} />
                </div>
              </Section>

              <Section icon={Truck} title="UPS defaults">
                <div className="grid sm:grid-cols-2 gap-3">
                  <Field label="Carrier code" value={data.carriers.ups.carrierCode} onChange={(v) => setCarrier('ups', { carrierCode: v })} />
                  <Field label="Service code" value={data.carriers.ups.serviceCode} onChange={(v) => setCarrier('ups', { serviceCode: v })} />
                  <Field label="Package code" value={data.carriers.ups.packageCode} onChange={(v) => setCarrier('ups', { packageCode: v })} />
                  <Field label="Confirmation" value={data.carriers.ups.confirmation} onChange={(v) => setCarrier('ups', { confirmation: v })} />
                </div>
              </Section>

              {err && (
                <div className="flex items-start gap-2 bg-red-50 text-red-700 text-sm px-3 py-2 rounded-lg">
                  <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" /> {err}
                </div>
              )}
            </>
          )}
        </div>

        <div className="border-t border-gray-200 px-4 sm:px-5 py-3 flex justify-end gap-2 flex-shrink-0 bg-white">
          <button onClick={onClose} className="px-5 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-100 rounded-lg">Cancel</button>
          <button
            onClick={handleSave}
            disabled={saving || loading}
            className="px-5 py-2.5 text-sm font-medium bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-300 text-white rounded-lg flex items-center gap-1.5"
          >
            <Save className="w-4 h-4" /> {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}

// Labels print only at the printer station (the Raspberry Pi). Off, a Mac whose
// bridge is set to Printer or Everything can take a label too — and print it on
// a printer nobody is standing at. Turning it on needs the station checking in,
// or every label would wait with nowhere to print.
function StationOnlySwitch({ on, station, onChange }) {
  const blocked = !on && !station.up;
  const seen = station.ago ? `checked in ${station.ago}` : 'has never checked in';
  return (
    <Section icon={Printer} title="Label printers">
      <button
        type="button"
        onClick={() => !blocked && onChange(!on)}
        disabled={blocked}
        aria-pressed={on}
        className={`w-full text-left rounded-xl border p-3 flex items-start gap-3 transition ${
          on ? 'bg-emerald-50 border-emerald-200' : 'bg-white border-gray-200 hover:border-gray-300'
        } disabled:opacity-60 disabled:cursor-not-allowed`}
      >
        <span className="flex-1 min-w-0">
          <span className="block font-medium text-sm text-gray-900">
            {on ? 'Labels print only at the printer station' : 'Any printing bridge can print labels'}
          </span>
          <span className="block text-xs text-gray-600 mt-0.5">
            {on
              ? 'Every label goes to the Raspberry Pi printer station. Macs never get one, whatever their bridge is set to.'
              : 'A Mac whose bridge is set to Printer or Everything can take a label too, and print it on its own printer.'}
          </span>
          <span className={`block text-xs mt-1.5 ${station.up ? 'text-emerald-700' : 'text-amber-700'}`}>
            {station.up
              ? `Printer station ${seen}.`
              : on
                ? `The printer station ${seen}, so labels are waiting for it. Turn this off to let a Mac print them.`
                : `The printer station ${seen}. Turn it on before switching this on, or every label would wait.`}
          </span>
        </span>
        <span className={`shrink-0 mt-0.5 w-10 h-5 rounded-full relative transition ${on ? 'bg-emerald-500' : 'bg-gray-300'}`}>
          <span className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full transition ${on ? 'translate-x-5' : ''}`} />
        </span>
      </button>
    </Section>
  );
}

function Section({ icon: Icon, title, subtitle, children }) {
  return (
    <section className="space-y-2">
      <div>
        <h4 className="font-medium text-gray-900 flex items-center gap-2 text-sm">
          {Icon && <Icon className="w-4 h-4 text-gray-500" />} {title}
        </h4>
        {subtitle && <p className="text-xs text-gray-500 mt-0.5">{subtitle}</p>}
      </div>
      {children}
    </section>
  );
}

function Field({ label, value, onChange, type = 'text', required, placeholder, maxLength, className = '' }) {
  return (
    <label className={`block ${className}`}>
      <div className="text-xs font-medium text-gray-700 mb-1">
        {label} {required && <span className="text-red-500">*</span>}
      </div>
      <input
        type={type}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        maxLength={maxLength}
        className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
      />
    </label>
  );
}
