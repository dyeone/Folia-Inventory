// Acclimation scan rule, shared by the bench scanner (items action=acclimate)
// and its tests. Plants and TCs both go into acclimation — the bench uses it
// to gather a list of plants (Acclimation tab, XLS export) as well as to grow
// out potted TCs. Only a TC gets the profit-rate bump: a potted TC is sold
// later as a grown plant at a higher margin; a plant keeps its price.

export const ACCLIMATE_FROM = new Set(['available', 'listed']);

// Should this item's profit rate be raised to `rate`? Only TCs, and only ever
// up — a higher rate already on the item wins.
export function acclimationBump(item, rate) {
  if (item?.type !== 'tc') return null;
  const current = parseFloat(item.profitRate);
  return !Number.isFinite(current) || current < rate ? rate : null;
}

// What scanning `item` into acclimation does: { patch } to apply, or
// { error, already? } when it can't go in.
export function acclimateScan(item, rate) {
  if (item.status === 'acclimated') return { error: 'already in acclimation', already: true };
  if (!ACCLIMATE_FROM.has(item.status)) return { error: `is ${item.status}` };
  const patch = { status: 'acclimated' };
  const bump = acclimationBump(item, rate);
  if (bump != null) patch.profitRate = bump;
  return { patch };
}
