// Tradability filter for the movers tables and insight rules.
//
// The CoinGecko "solana-ecosystem" category mixes genuine market movers
// with (a) dollar-pegged assets (stablecoins and tokenised treasury /
// yield funds, whose price is a peg or a NAV, not a market signal) and
// (b) wrapped copies of other chains' assets (wrapped BTC etc.), whose
// moves are just the original asset's move. Both classes would pollute
// the gainers/losers tables and falsify claims like "largest move in the
// category", so they are excluded from the tables and from every insight
// rule. Classification is deterministic: explicit id lists first, then
// id/symbol/name patterns, then a price-band catch-all for pegged assets.
// Liquid staking tokens (jitoSOL, jupSOL, bnSOL…) are excluded too: their
// price is SOL's price with a small premium, so in the tables they read
// as SOL repeated, not as separate movers.
//
// Wording: the list is CoinGecko's "Solana Ecosystem" CATEGORY, which
// includes bridged and multi-chain coins (WLFI, Starknet, Injective,
// PancakeSwap). User-facing text therefore names the category ("coins in
// CoinGecko's Solana Ecosystem category") instead of calling the coins
// Solana-native.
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
// LP tokens sit in the same group: JLP's price is the Jupiter Perps
// pool's asset basket, not an independent market signal.
const LST_IDS = new Set(['marinade-staked-sol', 'solayer-staked-sol', 'sanctum-staked-sol', 'jupiter-perps-lp']);
const LST_SYMBOLS = new Set(['jitosol', 'jupsol', 'bnsol', 'msol', 'dsol', 'ssol', 'jlp']);

// Gold-pegged tokens: their price is the gold price, not a Solana market
// signal. Same reasoning as stablecoins.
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
