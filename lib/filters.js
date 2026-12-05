// Tradability filter for the movers tables and insight rules.
//
// The CoinGecko "solana-ecosystem" category mixes real Solana-native
// market movers with (a) dollar-pegged assets — stablecoins and tokenised
// treasury / yield funds whose price is a NAV, not a market signal — and
// (b) wrapped / pegged copies of other chains' assets (wrapped BTC etc.),
// whose moves are just BTC's move wearing a Solana address. Both classes
// pollute the gainers/losers tables (wrapped BTC filled the whole top
// losers board on 2026-12-04; stablecoins "led" the gainers at +0.1% on a
// day everything real fell) and falsify claims like "largest move in the
// Solana ecosystem". They are excluded from the tables and from every
// insight rule. Classification is deterministic: explicit id lists first,
// then id/symbol/name patterns, then a price-band catch-all for pegged
// assets. Liquid staking tokens (jitoSOL, jupSOL, bnSOL…) are excluded
// too: their price is SOL's price with a small premium, so in the tables
// they read as SOL repeated — near-duplicates, not separate movers.
//
// WORDING RULE (audit, 2026-12-04): nothing on the page may call these
// coins "Solana-native". The list is CoinGecko's "Solana Ecosystem"
// CATEGORY — it includes bridged / multi-chain coins (WLFI, Starknet,
// Injective, PancakeSwap, PAX Gold). UI and insight text must say
// "coins in CoinGecko's Solana Ecosystem category" or "Solana Ecosystem
// coins", never "Solana-native coins".
'use strict';

const STABLE_IDS = new Set([
  'tether', 'usd-coin', 'dai', 'frax', 'trueusd', 'paypal-usd',
  'first-digital-usd', 'euro-coin', 'hashnote-usyc', 'usx', 'ousg',
  'ethena-usde', 'ethena-staked-usde', 'global-dollar', 'open-usd',
  'ondo-us-dollar-yield', 'usd1-wlfi', 'usds', 'usdgo',
  'blackrock-usd-institutional-digital-liquidity-fund',
  'superstate-short-duration-us-government-securities-fund-ustb',
  'janus-henderson-anemoy-aaa-clo-fund',
  // Yield / RWA tokens whose price is an accruing NAV, not a market price
  // (caught sitting at the top of the gainers board at +0.0–0.1% on a
  // broad sell-off day).
  'onyc', 'hastra-prime',
]);

const WRAPPED_IDS = new Set([
  'wrapped-bitcoin', 'coinbase-wrapped-btc', 'ignition-fbtc',
  'solv-btc', 'lombard-staked-btc', 'wrapped-solana',
]);

const WRAPPED_SYMBOLS = new Set(['wbtc', 'cbbtc', 'fbtc', 'solvbtc', 'lbtc']);

// Liquid staking tokens: price tracks SOL 1:1 (plus a small premium).
const LST_IDS = new Set(['marinade-staked-sol', 'solayer-staked-sol', 'sanctum-staked-sol']);
const LST_SYMBOLS = new Set(['jitosol', 'jupsol', 'bnsol', 'msol', 'dsol', 'ssol']);

// Gold-pegged tokens: price is the gold price wearing a Solana address —
// same reasoning as stablecoins (owner audit, 2026-12-05: PAX Gold sat in
// the top gainers on a broad sell-off day purely because gold was flat).
const GOLD_IDS = new Set(['pax-gold', 'tether-gold']);
const GOLD_SYMBOLS = new Set(['paxg', 'xaut']);

function classifyCoin(c) {
  if (!c) return null;
  const id = String(c.id || '').toLowerCase();
  const symbol = String(c.symbol || '').toLowerCase();
  const name = String(c.name || '').toLowerCase();
  if (WRAPPED_IDS.has(id) || WRAPPED_SYMBOLS.has(symbol) || id.includes('wrapped') || name.includes('wrapped')) {
    return 'wrapped';
  }
  if (LST_IDS.has(id) || LST_SYMBOLS.has(symbol) || id.includes('staked-sol')) {
    return 'lst';
  }
  if (GOLD_IDS.has(id) || GOLD_SYMBOLS.has(symbol)) {
    return 'gold';
  }
  if (STABLE_IDS.has(id) || id.includes('usd') || symbol.includes('usd')) {
    return 'stable';
  }
  // Price-band catch-all for pegged assets not in the lists: hugs $1 and
  // barely moves. Real coins can visit $1, but they do not sit within
  // ±3 cents moving less than half a percent a day for long.
  const p = c.current_price;
  const chg = c.price_change_percentage_24h;
  if (typeof p === 'number' && typeof chg === 'number' && p >= 0.97 && p <= 1.03 && Math.abs(chg) <= 0.5) {
    return 'stable';
  }
  return null;
}

const isTradable = (c) => classifyCoin(c) === null;

module.exports = { classifyCoin, isTradable };
