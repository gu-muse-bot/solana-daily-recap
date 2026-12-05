// Daily snapshot storage on Vercel KV (Upstash Redis behind a REST API).
// Zero dependencies: plain fetch. When the KV env vars are absent the
// feature is off and every function no-ops, so the recap works unchanged
// without a store (and the page hides the "vs yesterday" block).
'use strict';

function kvConfig() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
  return url && token ? { url: url.replace(/\/$/, ''), token } : null;
}

async function kvCommand(cmd) {
  const cfg = kvConfig();
  if (!cfg) return null;
  const res = await fetch(cfg.url, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + cfg.token, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmd),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error('KV HTTP ' + res.status);
  const json = await res.json();
  return json.result;
}

const dayKey = (date) => 'snapshot:' + date.toISOString().slice(0, 10);

async function getSnapshot(date) {
  try {
    const raw = await kvCommand(['GET', dayKey(date)]);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

// SET NX: writes only when the day has no snapshot yet, so the
// opportunistic write inside /api/recap can never overwrite the cron's
// record (or the other way round).
async function putSnapshotIfMissing(date, snapshot) {
  try {
    const r = await kvCommand(['SET', dayKey(date), JSON.stringify(snapshot), 'NX']);
    return r === 'OK';
  } catch { return false; }
}

// The small summary a snapshot keeps: enough to render "vs yesterday"
// without storing the whole recap.
function summarize(data) {
  const coins = data.markets || [];
  const avg = coins.length ? coins.reduce((s, c) => s + (c.price_change_percentage_24h || 0), 0) / coins.length : null;
  const sol = coins.find((c) => c.id === 'solana');
  const up = coins.filter((c) => c.price_change_percentage_24h > 0).length;
  const mover = (data.insights || []).find((i) => i.type === 'biggest_gainer' || i.type === 'biggest_loser');
  const pool = (data.insights || []).find((i) => i.type === 'trending_pool');
  return {
    date: new Date().toISOString().slice(0, 10),
    generated_at: data.generated_at,
    global_mcap_change_24h: data.global ? data.global.market_cap_change_percentage_24h_usd : null,
    category_avg_24h: avg,
    coin_count: coins.length,
    up_count: up,
    sol_price: sol ? sol.current_price : null,
    sol_change_24h: sol ? sol.price_change_percentage_24h : null,
    top_mover: mover ? { coin: mover.evidence.coin, change_24h: mover.evidence.change_24h } : null,
    top_pool: pool ? { name: pool.evidence.pool, change_24h: pool.evidence.change_24h } : null,
  };
}

module.exports = { kvConfig, getSnapshot, putSnapshotIfMissing, summarize, dayKey };
