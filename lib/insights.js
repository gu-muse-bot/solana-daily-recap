// Rule-based insight engine — deterministic, no hand-writing, no LLM.
// Input: raw CoinGecko data. Output: ranked insights, each carrying its
// numbers as evidence so the same input always produces the same recap.
// A rule only fires when its data exists; missing data drops the insight.
'use strict';

const fmtPct = (n) => (n >= 0 ? '+' : '') + n.toFixed(1) + '%';
// Money display (product call, 2026-12-04): compact from $75K up with one
// decimal ($87.3K, $152.1K, $8.66B); below that, comma-grouped whole
// dollars ($50,083) — never raw cents like $87342.28.
const fmtUsd = (n) => {
  const a = Math.abs(n);
  if (a >= 1e12) return '$' + (n / 1e12).toFixed(2) + 'T';
  if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
  if (a >= 75_000) return '$' + (n / 1e3).toFixed(1) + 'K';
  if (a >= 1_000) return '$' + Math.round(n).toLocaleString('en-US');
  return '$' + n.toFixed(2);
};
// Coin prices keep their precision under $1 (e.g. $0.01043102) and get
// comma grouping above it.
const fmtPrice = (n) => (n >= 1 ? '$' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 }) : '$' + n);

function score(coin) {
  // |24h move| weighted by log volume: big moves on real volume win.
  const vol = Math.log10(Math.max(coin.total_volume || 1, 1));
  return Math.abs(coin.price_change_percentage_24h || 0) * vol;
}

