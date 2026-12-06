// Frontend: renders /api/recap only. No API key here, ever.
'use strict';

const $ = (id) => document.getElementById(id);
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (n) => (n >= 0 ? '+' : '') + Number(n).toFixed(1) + '%';
// Same money format as the insight engine (lib/insights.js): compact from
// $75K up ($87.3K, $152.1K), comma-grouped whole dollars below ($50,083).
const usd = (n) => {
  const a = Math.abs(n);
  if (a >= 1e12) return '$' + (n / 1e12).toFixed(2) + 'T';
  if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
  if (a >= 75_000) return '$' + (n / 1e3).toFixed(1) + 'K';
  if (a >= 1_000) return '$' + Math.round(n).toLocaleString('en-US');
  return '$' + Number(n).toFixed(2);
};
const price = (n) => '$' + Number(n).toLocaleString('en-US', { maximumFractionDigits: n >= 1 ? 2 : n >= 0.01 ? 4 : 6 });
// Token amounts: 563.95 and 940,800 — never 563.953567918.
const amt = (n) => (n >= 1 ? Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 }) : String(n));

function coinRows(coins, noteRow) {
  return '<tr><th>Coin</th><th class="num">Price</th><th class="num">24h</th><th class="num">Volume</th></tr>' + coins.map((c, i) => {
    const chg = c.price_change_percentage_24h;
    return `<tr><td><span class="rank">${i + 1}</span><span class="coin-name">${esc(c.name)}</span> <span class="coin-sym">${esc(c.symbol.toUpperCase())}</span></td><td class="num">${price(c.current_price)}</td><td class="num"><span class="pill ${chg >= 0 ? 'up' : 'down'}">${pct(chg)}</span></td><td class="num">${usd(c.total_volume)}</td></tr>`;
  }).join('') + (noteRow || '');
}

const INSIGHT_TAGS = {
  market_context: 'Market context',
  market_context_resilience: 'Market context',
  market_context_lagging: 'Market context',
  biggest_gainer: 'Top mover',
  biggest_loser: 'Top mover',
  volume_spike_flat_price: 'Volume spike',
  sol_vs_ecosystem: 'SOL vs ecosystem',
  trending_pool: 'On-chain pools',
  market_breadth: 'Market breadth',
};

function buildThread(d) {
  const lines = ['🧵 Solana Daily Recap, ' + new Date(d.generated_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), ''];
  d.insights.slice(0, 3).forEach((ins, i) => lines.push(`${i + 1}/ ${ins.text}`, ''));
  lines.push('Powered by CoinGecko API · Full recap: ' + location.origin);
  return lines.join('\n');
}

function buildScript(d) {
  const top = d.insights.slice(0, 3);
  const parts = [
    '[0–8s] Hook: Today in Solana, in 60 seconds.',
    ...top.map((ins, i) => `[${8 + i * 16}–${24 + i * 16}s] ${ins.title}: ${ins.text}`),
    '[56–60s] That is today in Solana. Full numbers at the link in bio.',
  ];
  return parts.join('\n');
}

