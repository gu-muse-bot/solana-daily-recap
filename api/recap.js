// GET /api/recap — the main server route. The CoinGecko key lives in the
// COINGECKO_API_KEY env var on the server and is NEVER sent to the browser.
// Works with a paid Analyst/Pro key (default) or a free Demo key
// (COINGECKO_KEY_TYPE=demo) — every endpoint used here exists on Demo.
// Cache (plan: keep results 1–5 minutes, two layers):
//   1) in-memory per endpoint — pools 60s, markets 120s, global/trending/vol7d 300s;
//   2) on Vercel, the response also carries Cache-Control s-maxage so the edge
//      keeps serving the recap between serverless cold starts.
'use strict';

const { buildInsights } = require('../lib/insights');
const { cgConfig, cgFetch } = require('../lib/coingecko');
const { isTradable } = require('../lib/filters');
const { kvConfig, getSnapshot, putSnapshotIfMissing, summarize } = require('../lib/snapshot');

const TTL = { markets: 120_000, global: 300_000, trending: 300_000, pools: 60_000, vol7d: 300_000, chart: 300_000, ctx: 3_600_000, snap: 300_000 };
const cache = new Map(); // key -> { at, data }

async function cached(key, ttl, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return { data: hit.data, cached: true };
  const data = await fn();
  cache.set(key, { at: Date.now(), data });
  return { data, cached: false };
}

async function geckoTerminalPools() {
  // Public GeckoTerminal endpoint, no key needed.
  const res = await fetch('https://api.geckoterminal.com/api/v2/networks/solana/trending_pools');
  if (!res.ok) return [];
  const json = await res.json();
  return (json.data || []).slice(0, 5);
}

// Daily closes from a market_chart response: the endpoint returns hourly
// points for days=7, so take the newest point of each 24h step back.
function dailyCloses(prices) {
  if (!Array.isArray(prices) || prices.length < 25) return null;
  const closes = [];
  for (let k = 6; k >= 0; k--) {
    const idx = prices.length - 1 - k * 24;
    if (idx < 0) break;
    closes.push({ t: prices[idx][0], close: prices[idx][1] });
  }
  return closes.length >= 2 ? closes : null;
}

// 7-day volume context for Rule 2: for the 5 highest volume/market-cap
// non-stable coins, fetch daily total volumes and compare the last 24h
// against the average of the previous days. Failures drop the coin
// silently. The same responses also yield daily price closes, which the
// 7-day chart below reuses.
async function volumeVs7d(markets, cfg) {
  const isStable = (c) => c.current_price >= 0.99 && c.current_price <= 1.01;
  const candidates = [...markets]
    .filter((c) => !isStable(c) && c.total_volume)
    .sort((a, b) => (b.total_volume / Math.max(b.market_cap, 1)) - (a.total_volume / Math.max(a.market_cap, 1)))
    .slice(0, 5);
  const out = {};
  await Promise.all(candidates.map(async (c) => {
    try {
      const { data } = await cached('vol7d:' + c.id, TTL.vol7d, () =>
        cgFetch(`/coins/${c.id}/market_chart?vs_currency=usd&days=7`, cfg));
      const closes = dailyCloses(data.prices);
      const vols = (data.total_volumes || []).map((v) => v[1]).filter((v) => v > 0);
      if (vols.length >= 3) {
        const vol24 = vols[vols.length - 1];
        const prev = vols.slice(0, -1);
        const avg7 = prev.reduce((s, v) => s + v, 0) / prev.length;
        if (avg7 > 0) out[c.id] = { vol24, avg7, ratio: vol24 / avg7, closes };
      } else if (closes) {
        out[c.id] = { closes };
      }
    } catch { /* no vol7d entry -> Rule 2 cannot fire for this coin */ }
  }));
  return out;
}