function buildInsights(data) {
  const insights = [];
  const coins = (data.markets || []).filter((c) => c && typeof c.price_change_percentage_24h === 'number');
  if (!coins.length) return insights;

  // Rule 0 — market-wide context. On a day the whole crypto market moves
  // hard, a Solana-only recap that never says so reads as if Solana fell
  // (or rallied) alone. CoinGecko /global already carries the total
  // market-cap 24h change; fire when |change| >= 3% and lead with it.
  // CONTRADICTION GUARD (audit, 2026-12-04): if the market sells off but
  // Solana Ecosystem breadth is UP (or the mirror image), leading with
  // "market selling off" and ending with "a broad rally" reads as two
  // insights arguing with each other. In that case the two rules merge
  // into ONE resilience/lagging insight and neither fires separately.
  const g = data.global || null;
  const mcapChg = g && typeof g.market_cap_change_percentage_24h_usd === 'number' ? g.market_cap_change_percentage_24h_usd : null;
  const upCount = coins.filter((c) => c.price_change_percentage_24h > 0).length;
  const breadthRatio = upCount / coins.length;
  let contextMerged = false;
  if (mcapChg !== null && Math.abs(mcapChg) >= 3) {
    const down = mcapChg < 0;
    const totalCap = fmtUsd(g.total_market_cap && g.total_market_cap.usd || 0);
    if ((down && breadthRatio >= 0.6) || (!down && breadthRatio <= 0.4)) {
      contextMerged = true;
      insights.push(down ? {
        type: 'market_context_resilience',
        title: 'Solana is holding up while the market sells off',
        text: `Total crypto market cap is ${fmtPct(mcapChg)} in 24h to ${totalCap}, yet ${upCount} of ${coins.length} coins in CoinGecko's Solana Ecosystem category are up (${Math.round(breadthRatio * 100)}%). Solana is holding up while the market sells off.`,
        evidence: { market_cap_change_24h: mcapChg, up_count: upCount, total_count: coins.length, breadth: breadthRatio },
      } : {
        type: 'market_context_lagging',
        title: 'Solana is sitting out a market-wide rally',
        text: `Total crypto market cap is ${fmtPct(mcapChg)} in 24h to ${totalCap}, but only ${upCount} of ${coins.length} coins in CoinGecko's Solana Ecosystem category are up (${Math.round(breadthRatio * 100)}%). The rally is passing Solana by — for now.`,
        evidence: { market_cap_change_24h: mcapChg, up_count: upCount, total_count: coins.length, breadth: breadthRatio },
      });
    } else {
      insights.push({
        type: 'market_context',
        title: down ? 'The whole market is selling off' : 'The whole market is rallying',
        text: `Total crypto market cap is ${fmtPct(mcapChg)} in 24h to ${totalCap} — this is a market-wide move, not a Solana-only story. Read today's Solana numbers against that tape.`,
        evidence: { market_cap_change_24h: mcapChg, total_market_cap_usd: g.total_market_cap && g.total_market_cap.usd || null },
      });
    }
  }

  const sorted = [...coins].sort((a, b) => score(b) - score(a));
  const topGainer = [...coins].sort((a, b) => b.price_change_percentage_24h - a.price_change_percentage_24h)[0];
  const topLoser = [...coins].sort((a, b) => a.price_change_percentage_24h - b.price_change_percentage_24h)[0];
  const sol = coins.find((c) => c.id === 'solana');

  // Rule 1 — biggest mover (gainer or loser, whichever scores higher).
  const mover = Math.abs(topGainer.price_change_percentage_24h) >= Math.abs(topLoser.price_change_percentage_24h) ? topGainer : topLoser;
  insights.push({
    type: mover.price_change_percentage_24h >= 0 ? 'biggest_gainer' : 'biggest_loser',
    title: mover.price_change_percentage_24h >= 0 ? 'Mover of the day' : 'Sharpest drop of the day',
    text: `${mover.symbol.toUpperCase()} moved ${fmtPct(mover.price_change_percentage_24h)} in 24h to ${fmtPrice(mover.current_price)}, on ${fmtUsd(mover.total_volume)} of volume — the largest move in CoinGecko's Solana Ecosystem category today.`,
    evidence: { coin: mover.id, change_24h: mover.price_change_percentage_24h, price: mover.current_price, volume_24h: mover.total_volume },
  });

  // Rule 2 — volume spike without a matching price move (accumulation / distribution signal).
  // Uses the REAL plan metric: today's 24h volume vs the coin's own 7-day
  // daily-volume average, precomputed in api/recap.js from /market_chart and
  // passed in as data.vol7d[coinId] = { vol24, avg7, ratio }. A coin with no
  // vol7d entry (chart fetch failed) simply cannot fire this rule.
  // Stablecoins are excluded by price band, not by name.
  const isStable = (c) => c.current_price >= 0.99 && c.current_price <= 1.01 && Math.abs(c.price_change_percentage_24h) < 0.5;
  const vol7d = data.vol7d || {};
  const volSpike = [...coins]
    .filter((c) => !isStable(c))
    .filter((c) => Math.abs(c.price_change_percentage_24h) < 3 && vol7d[c.id] && vol7d[c.id].ratio > 1.5)
    .sort((a, b) => vol7d[b.id].ratio - vol7d[a.id].ratio)[0];
  if (volSpike) {
    const v = vol7d[volSpike.id];
    insights.push({
      type: 'volume_spike_flat_price',
      title: 'Volume is moving before price',
      text: `${volSpike.symbol.toUpperCase()} traded ${fmtUsd(v.vol24)} in 24h — ${v.ratio.toFixed(1)}x its 7-day average of ${fmtUsd(v.avg7)} — while its price barely moved (${fmtPct(volSpike.price_change_percentage_24h)}). Volume leading price is worth watching tomorrow.`,
      evidence: { coin: volSpike.id, change_24h: volSpike.price_change_percentage_24h, volume_24h: v.vol24, volume_avg_7d: v.avg7, volume_ratio: v.ratio },
    });
  }

  // Rule 3 — SOL itself vs the ecosystem (market leader check).
  if (sol) {
    const avg = coins.reduce((s, c) => s + c.price_change_percentage_24h, 0) / coins.length;
    const lead = sol.price_change_percentage_24h - avg;
    insights.push({
      type: 'sol_vs_ecosystem',
      title: lead >= 0 ? 'SOL is leading its own ecosystem' : 'SOL is lagging its own ecosystem',
      text: `SOL is ${fmtPct(sol.price_change_percentage_24h)} in 24h, ${Math.abs(lead).toFixed(1)} points ${lead >= 0 ? 'above' : 'below'} the Solana ecosystem average of ${fmtPct(avg)}. ${lead >= 0 ? (sol.price_change_percentage_24h >= 0 ? 'The move is led by SOL itself.' : 'SOL is holding up better than the tokens built on it.') : 'The action is in ecosystem tokens, not in SOL.'}`,
      evidence: { coin: 'solana', change_24h: sol.price_change_percentage_24h, ecosystem_avg_24h: avg },
    });
  }

  // Rule 4 — trending pool surge (on-chain, GeckoTerminal). Only pools
  // with real size count: a "hottest pool" doing $87K a day is noise next
  // to pools doing millions, so pools under $1M of 24h volume are skipped
  // (api/recap.js also filters the displayed list the same way).
  const pools = (data.pools || []).filter((p) => Number(p.attributes && p.attributes.volume_usd && p.attributes.volume_usd.h24) >= 1e6);
  if (pools.length) {
    const hot = pools[0];
    const rawChg = hot.attributes && hot.attributes.price_change_percentage && hot.attributes.price_change_percentage.h24;
    const chg = rawChg != null ? Number(rawChg) : NaN; // GeckoTerminal returns h24 as a string
    if (Number.isFinite(chg)) {
      insights.push({
        type: 'trending_pool',
        title: 'Hottest Solana pool right now',
        text: `The trending pool ${hot.attributes.name} is ${fmtPct(chg)} in 24h with ${fmtUsd(Number(hot.attributes.volume_usd && hot.attributes.volume_usd.h24) || 0)} of 24h volume on-chain.`,
        evidence: { pool: hot.attributes.name, change_24h: chg, volume_24h: Number(hot.attributes.volume_usd && hot.attributes.volume_usd.h24) || 0 },
      });
    }
  }

  // Rule 5 — breadth: how many ecosystem coins are up vs down. Skipped
  // when Rule 0 already merged breadth into the context insight.
  if (!contextMerged) {
    const up = upCount;
    const breadth = breadthRatio;
    insights.push({
      type: 'market_breadth',
      title: breadth >= 0.6 ? 'A broad rally, not a one-coin story' : breadth <= 0.4 ? 'A broad sell-off, not a one-coin story' : 'A split market',
      text: `${up} of ${coins.length} tracked coins in CoinGecko's Solana Ecosystem category are up in 24h (${Math.round(breadth * 100)}%). ${breadth >= 0.6 ? 'The rally is broad.' : breadth <= 0.4 ? 'The weakness is broad.' : 'Winners and losers are roughly balanced.'}`,
      evidence: { up_count: up, total_count: coins.length, breadth },
    });
  }

  return insights.slice(0, 6);
}

module.exports = { buildInsights, fmtPct, fmtUsd, fmtPrice };
