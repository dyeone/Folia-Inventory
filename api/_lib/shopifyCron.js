import { createHash, timingSafeEqual } from 'node:crypto';
import { supabase } from './supabase.js';
import { shopifyConfig, reconcileShopify } from './shopify.js';

export function requireShopifyCron(req) {
  const secret = process.env.CRON_SECRET;
  if (typeof secret !== 'string' || Buffer.byteLength(secret) < 32) {
    throw Object.assign(new Error('Scheduled sync authentication is not configured'), { status: 503 });
  }
  const actual = typeof req.headers?.authorization === 'string' ? req.headers.authorization : '';
  const digest = (s) => createHash('sha256').update(s).digest();
  if (!timingSafeEqual(digest(actual), digest(`Bearer ${secret}`))) {
    throw Object.assign(new Error('Unauthorized'), { status: 401 });
  }
}

// Inventory rows are the durable retry source: a busy/crashed immediate sync
// leaves the mismatch for this scheduled pass. No new products, stock increases,
// customer reads, or order imports run here. Normal user-triggered sync still
// pulls orders first and performs the full listing reconciliation.
export async function runShopifyStockCron({ budgetMs = 45000, now = Date.now } = {}) {
  const started = now();
  const { data, error } = await supabase.from('brands').select('id').order('id');
  if (error) throw new Error('Could not load scheduled sync brands');
  const brands = (data || []).map((b) => b.id).filter((id) => shopifyConfig(id));
  // Rotate the first brand so a slow store cannot indefinitely starve another.
  const offset = brands.length ? Math.floor(started / 60000) % brands.length : 0;
  const ordered = [...brands.slice(offset), ...brands.slice(0, offset)];
  const results = [];
  for (const brandId of ordered) {
    const remaining = budgetMs - (now() - started);
    if (remaining < 1000) break;
    try {
      const result = await reconcileShopify(brandId, {
        stockOnly: true, budgetMs: Math.min(20000, remaining), user: { displayName: 'shopify-scheduled-sync' },
      });
      results.push({ brandId, busy: !!result.busy, processed: result.processed || 0,
        remaining: result.remaining ?? null, errors: result.errors?.length || 0 });
    } catch {
      // Keep other stores moving. The next invocation retries the same DB rows.
      results.push({ brandId, failed: true });
    }
  }
  return { checked: results.length, pendingBrands: brands.length - results.length, results };
}