module.exports = async (req, res) => {
  const cfg = cgConfig();
  if (!cfg.key) return res.status(500).json({ error: 'COINGECKO_API_KEY is not set. Copy .env.example to .env and add your key (a free Demo key works).' });
  try {
    // Markets are the core of the recap — if they fail, the recap fails.
    const markets = await cached('markets', TTL.markets, () =>
      cgFetch('/coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc&per_page=50&page=1&price_change_percentage=24h,7d', cfg));
    // Global + trending are supporting sections — fail soft to null/[].
    const [global, trending, pools] = await Promise.all([
      cached('global', TTL.global, () => cgFetch('/global', cfg)).then((r) => r.data).catch(() => null),
      cached('trending', TTL.trending, () => cgFetch('/search/trending', cfg)).then((r) => r.data).catch(() => null),
      cached('pools', TTL.pools, geckoTerminalPools).then((r) => r.data).catch(() => []),
    ]);
    // Tradability filter: the ecosystem category includes stablecoins,
    // tokenised treasury funds and wrapped BTC copies. They are not
    // Solana market movers, so the tables and every insight rule run on
    // the tradable subset only (see lib/filters.js).
    const rawMarkets = markets.data || [];
    const tradable = rawMarkets.filter(isTradable);
    const filteredOut = rawMarkets.length - tradable.length;
    // Trending, filtered to Solana: /search/trending is global (all chains),
    // so keep only coins that are in the Solana-ecosystem markets list.
    const solanaIds = new Set(rawMarkets.map((c) => c.id));
    const trendingSolana = ((trending && trending.coins) || [])
      .map((c) => c.item)
      .filter((item) => solanaIds.has(item.id))
      .slice(0, 5);
    // Pools under $1M of 24h volume are noise next to the multi-million
    // pools below them — drop them from the list and from Rule 4 alike.
    const bigPools = (pools || []).filter((p) => Number(p.attributes && p.attributes.volume_usd && p.attributes.volume_usd.h24) >= 1e6);
    const vol7d = await volumeVs7d(tradable, cfg);
    const data = {
      generated_at: new Date().toISOString(),
      key_mode: cfg.mode,
      global: global && global.data ? global.data : null,
      markets: tradable,
      filtered_out: filteredOut,
      trending_solana: trendingSolana,
      pools: bigPools,
      cache: { markets: markets.cached },
    };
    data.insights = buildInsights({ markets: data.markets, pools: data.pools, vol7d, global: data.global });
    const moverIns = data.insights.find((i) => i.type === 'biggest_gainer' || i.type === 'biggest_loser');

    // 7-day mini chart for the featured coin (the day's biggest mover).
    // Reuses the market_chart responses already fetched for volume
    // context; costs one extra call when the mover is not among them.
    data.chart7d = null;
    if (moverIns) {
      const mid = moverIns.evidence.coin;
      let closes = vol7d[mid] && vol7d[mid].closes;
      if (!closes) {
        try {
          const { data: chart } = await cached('chart7d:' + mid, TTL.chart, () =>
            cgFetch(`/coins/${mid}/market_chart?vs_currency=usd&days=7`, cfg));
          closes = dailyCloses(chart.prices);
        } catch { closes = null; }
      }
      if (closes) {
        const mc = tradable.find((c) => c.id === mid);
        data.chart7d = { coin: mid, symbol: mc ? mc.symbol.toUpperCase() : mid, closes };
      }
    }

    // Coin Insights context (paid plans only: /insights does not exist
    // for Demo keys). For the mover and for SOL, take the newest item,
    // and only when it was posted within the last 48 hours; older
    // context is dropped, never shown stale.
    data.coin_context = [];
    if (cfg.mode === 'pro') {
      const want = [];
      if (moverIns) want.push(moverIns.evidence.coin);
      if (!want.includes('solana')) want.push('solana');
      const from = new Date(Date.now() - 3 * 86400_000).toISOString().slice(0, 10);
      for (const id of want.slice(0, 2)) {
        try {
          const { data: items } = await cached('cgctx:' + id, TTL.ctx, () =>
            cgFetch(`/insights?coin_id=${encodeURIComponent(id)}&per_page=3&from=${from}`, cfg));
          const fresh = (Array.isArray(items) ? items : []).filter((it) =>
            it && it.posted_at && Date.now() - new Date(it.posted_at).getTime() <= 48 * 3600_000);
          if (fresh.length) {
            const it = fresh[0];
            const twoSentences = String(it.description || '').split(/(?<=[.!?])\s+/).slice(0, 2).join(' ');
            data.coin_context.push({ coin: id, title: it.title, text: twoSentences, posted_at: it.posted_at });
          }
        } catch { /* context is optional; absence hides the block */ }
      }
    }

    // Day-over-day: yesterday's snapshot for the page, plus an
    // opportunistic write of today's (only if missing, so it can never
    // overwrite the cron's record). Both no-op when KV is not
    // configured, and neither can break the recap.
    data.yesterday = null;
    if (kvConfig()) {
      try {
        const y = await cached('snap:yesterday', TTL.snap, () => getSnapshot(new Date(Date.now() - 86400_000)));
        data.yesterday = y.data;
      } catch { data.yesterday = null; }
      try { await putSnapshotIfMissing(new Date(), summarize(data)); } catch { /* best-effort */ }
    }

    res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=240');
    res.setHeader('Content-Type', 'application/json');
    return res.status(200).json(data);
  } catch (err) {
    return res.status(502).json({ error: 'Upstream CoinGecko request failed', detail: String(err.message || err) });
  }
};
