// Which bridge jobs a bridge may claim on /next.
//
// Every bridge shares one token and one queue, so the server decides who gets
// what from what the bridge says about itself:
//   role 'printer'          → only print jobs
//   role 'all'              → everything (a single Mac with phone + printers)
//   'palmstreet' / anything
//   else / absent           → only non-print (phone) jobs
//
// "Labels print only at the printer station" (admin switch, Shipping settings,
// app_settings id 'print_routing' → { stationOnly: true }) narrows that: print
// jobs then go ONLY to a bridge that says it is the printer station
// (station=1 on /next, sent by the Raspberry Pi). Any other bridge loses its
// print jobs whatever its role, so a Mac left on "Printer" or "Everything"
// can't take labels to printers nobody is standing at.

export const PRINT_ROUTING_ID = 'print_routing';
// The station's last check-in, so the admin switch can show whether it's up.
export const PRINT_STATION_ID = 'print_station';

// 'all' | 'print' | 'nonprint' | 'none' (claims nothing at all).
export function claimScope({ role, station = false, stationOnly = false } = {}) {
  const r = String(role || '').toLowerCase().trim();
  const scope = r === 'printer' ? 'print' : r === 'all' ? 'all' : 'nonprint';
  if (!stationOnly || station) return scope;
  if (scope === 'print') return 'none';      // a printer-only Mac: nothing it may take
  if (scope === 'all') return 'nonprint';    // keeps its phone jobs, loses the labels
  return scope;
}

// Narrow a bridge_jobs query to a scope. 'none' never reaches here — /next
// doesn't query at all for it.
export function applyScope(query, scope) {
  if (scope === 'print') return query.eq('action', 'print');
  if (scope === 'all') return query;
  return query.neq('action', 'print');
}

// station=1 / true / yes on the /next query string.
export function isStationParam(value) {
  return ['1', 'true', 'yes'].includes(String(value ?? '').toLowerCase().trim());
}

// Read the switch from an app_settings row's data. Anything but an explicit
// true is off, so a missing row keeps today's behaviour.
export function stationOnlyFrom(data) {
  return data?.stationOnly === true;
}
