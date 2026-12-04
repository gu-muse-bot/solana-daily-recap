// Solana side: public RPC + mint -> CoinGecko coin mapping.
// RPC default is the public mainnet endpoint; override with SOLANA_RPC_URL.
// No key, no wallet secret ever leaves the browser: the wallet only signs
// nothing here — we only read public token accounts by owner address.
'use strict';

const { cgFetch } = require('./coingecko');

const RPC_URL = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
// Public fallbacks (no key): the primary RPC is rate-limited / blocked on
// some networks, so a failed endpoint falls through to the next one.
const RPC_FALLBACKS = [
  'https://rpc.ankr.com/solana',
  'https://solana.publicnode.com',
];
// A Solana address is a base58-encoded 32-byte public key. Validate the
// FORMAT locally before any RPC call: a malformed address must produce a
// plain "invalid address" answer, never an upstream RPC error (an invalid
// address used to surface as a confusing "403 at publicnode" from the
// last fallback endpoint).
const B58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function isValidSolanaAddress(s) {
  if (typeof s !== 'string' || s.length < 32 || s.length > 44) return false;
  const bytes = [0];
  for (const ch of s) {
    const v = B58_ALPHABET.indexOf(ch);
    if (v < 0) return false;
    let carry = v;
    for (let i = 0; i < bytes.length; i++) { const x = bytes[i] * 58 + carry; bytes[i] = x & 0xff; carry = x >> 8; }
    while (carry) { bytes.push(carry & 0xff); carry >>= 8; }
  }
  let zeros = 0;
  while (zeros < s.length && s[zeros] === '1') zeros++;
  const significant = (bytes.length === 1 && bytes[0] === 0) ? 0 : bytes.length;
  return zeros + significant === 32;
}

const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const WSOL_MINT = 'So11111111111111111111111111111111111111112';

async function rpcOnce(url, method, params) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    // Hard timeout: a stalled endpoint must fall through to the next
    // fallback, never hang the whole request (seen on Vercel: a wallet
    // lookup with no timeout never returned).
    signal: AbortSignal.timeout(8000),
  });
  // Host only in errors: the full URL carries the RPC API key and errors
  // end up in server logs — the key must never appear there.
  if (!res.ok) throw new Error(`Solana RPC ${res.status} at ${new URL(url).host}`);
  const json = await res.json();
  if (json.error) throw new Error(`Solana RPC: ${json.error.message}`);
  return json.result;
}

async function rpc(method, params) {
  const urls = [RPC_URL, ...RPC_FALLBACKS.filter((u) => u !== RPC_URL)];
  let lastErr;
  for (const url of urls) {
    try { return await rpcOnce(url, method, params); }
    catch (e) { lastErr = e; }
  }
  throw lastErr;
}

// Step 1: list what a wallet holds — native SOL balance, classic SPL token
// accounts AND Token-2022 accounts (the two token programs are queried
// separately; a wallet can hold both kinds).
// Well-known mints are mapped FIRST (see mapMintsToCoins): a busy address
// can hold hundreds of token accounts, and the majors must never fall
// outside the mapping cap — USDC once rendered "price unknown" because
// its account sat beyond the cap in a 200+ account wallet.
const MAJOR_MINTS = [
  WSOL_MINT,
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // USDT
  'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', // JUP
  'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', // BONK
  'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm', // WIF
  'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL', // JTO
  'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3', // PYTH
];

