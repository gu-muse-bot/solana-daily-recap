**Live app:** https://solana-daily-recap-two.vercel.app — Judges: the live app is the fastest way in, no install needed.

# Solana Daily Recap

One page, one day of Solana: a daily market recap generated from live data — a written summary, a ready-to-post X thread, and a 60-second video script. Built for the **Long Tail hackathon** (Superteam Earn × CoinGecko API), track **Analytics, Data & Media**.

[Data by CoinGecko API](https://docs.coingecko.com)

## Screenshots

The recap page — hero, rule-generated insights and market snapshot:

![Solana Daily Recap — insights](docs/screenshot-recap.png)

Movers, trending pools, and any wallet's day read live from Solana (below: a public exchange hot wallet):

![Solana Daily Recap — tables and wallet](docs/screenshot-wallet.png)

## Run it locally

Requirements: **Node.js 18 or newer** (20 LTS recommended — the code uses only the built-in `fetch`). There are **no npm dependencies**, so there is no `npm install` step.

```bash
cp .env.example .env   # fill in your key (never commit .env)
node server.js         # http://localhost:3000
```

### Which CoinGecko key do I need?

Either kind runs the app — set `COINGECKO_KEY_TYPE` in `.env`:

| Key | `COINGECKO_KEY_TYPE` | What works |
|---|---|---|
| Analyst / Pro (paid) | `pro` (default) | Everything, including wallet USD pricing |
| Demo (free) | `demo` | The full recap. Wallet pricing uses a paid-only endpoint, so in Demo mode holdings are shown unpriced and the page says so — **"needs a paid key"** — instead of erroring |

Deploy on Vercel: import the repo, set `COINGECKO_API_KEY` (and optionally `COINGECKO_KEY_TYPE`, `SOLANA_RPC_URL`) in Project Settings → Environment Variables, deploy. The frontend never sees the key — only the `/api/*` serverless functions do.

## How CoinGecko API is used

All CoinGecko calls go through the server-side proxy (`api/recap.js`, `api/wallet.js`) via `lib/coingecko.js`, which switches base URL and header by key type (`x-cg-pro-api-key` on `pro-api.coingecko.com`, `x-cg-demo-api-key` on `api.coingecko.com`):

| Screen section | Endpoint |
|---|---|
| Market snapshot | `GET /global` |
| Top gainers / losers | `GET /coins/markets?category=solana-ecosystem&price_change_percentage=24h,7d` |
| Trending Solana coins | `GET /search/trending`, **filtered to the Solana ecosystem** (see below) |
| Volume vs 7-day average | `GET /coins/{id}/market_chart?days=7` for the top volume candidates |
| Wallet token prices (paid keys only) | `GET /onchain/networks/solana/tokens/multi/{addresses}` |
| Trending pools | GeckoTerminal `GET /networks/solana/trending_pools` (public, no key) |

Insights are **not written by hand**: `lib/insights.js` is a deterministic rule engine. It scores coins by |24h move| × log(volume) and fires rules — biggest mover, **volume spike vs the coin's own 7-day daily-volume average** (from `market_chart`, e.g. "2.7× its 7-day average"), SOL vs ecosystem average, hottest pool, market breadth. The same data always produces the same recap, and a rule with missing data simply does not fire.

**Trending filter:** `/search/trending` is global across all chains, so the proxy keeps only coins whose CoinGecko id appears in the Solana-ecosystem markets list. If none qualify, the page says so instead of showing other chains' coins.

**Tradable filter (`lib/filters.js`):** the movers tables and every insight rule run on a filtered subset of the category. Excluded: stablecoins and tokenised treasury/yield funds (price is a peg or a NAV, not a market signal), gold-pegged tokens (PAX Gold, Tether Gold — their move is just gold's move), wrapped copies of other chains' assets (wrapped BTC and friends — their move is just BTC's move), and liquid staking tokens (jitoSOL, jupSOL… — their price is SOL's price repeated). On 2026-12-04 this removed 35 of the category's top 50. Wording follows the data: these are *coins in CoinGecko's Solana Ecosystem category*, not "Solana-native" coins — the category includes bridged and multi-chain assets.

**Contradiction guard:** when the total market moves hard one way (|24h market-cap change| ≥ 3%) but Solana Ecosystem breadth moves the other way, the context and breadth rules merge into a single insight ("Solana is holding up while the market sells off") instead of two insights that read as arguing with each other.

**Cache — results are kept 1–5 minutes, in two layers:** (1) in-memory per endpoint — pools 1 min, markets 2 min, global / trending / 7-day volume 5 min; (2) on Vercel the recap response also carries `Cache-Control: s-maxage` headers, so the edge keeps serving it between serverless cold starts. This keeps the app inside the Analyst plan's 500 RPM and makes repeat visits fast.

## The three outputs

1. **Written recap** — the insight cards on the page, straight from the rule engine.
2. **X thread** — built in the browser (`buildThread` in `public/app.js`): a dated title line, the top 3 insights as numbered posts, and a closing line with the CoinGecko attribution and the app link. One click copies it ready to post.
3. **60-second video script** — built the same way (`buildScript`): a 0–8s hook, the top 3 insights as three timed 16-second blocks, and a 56–60s close. Copy-paste ready for recording.

## How Solana is used

Solana is not decoration — it personalises the recap:

1. **Connect wallet** (Phantom or Solflare) in the page header.
2. The server reads the wallet via Solana RPC: **native SOL balance** (`getBalance`), classic SPL token accounts **and Token-2022 accounts** (`getTokenAccountsByOwner` for both token programs).
3. Each token **mint is mapped to a CoinGecko coin** via the onchain tokens endpoint (`lib/solana.js`); unknown mints are shown as unmapped, never guessed.
4. The "Your wallet today" section shows holdings, USD value and 24h change (USD pricing needs a paid key — see the key table above).

**RPC:** the default is the public endpoint `https://api.mainnet-beta.solana.com` (with public fallbacks), but for judging/production set a **private RPC** (e.g. a free Helius endpoint) as `SOLANA_RPC_URL` on Vercel, so a rate-limited public endpoint cannot block the demo.

No signing and no private key is involved — only public on-chain reads.

## Screenshots

_TODO: add 2–4 screenshots/GIFs of the live app before submission._

## Submission checklist

- [ ] Live app URL on Vercel (paste it at the top of this README)
- [ ] Public GitHub repo (this one)
- [ ] Demo video ≤ 3 min (public link)
- [ ] Screenshots above
- [ ] Attribution "Data by CoinGecko API" on the page and in this README
- [ ] **No API key anywhere in the repo — check the full commit history, not just current files.** CoinGecko keys start with the prefix `CG` + `-`, so: `git log -p --all | grep -E "CG[-]"` must print nothing. (The pattern is written as `CG[-]` on purpose: spelling it out in this README would make the scan match the README itself. Working-tree check: `git grep -E "CG[-]"` must also print nothing.)

## License

MIT — see [LICENSE](LICENSE).
