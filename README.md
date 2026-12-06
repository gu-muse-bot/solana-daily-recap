**Live app:** https://solana-daily-recap-two.vercel.app
**Demo video:** https://www.youtube.com/watch?v=EWSIWHZuMyI

# Solana Daily Recap

Solana Daily Recap is for creators, traders and community managers who need the day's Solana story without reading fifty charts. It turns one day of live market data into a short written recap, a ready-to-post X thread and a vertical 60-second video rendered right in the browser. The writing is done by a deterministic rule engine, not an LLM: the same data always produces the same recap, every number in the text can be traced to the tables on the page, and nothing is invented on a slow news day. Built for the **Long Tail hackathon** (Superteam Earn × CoinGecko API), track **Analytics, Data & Media**.

Data provided by [CoinGecko](https://www.coingecko.com) · Powered by [CoinGecko API](https://www.coingecko.com/en/api) · On-chain pool data provided by [GeckoTerminal](https://www.geckoterminal.com)

## Screenshots

The recap page — hero, rule-generated insights and market snapshot:

![Solana Daily Recap — insights](docs/screenshot-recap.png)

Any wallet's day, read live from Solana (below: a public exchange hot wallet):

![Solana Daily Recap — wallet](docs/screenshot-wallet.png)

One frame of the 60-second video the page generates in the browser:

![Solana Daily Recap — generated 60-second video](docs/screenshot-video.png)

## Run it locally

Requirements: **Node.js 18 or newer** (20 LTS recommended — the code uses only the built-in `fetch`). There are **no npm dependencies**, so there is no `npm install` step.

```bash
cp .env.example .env   # fill in your key (never commit .env)
node server.js         # http://localhost:3000
```

Set `PORT` in `.env` if port 3000 is already in use on your machine.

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
| Coin Insights context (paid keys only) | `GET /insights?coin_id=…` for the day's mover and SOL |
| 7-day price chart | Reuses the `market_chart` responses above (see the cost note) |
| Wallet token prices (paid keys only) | `GET /onchain/networks/solana/tokens/multi/{addresses}` |
| Trending pools | GeckoTerminal `GET /networks/solana/trending_pools` (public, no key) |

Insights are **not written by hand**: `lib/insights.js` is a deterministic rule engine. It scores coins by |24h move| × log(volume) and fires rules — biggest mover, **volume spike vs the coin's own 7-day daily-volume average** (from `market_chart`, e.g. "2.7× its 7-day average"), SOL vs ecosystem average, hottest pool, market breadth. The same data always produces the same recap, and a rule with missing data simply does not fire.

**Trending filter:** `/search/trending` is global across all chains, so the proxy keeps only coins whose CoinGecko id appears in the Solana-ecosystem markets list. If none qualify, the page says so instead of showing other chains' coins.

**Tradable filter (`lib/filters.js`):** the movers tables and every insight rule run on a filtered subset of the category. Stablecoins, yield funds, gold-pegged tokens, wrapped copies of other chains' assets and liquid staking tokens are excluded, because their prices are pegs or copies of another asset rather than market signals.

**Contradiction guard:** when the total market moves hard one way but Solana Ecosystem breadth moves the other, the context and breadth rules merge into one insight ("Solana is holding up while the market sells off") instead of two that argue with each other.

**Cache — results are kept 1–5 minutes, in two layers:** (1) in-memory per endpoint — pools 1 min, markets 2 min, global / trending / 7-day volume 5 min; (2) on Vercel the recap response also carries `Cache-Control: s-maxage` headers, so the edge keeps serving it between serverless cold starts. This keeps the app inside the Analyst plan's 500 RPM and makes repeat visits fast.

**What `market_chart` really costs:** the 7-day volume check fetches one chart per volume candidate, up to **5 calls per 5-minute cache window**. The featured coin's 7-day price chart reuses one of those responses, and costs **1 extra call** only when the day's biggest mover is not among the volume candidates. Coin Insights costs 1 call per featured coin per hour (cached 60 minutes).

**Coin Insights context:** on paid keys, the mover card (and SOL's card) can carry a short quoted context from CoinGecko's own Coin Insights (`/insights`, Analyst plan and above), labelled "Context: CoinGecko Coin Insights". Only items posted within the last 48 hours are shown; older items are dropped. Demo keys cannot call this endpoint, so the block simply never appears in Demo mode.

**Day-over-day snapshots:** once a day (Vercel Cron, 00:15 UTC, plus the first recap visit of a day as a backup) the app stores a small summary of the day in Vercel KV (Upstash Redis). The page then shows a "vs yesterday" line under the market snapshot. Storage writes use `SET NX`, so a day is never overwritten. `/api/snapshot` is protected by `CRON_SECRET` when that env var is set. **Without KV connected, the block is hidden and everything else works as before.**

**In-browser video:** the "Make 60s video" button renders a vertical 60-second video from the day's insights right in the browser (Canvas + MediaRecorder, MP4 where supported, WebM otherwise) and downloads it. No server rendering, no upload. It is silent by design; the 60-second script next to it is the voice-over guide.

## The three outputs

1. **Written recap** — the insight cards on the page, straight from the rule engine.
2. **X thread** — built in the browser (`buildThread` in `public/app.js`): a dated title line, the top 3 insights as numbered posts, and a closing line with the CoinGecko attribution and the app link. One click copies it ready to post.
3. **60-second vertical video** — the "Make 60s video" button renders a 1080×1920 video from the day's insights in the browser (Canvas + MediaRecorder, MP4 where supported) and downloads it; no server rendering, no upload. The timed script beside it (`buildScript`: a 0–8s hook, the top 3 insights as timed blocks, a 56–60s close) is the voice-over guide for that video.

## How Solana is used

Solana is not decoration — it personalises the recap:

1. **Connect wallet** (Phantom or Solflare) in the page header.
2. The server reads the wallet via Solana RPC: **native SOL balance** (`getBalance`), classic SPL token accounts **and Token-2022 accounts** (`getTokenAccountsByOwner` for both token programs).
3. Each token **mint is mapped to a CoinGecko coin** via the onchain tokens endpoint (`lib/solana.js`); unknown mints are shown as unmapped, never guessed.
4. The "Your wallet today" section shows holdings, USD value and 24h change (USD pricing needs a paid key — see the key table above).

**RPC:** the default is the public endpoint `https://api.mainnet-beta.solana.com` (with public fallbacks), but for judging/production set a **private RPC** (e.g. a free Helius endpoint) as `SOLANA_RPC_URL` on Vercel, so a rate-limited public endpoint cannot block the demo.

No signing and no private key is involved — only public on-chain reads.

## License

MIT — see [LICENSE](LICENSE).