async function load() {
  const res = await fetch('/api/recap');
  if (!res.ok) {
    let msg = 'Recap failed to load — please refresh.';
    try { const e = await res.json(); if (e && e.error) msg = e.error; } catch { /* keep the generic message */ }
    $('insightList').innerHTML = '<p>' + esc(msg) + '</p>';
    return;
  }
  const d = await res.json();
  window.__recapData = d;
  $('generatedAt').innerHTML = 'Generated ' + esc(new Date(d.generated_at).toLocaleString()) + ' · <a href="https://www.coingecko.com/en/api" target="_blank" rel="noopener">Powered by CoinGecko API</a>';
  $('insightList').innerHTML = d.insights.map((ins, i) => {
    // Coin Insights context rides inside the card of the coin it belongs
    // to (the mover, or SOL). It is quoted and labelled, never blended
    // into the rule text.
    const ctx = (d.coin_context || []).find((c) => ins.evidence && c.coin === ins.evidence.coin);
    return `<article class="insight${i === 0 ? ' featured' : ''}"><span class="tag">${esc(INSIGHT_TAGS[ins.type] || 'Insight')}</span><h3>${esc(ins.title)}</h3><p>${esc(ins.text)}</p>${ctx ? `<div class="ctx"><p class="ctx-label">Context: CoinGecko Coin Insights</p><p class="ctx-title">${esc(ctx.title)}</p><p>${esc(ctx.text)}</p></div>` : ''}</article>`;
  }).join('');
  // 7-day mini chart for the featured coin.
  const ch = d.chart7d;
  if (ch && ch.closes && ch.closes.length >= 2) {
    const vals = ch.closes.map((c) => c.close);
    const min = Math.min(...vals), max = Math.max(...vals);
    const W = 640, H = 110, pad = 8;
    const pts = vals.map((v, i) => `${(pad + i * (W - 2 * pad) / (vals.length - 1)).toFixed(1)},${(H - pad - ((v - min) / ((max - min) || 1)) * (H - 2 * pad)).toFixed(1)}`).join(' ');
    const chg7 = vals[0] ? (vals[vals.length - 1] - vals[0]) / vals[0] * 100 : 0;
    $('chartCard').hidden = false;
    $('chartCard').innerHTML = `<div class="block-head"><h3>${esc(ch.symbol)}: last 7 days</h3><span class="block-note ${chg7 >= 0 ? 'up-text' : 'down-text'}">${pct(chg7)} over 7 days</span></div><svg viewBox="0 0 ${W} ${H}" class="chart" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${chg7 >= 0 ? '#14F195' : '#ff6b7a'}" stroke-width="2.5"/></svg><p class="chart-range">Low ${price(min)} · High ${price(max)} · Daily closes, CoinGecko</p>`;
  }
  // Vs yesterday, only when a snapshot exists (KV configured + a day recorded).
  const y = d.yesterday;
  if (y && typeof y.category_avg_24h === 'number') {
    const solNow = (d.markets || []).find((c) => c.id === 'solana');
    const parts = [`Yesterday (${esc(y.date)}): category average ${pct(y.category_avg_24h)}, ${y.up_count} of ${y.coin_count} coins up`];
    if (y.sol_price != null) parts.push(`SOL was ${price(y.sol_price)} at yesterday's snapshot`);
    if (solNow && y.sol_price) parts.push(`SOL price ${pct((solNow.current_price - y.sol_price) / y.sol_price * 100)} since then`);
    $('vsYesterday').hidden = false;
    $('vsYesterday').textContent = parts.join(' · ') + '.';
  }
  const g = d.global || {};
  const mcapChg = typeof g.market_cap_change_percentage_24h_usd === 'number' ? g.market_cap_change_percentage_24h_usd : null;
  $('global').innerHTML =
    `<div class="stat"><p class="label">Total market cap</p><p class="value">${usd(g.total_market_cap && g.total_market_cap.usd || 0)}</p>${mcapChg != null ? `<p class="delta ${mcapChg >= 0 ? 'up-text' : 'down-text'}">${pct(mcapChg)} in 24h</p>` : ''}</div>` +
    `<div class="stat"><p class="label">24h volume</p><p class="value">${usd(g.total_volume && g.total_volume.usd || 0)}</p></div>` +
    `<div class="stat"><p class="label">BTC dominance</p><p class="value">${g.market_cap_percentage && g.market_cap_percentage.btc ? g.market_cap_percentage.btc.toFixed(1) + '%' : '—'}</p></div>`;
  const sorted = [...d.markets].sort((a, b) => b.price_change_percentage_24h - a.price_change_percentage_24h);
  // Honest tables: "Top gainers" lists only coins that are actually up.
  // On a crash day that can be 0–4 coins — showing −16% coins as "gainers"
  // would be a lie the data doesn't support, so the table says so instead.
  const ups = sorted.filter((c) => c.price_change_percentage_24h > 0);
  const downs = sorted.filter((c) => c.price_change_percentage_24h < 0);
  const gainNote = ups.length === 0
    ? '<tr><td colspan="4" class="empty">No tracked coin is up in 24h. The whole category is red today.</td></tr>'
    : ups.length < 5 ? `<tr><td colspan="4" class="empty">Only ${ups.length} of ${sorted.length} tracked coins ${ups.length === 1 ? 'is' : 'are'} up today.</td></tr>` : '';
  const loseNote = downs.length === 0
    ? '<tr><td colspan="4" class="empty">No tracked coin is down in 24h. The whole category is green today.</td></tr>'
    : downs.length < 5 ? `<tr><td colspan="4" class="empty">Only ${downs.length} of ${sorted.length} tracked coins ${downs.length === 1 ? 'is' : 'are'} down today.</td></tr>` : '';
  $('gainers').innerHTML = coinRows(ups.slice(0, 5), gainNote);
  $('losers').innerHTML = coinRows(downs.slice(-5).reverse(), loseNote);
  const sol = d.markets.find((c) => c.id === 'solana');
  if (sol) {
    $('global').innerHTML += `<div class="stat"><p class="label">SOL price</p><p class="value">${price(sol.current_price)}</p><p class="delta ${sol.price_change_percentage_24h >= 0 ? 'up-text' : 'down-text'}">${pct(sol.price_change_percentage_24h)} in 24h</p></div>`;
  }
  $('trending').innerHTML = (d.trending_solana || []).map((t) =>
    `<div class="trend-row"><span class="coin-name">${esc(t.name)}</span> <span class="coin-sym">${esc((t.symbol || '').toUpperCase())}</span><span class="trend-note">, trending in the Solana ecosystem now</span></div>`).join('')
    || '<p class="empty">No Solana-ecosystem coin is in the global trending list right now.</p>';
  $('pools').innerHTML = (d.pools || []).map((p) => {
    const a = p.attributes || {};
    const chg = a.price_change_percentage ? Number(a.price_change_percentage.h24) : null;
    return `<div class="pool-row"><span class="coin-name">${esc(a.name || 'Pool')}</span><span class="pool-meta">${chg != null && isFinite(chg) ? `<span class="pill ${chg >= 0 ? 'up' : 'down'}">${pct(chg)}</span>` : '—'} · ${usd(Number(a.volume_usd && a.volume_usd.h24) || 0)} vol</span></div>`;
  }).join('') || '<p class="empty">No Solana pool cleared $1M in 24h volume in the trending list right now.</p>';
  $('thread').textContent = buildThread(d);
  $('script').textContent = buildScript(d);
  // Copy with feedback in every outcome. Some browsers and webviews block
  // the async clipboard API outright, so fall back to the legacy textarea
  // path, and if even that is blocked, say so on the button instead of
  // failing silently.
  const copyFeedback = (btn, text) => async () => {
    const old = btn.textContent;
    const done = (msg) => { btn.textContent = msg; setTimeout(() => { btn.textContent = old; }, 1800); };
    try { await navigator.clipboard.writeText(text()); done('Copied ✓'); return; } catch { /* fall through */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = text();
      ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      done(ok ? 'Copied ✓' : 'Copy blocked — long-press the text');
    } catch { done('Copy blocked — long-press the text'); }
  };
  $('copyThread').onclick = copyFeedback($('copyThread'), () => $('thread').textContent);
  $('copyScript').onclick = copyFeedback($('copyScript'), () => $('script').textContent);
}

