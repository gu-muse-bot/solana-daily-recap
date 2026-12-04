// POST /api/wallet { address } — personalised recap for one Solana wallet.
// Reads public token accounts via Solana RPC, maps each mint to a CoinGecko
// coin, and returns holdings with USD value + 24h change. Unknown mints are
// reported as unknown, never guessed. No signing, no private key involved.
'use strict';

const { walletHoldings, mapMintsToCoins, isValidSolanaAddress, WSOL_MINT } = require('../lib/solana');
const { cgConfig } = require('../lib/coingecko');

module.exports = async (req, res) => {
  const cfg = cgConfig();
  if (!cfg.key) return res.status(500).json({ error: 'COINGECKO_API_KEY is not set on the server' });
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  const address = body && body.address;
  // Format check first, before any network call: a malformed address gets
  // one plain message, never an upstream RPC error.
  if (!isValidSolanaAddress(address)) {
    return res.status(400).json({ error: 'Invalid wallet address' });
  }
  try {
    const holdings = await walletHoldings(address);
    const mapped = await mapMintsToCoins(holdings.map((h) => h.mint), cfg);
    let totalValue = 0;
    const items = holdings.map((h) => {
      const m = mapped[h.mint] || { mint: h.mint, unknown: true };
      const value = m.price_usd != null ? h.amount * m.price_usd : null;
      if (value != null) totalValue += value;
      const item = { ...m, amount: h.amount, value_usd: value };
      // Native SOL rides on the wrapped-SOL mint for pricing, but the row
      // must read "SOL" — "Wrapped SOL" twice (native + a wSOL account)
      // made the list look duplicated. Holdings are already aggregated
      // by mint, so this is the single SOL row.
      if (h.mint === WSOL_MINT && h.native_sol) { item.name = 'SOL'; item.symbol = 'SOL'; }
      return item;
    }).sort((a, b) => (b.value_usd || 0) - (a.value_usd || 0));
    return res.status(200).json({ address, generated_at: new Date().toISOString(), total_value_usd: totalValue, holdings: items, pricing_requires_paid_key: !cfg.isPro });
  } catch (err) {
    // Upstream detail (which RPC endpoint failed, status codes) stays in
    // the server log only — the user just needs a plain retry message.
    console.error('wallet lookup failed:', err && err.message || err);
    return res.status(502).json({ error: 'Could not read this wallet right now. Please try again.' });
  }
};