async function walletHoldings(ownerAddress) {
  // Aggregate by mint: a wallet can hold the same mint in several token
  // accounts, and native SOL plus a wrapped-SOL account are one asset —
  // the UI shows ONE row per mint (two "Wrapped SOL" rows was a bug).
  const byMint = new Map();
  const add = (mint, amount, extra) => {
    if (!(amount > 0)) return;
    const cur = byMint.get(mint) || { mint, amount: 0 };
    cur.amount += amount;
    Object.assign(cur, extra);
    byMint.set(mint, cur);
  };
  // Native SOL (not a token account — read via getBalance).
  const solPromise = (async () => {
    try {
      const bal = await rpc('getBalance', [ownerAddress]);
      const sol = (bal && bal.value || 0) / 1e9;
      add(WSOL_MINT, sol, { decimals: 9, native_sol: true });
    } catch { /* SOL line is optional if this one call fails */ }
  })();
  // The two token programs are queried in parallel (was sequential — a
  // wallet with many accounts took ~50s end to end).
  const programPromises = [TOKEN_PROGRAM, TOKEN_2022_PROGRAM].map(async (programId) => {
    const result = await rpc('getTokenAccountsByOwner', [
      ownerAddress,
      { programId },
      { encoding: 'jsonParsed' },
    ]);
    for (const acc of result.value || []) {
      const info = acc.account.data.parsed.info;
      add(info.mint, Number(info.tokenAmount.uiAmount || 0), { decimals: info.tokenAmount.decimals, token_2022: programId === TOKEN_2022_PROGRAM });
    }
  });
  await Promise.all([solPromise, ...programPromises]);
  return [...byMint.values()];
}

// Step 2: mint -> CoinGecko coin. CoinGecko onchain endpoint resolves a
// Solana contract address to a coin id + price; unknown mints are returned
// as { mint, unknown: true } and skipped for pricing, never invented.
async function mapMintsToCoins(mints, cfg) {
  // /onchain/* is a paid-plan endpoint. In Demo mode every mint is returned
  // unknown so the UI can label pricing as "needs a paid key" — never an error.
  if (!cfg.isPro) { const out = {}; for (const m of mints) out[m] = { mint: m, unknown: true }; return out; }
  const out = {};
  // Order before capping: dedupe, then majors first (native SOL, USDC,
  // USDT, JUP…), then the rest in wallet order. Cap the mapping work at
  // 150 mints (5 chunks of 30, fetched in parallel): spam-heavy wallets
  // can hold hundreds, and anything past the cap is reported unknown
  // rather than stalling the page — but a major can never be past it.
  const unique = [...new Set(mints)];
  const ordered = [...MAJOR_MINTS.filter((m) => unique.includes(m)), ...unique.filter((m) => !MAJOR_MINTS.includes(m))];
  const capped = ordered.slice(0, 150);
  for (const m of ordered.slice(150)) out[m] = { mint: m, unknown: true };
  const chunks = [];
  for (let i = 0; i < capped.length; i += 30) chunks.push(capped.slice(i, i + 30));
  await Promise.all(chunks.map(async (chunk) => {
    const url = `https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/multi/${chunk.join(',')}`;
    const res = await fetch(url, { headers: { [cfg.header]: cfg.key, accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
    if (!res.ok) { for (const m of chunk) out[m] = { mint: m, unknown: true }; return; }
    const json = await res.json();
    const byAddress = {};
    for (const t of json.data || []) byAddress[(t.attributes.address || '').toLowerCase()] = t;
    for (const m of chunk) {
      const t = byAddress[m.toLowerCase()];
      if (!t) { out[m] = { mint: m, unknown: true }; return; }
      const a = t.attributes;
      out[m] = {
        mint: m,
        // The onchain id is "solana_<mint>", NOT a coin id. The real CoinGecko
        // coin id lives in attributes.coingecko_coin_id (may be null).
        coin_id: a.coingecko_coin_id || null,
        name: a.name,
        symbol: a.symbol,
        price_usd: a.price_usd ? Number(a.price_usd) : null,
        change_24h: null, // tokens/multi has no 24h change — filled below
      };
    }
  }));
  // Fill 24h change from /coins/markets (tokens/multi does not return it).
  const ids = [...new Set(Object.values(out).map((o) => o.coin_id).filter(Boolean))];
  if (ids.length) {
    try {
      const rows = await cgFetch(`/coins/markets?vs_currency=usd&ids=${ids.join(',')}&price_change_percentage=24h`, cfg);
      const byId = {};
      for (const r of rows || []) byId[r.id] = r.price_change_percentage_24h;
      for (const o of Object.values(out)) if (o.coin_id && byId[o.coin_id] != null) o.change_24h = byId[o.coin_id];
    } catch { /* change_24h stays null — the UI shows no change rather than a wrong one */ }
  }
  return out;
}

module.exports = { walletHoldings, mapMintsToCoins, RPC_URL, WSOL_MINT, isValidSolanaAddress };
