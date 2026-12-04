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
const price = (n) => (n >= 1 ? '$' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 }) : '$' + n);
// Token amounts: 563.95 and 940,800 — never 563.953567918.
const amt = (n) => (n >= 1 ? Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 }) : String(n));

function coinRows(coins) {
  return '<tr><th>Coin</th><th>Price</th><th>24h</th><th>Volume</th></tr>' + coins.map((c) =>
    `<tr><td>${esc(c.name)} (${esc(c.symbol.toUpperCase())})</td><td>${price(c.current_price)}</td><td>${pct(c.price_change_percentage_24h)}</td><td>${usd(c.total_volume)}</td></tr>`).join('');
}

function buildThread(d) {
  const lines = ['🧵 Solana Daily Recap — ' + new Date(d.generated_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), ''];
  d.insights.slice(0, 3).forEach((ins, i) => lines.push(`${i + 1}/ ${ins.text}`, ''));
  lines.push('Data by CoinGecko API · Full recap: ' + location.origin);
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
  if (!res.ok) { $('insightList').innerHTML = '<p>Recap failed to load — please refresh.</p>'; return; }
  const d = await res.json();
  $('generatedAt').textContent = 'Generated ' + new Date(d.generated_at).toLocaleString() + ' · Data by CoinGecko API';
  $('insightList').innerHTML = d.insights.map((ins) =>
    `<article><h3>${esc(ins.title)}</h3><p>${esc(ins.text)}</p></article>`).join('');
  const g = d.global || {};
  $('global').innerHTML = `<p>Total market cap: ${usd(g.total_market_cap && g.total_market_cap.usd || 0)} · 24h volume: ${usd(g.total_volume && g.total_volume.usd || 0)} · BTC dominance: ${g.market_cap_percentage && g.market_cap_percentage.btc ? g.market_cap_percentage.btc.toFixed(1) + '%' : '—'}</p>`;
  const sorted = [...d.markets].sort((a, b) => b.price_change_percentage_24h - a.price_change_percentage_24h);
  $('gainers').innerHTML = coinRows(sorted.slice(0, 5));
  $('losers').innerHTML = coinRows(sorted.slice(-5).reverse());
  $('trending').innerHTML = (d.trending_solana || []).map((t) =>
    `<p><strong>${esc(t.name)} (${esc((t.symbol || '').toUpperCase())})</strong> — trending in the Solana ecosystem now</p>`).join('')
    || '<p>No Solana-ecosystem coin is in the global trending list right now.</p>';
  $('pools').innerHTML = (d.pools || []).map((p) => {
    const a = p.attributes || {};
    return `<p><strong>${esc(a.name || 'Pool')}</strong> — ${a.price_change_percentage && a.price_change_percentage.h24 != null ? pct(a.price_change_percentage.h24) : '—'} · 24h volume ${usd(Number(a.volume_usd && a.volume_usd.h24) || 0)}</p>`;
  }).join('') || '<p>No Solana pool cleared $1M in 24h volume in the trending list right now.</p>';
  $('thread').textContent = buildThread(d);
  $('script').textContent = buildScript(d);
  $('copyThread').onclick = () => navigator.clipboard.writeText($('thread').textContent);
  $('copyScript').onclick = () => navigator.clipboard.writeText($('script').textContent);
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
  $('walletStatus').textContent = 'Showing wallet ' + address.slice(0, 6) + '…' + address.slice(-4) + ' — read live from Solana.';
  $('personal').hidden = false;
  $('holdings').innerHTML = (w.pricing_requires_paid_key ? '<p><em>Holdings are shown without USD prices: wallet pricing uses the paid CoinGecko onchain endpoint, which a free Demo key cannot call. Amounts and mints above are read live from Solana.</em></p>' : `<p>Portfolio value: <strong>${usd(w.total_value_usd || 0)}</strong></p>`) +
    (w.holdings || []).slice(0, 10).map((h) => `<p>${h.unknown ? esc(h.mint.slice(0, 8)) + '… (unmapped mint)' : esc(h.name) + ' (' + esc(h.symbol) + ')'} — ${amt(h.amount)} · ${h.value_usd != null ? usd(h.value_usd) : 'price unknown'}${h.change_24h != null ? ' · ' + pct(h.change_24h) : ''}</p>`).join('');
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
