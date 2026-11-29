import { requireShopifyCron, runShopifyStockCron } from './_lib/shopifyCron.js';

// This endpoint has independent server-to-server authentication. It deliberately
// does not use the browser-session wrapper or accept user/brand query parameters.
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    requireShopifyCron(req);
    return res.status(200).json({ ok: true, ...await runShopifyStockCron() });
  } catch (e) {
    const status = e?.status || 500;
    if (status === 500) console.error('[shopify scheduled sync] failed');
    return res.status(status).json({ error: status === 500 ? 'Scheduled sync failed' : e.message });
  }
}