async function showWallet(address) {
  $('walletStatus').textContent = 'Reading wallet ' + address.slice(0, 6) + '…' + address.slice(-4) + ' from Solana…';
  let w;
  try {
    const res = await fetch('/api/wallet', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address }) });
    w = await res.json();
    if (!res.ok || w.error) { $('walletStatus').textContent = w.error || 'Wallet lookup failed — please try again.'; return; }
  } catch (e) {
    $('walletStatus').textContent = 'Wallet lookup failed: ' + (e.message || e);
    return;
  }
  $('walletStatus').textContent = 'Showing wallet ' + address.slice(0, 6) + '…' + address.slice(-4) + ', read live from Solana.';
  $('personal').hidden = false;
  $('personal').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  $('holdings').innerHTML = (w.pricing_requires_paid_key ? '<p class="notice">Holdings are shown without USD prices: wallet pricing uses the paid CoinGecko onchain endpoint, which a free Demo key cannot call. Amounts and mints below are read live from Solana.</p>' : `<p class="portfolio-total">Portfolio value<strong>${usd(w.total_value_usd || 0)}</strong></p>`) +
    (w.holdings || []).slice(0, 10).map((h) => `<div class="holding-row"><span class="holding-name">${h.unknown ? esc(h.mint.slice(0, 8)) + '…' : esc(h.name)} <span class="coin-sym">${h.unknown ? '(unmapped mint)' : esc(h.symbol)}</span></span><span class="holding-amt">${amt(h.amount)}</span><span class="holding-right"><span class="holding-val">${h.value_usd != null ? usd(h.value_usd) : 'price unknown'}</span>${h.change_24h != null ? ` <span class="${h.change_24h >= 0 ? 'up-text' : 'down-text'}">${pct(h.change_24h)}</span>` : ''}</span></div>`).join('');
}

$('walletBtn').onclick = async () => {
  const provider = (window.solana && (window.solana.isPhantom || window.solana.isSolflare)) ? window.solana : (window.solflare || null);
  if (!provider) { $('walletStatus').textContent = 'No Solana wallet found in this browser — install Phantom or Solflare, or paste any address above instead.'; return; }
  try {
    const { publicKey } = await provider.connect();
    await showWallet(publicKey.toString());
  } catch (e) {
    $('walletStatus').textContent = 'Wallet connection failed: ' + (e.message || e);
  }
};

// Paste-any-address: the no-extension path — also how judges without a
// wallet extension (and the demo video) exercise the wallet feature.
$('addrBtn').onclick = () => {
  const a = $('addrInput').value.trim();
  if (a) showWallet(a);
};
$('addrInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('addrBtn').click(); });

load();
