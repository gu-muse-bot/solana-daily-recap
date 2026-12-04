// CoinGecko access in two modes, chosen by COINGECKO_KEY_TYPE:
//   pro  (default) — Analyst/Pro key: base pro-api.coingecko.com, header x-cg-pro-api-key.
//                    All endpoints work, including /onchain/* (paid-only).
//   demo           — free Demo key:  base api.coingecko.com,     header x-cg-demo-api-key.
//                    /global, /coins/markets, /search/trending and /coins/{id}/market_chart
//                    all work on Demo. /onchain/* does NOT — callers must degrade, not crash.
// A judge with only a free Demo key can therefore run the whole recap; only
// wallet USD pricing is labelled "needs a paid key" in that mode.
'use strict';

function cgConfig() {
  const mode = (process.env.COINGECKO_KEY_TYPE || 'pro').toLowerCase() === 'demo' ? 'demo' : 'pro';
  return {
    mode,
    isPro: mode === 'pro',
    base: mode === 'pro' ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3',
    header: mode === 'pro' ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key',
    key: process.env.COINGECKO_API_KEY || '',
  };
}

async function cgFetch(path, cfg) {
  // Hard timeout: a stalled connection must fail the call, never hang the
  // whole recap (seen once in a local Demo-mode test: one socket stalled
  // for 90s while every endpoint answered curl in <1s).
  const res = await fetch(cfg.base + path, { headers: { [cfg.header]: cfg.key, accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`CoinGecko ${path} -> ${res.status}`);
  return res.json();
}

module.exports = { cgConfig, cgFetch };
