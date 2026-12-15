# MintSleuth — Solana Token Due-Diligence Agent

**Ask in plain English — "Should I buy this token?" — and an autonomous agent investigates for you: it plans its own checks, calls CoinGecko and Solana tools step by step, shows you the full investigation trace, and delivers a verdict with a reasoning chain where every number traces back to a tool call.**

Built for the CoinGecko × Superteam **Long Tail** hackathon — **AI Agents** track. New project, built from scratch during the hackathon (from 1 Dec).

> Screenshots below are demo mode (fictional samples, every simulated call labelled SIMULATED).

## The problem

Retail users ask an agent-shaped question — *"is this Solana token safe to buy?"* — but the tools they have are dashboard-shaped: five websites, five logins, and the two checks that actually prevent rugs (live mint authority, whale concentration) buried in explorer pages most people never open. MintSleuth meets the user where the question is: one sentence in, a grounded investigation out.

## What the agent does

1. **Understands the question.** It extracts the Solana mint address (or, in demo mode, a sample token name) and classifies the intent — buy decision, safety check, or general diligence.
2. **Plans.** It emits an explicit investigation plan before acting — five checks, each with a stated purpose.
3. **Investigates with tools.** Each step is a real, separate call, recorded in a trace with its purpose, evidence summary, data source and latency:

   | Step | Tool | Backed by |
   |---|---|---|
   | 1 | `fetch_token_market` | CoinGecko Onchain API — token info |
   | 2 | `fetch_liquidity_pools` | CoinGecko Onchain API — token pools |
   | 3 | `inspect_mint_authorities` | Solana JSON-RPC — `getAccountInfo` |
   | 4 | `analyze_holder_concentration` | Solana JSON-RPC — `getTokenLargestAccounts` |
   | 5 | `score_risk` | Local transparent scoring engine |

4. **Synthesizes.** A reasoning chain walks the five scored factors (liquidity 25 · concentration 25 · mint/freeze authority 20 · maturity 15 · trading health 15), citing the actual figures the tools returned, and lists every red flag.
5. **Decides.** A verdict — `CLEARED` / `CAUTION` / `HIGH_RISK` / `AVOID` — with a rationale that weighs downside evidence first.

**Grounded by construction.** The planner and verdict logic are deterministic, and the agent can only cite numbers that appear in its own tool trace. It cannot hallucinate a market cap, because it never generates one — it fetches one, or the trace says the data was unavailable and the factor was scored neutral and disclosed. When a data source fails (e.g. an RPC that can't serve largest accounts for a mint), the agent degrades gracefully and *says so in the trace* instead of guessing.

## How CoinGecko API is used

CoinGecko is the agent's market-data sense — two of its five tools, and the first two steps of every investigation (Onchain API, network `solana`):

| Tool | Endpoint | Evidence used |
|---|---|---|
| `fetch_token_market` | `GET /onchain/networks/solana/tokens/{address}` | Price, FDV, market cap, 24h volume & change, total DEX reserve, holder count |
| `fetch_liquidity_pools` | `GET /onchain/networks/solana/tokens/{address}/pools` | Deepest pool (name, DEX, reserve); token age from the earliest pool's creation time |

Implementation: `src/tools.js`. The API key is read from the environment (`COINGECKO_API_KEY`) and never committed (see `.env.example`). Both key types work: a paid Analyst/Pro key is sent as `x-cg-pro-api-key` to `pro-api.coingecko.com`, and a free Demo key as `x-cg-demo-api-key` to `api.coingecko.com` — the client picks the header from `COINGECKO_API_BASE` automatically. Without a key the Onchain API returns 401, so live investigations require one. All market figures shown are attributed to the CoinGecko API, per the CoinGecko attribution guide.

## How Solana is used

The agent reads risk evidence **directly from the Solana blockchain** via JSON-RPC (no SDK, any RPC endpoint) — these are the checks market data cannot answer:

| Tool | RPC method | Evidence used |
|---|---|---|
| `inspect_mint_authorities` | `getAccountInfo` (jsonParsed) | Mint authority (revoked vs. active), freeze authority, total supply, decimals |
| `analyze_holder_concentration` | `getTokenLargestAccounts` | Largest accounts → top-1 / top-10 share of supply |

This is a meaningful onchain integration: two of the five scoring factors (45 of 100 points) come from live Solana state, fetched by the agent mid-investigation — including a working-memory hand-off, where the supply read by step 3 is what lets step 4 convert raw account balances into supply shares.

## Quick start

Requirements: Node.js ≥ 18 (standard library only — **zero dependencies**, nothing to install).

```bash
# 1. (Optional) configure keys
cp .env.example .env   # then fill in COINGECKO_API_KEY

# 2a. Web console
npm start              # live mode when a key is set → http://localhost:8791
npm run demo           # demo mode: built-in sample tokens, no key needed

# 2b. Or drive the agent from the terminal
npm run ask -- "Should I buy <SOLANA_MINT_ADDRESS>?"
```

JSON API:

```bash
curl -X POST localhost:8791/api/ask -H 'content-type: application/json' \
  -d '{"question":"Is <SOLANA_MINT_ADDRESS> safe?"}'
curl "localhost:8791/api/ask?q=Should+I+buy+PawCoin"   # demo mode
curl localhost:8791/api/health
```

### Demo mode

With no `COINGECKO_API_KEY` configured (or `DEMO_MODE=1`), the agent investigates two built-in **fictional** sample tokens. Every simulated tool call is labelled `SIMULATED` in the trace and in the UI — demo evidence is never presented as real:

- `PawCoin (PAW)` — mature, liquid, authorities revoked → **score 92, verdict CLEARED**
- `MoonRocket (MROCK)` — 3 days old, $8.2k liquidity, mint authority live, top-10 hold 81% → **score 20, verdict AVOID** (7 red flags)

## Screenshots

Demo mode (fictional sample tokens, labelled DEMO / SIMULATED in the UI):

| Console home | CLEARED verdict + trace | AVOID verdict + red flags | CLI run |
|---|---|---|---|
Screenshots are included in the hackathon submission materials.

## Project structure

```
src/
  config.js      env + .env loading (key stays out of the repo)
  tools.js       agent tool registry — one real call per tool, trace contract
  agent.js       intent parsing, planner, executor, synthesis, verdict logic
  scoring.js     transparent scoring engine (shared data layer — see below)
  sampleData.js  fictional demo tokens (demo mode only; shared fixture)
  server.js      zero-dependency HTTP server (console UI + /api/ask)
  cli.js         terminal front-end for the same agent
public/
  index.html     single-file agent console (verdict card, trace timeline)
```

## Relationship to our Analytics-track entry

Our team also entered the Analytics track with **Solana Token Diligence**, a dashboard that renders the same five-factor diligence report for a human reader. MintSleuth is a **separate product in this (AI Agents) track**, per the rule that one project may only enter one track while different projects may enter different tracks:

- **Different product form**: a natural-language agent that plans, calls tools autonomously and argues to a verdict — vs. a form-and-table dashboard.
- **Different interface & repository**: a chat-style agent console + CLI, in its own repo, with its own UI, API (`/api/ask`) and code (`agent.js`, `tools.js` are new).
- **Shared, disclosed plumbing**: the CoinGecko/Solana data layer and the transparent scoring engine (`scoring.js`, `sampleData.js`) are reused from the Analytics project and marked as such in the source headers. Reusing a data layer is ordinary engineering; the agent built on top of it is the new work, and it was built during the hackathon window.

## Validation log (3 Dec)

- `npm run check` — all modules pass `node --check`.
- Demo mode, CLI + HTTP API + web console all verified:
  - "Should I buy PawCoin?" → plan of 5 tools executed, trace complete, **score 92 / Low risk, verdict CLEARED**, 0 flags.
  - "Is MoonRocket safe, or is it a rug waiting to happen?" → **score 20 / Extreme risk, verdict AVOID**, all 7 red flags raised (thin liquidity, top-1 38%, top-10 81%, mint authority active, freeze authority active, 3 days old, +212% 24h).
- Live Solana tools (public mainnet RPC, no key needed) against the real BONK mint (`DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263`): `inspect_mint_authorities` returned **mint & freeze authorities revoked, supply ≈ 87.99T, 5 decimals**. `analyze_holder_concentration`: the free public RPC cannot serve `getTokenLargestAccounts` for this mint — the tool degraded to "unavailable", scored neutral and disclosed it in the trace (a production RPC endpoint removes this gap).
- Live CoinGecko mode: the Onchain API answers **401 without an API key** (verified against the public endpoint), so full live investigations activate automatically once `COINGECKO_API_KEY` is set.
- Live retest (15 Dec, free Demo key): `GET /ping` → 200; token + pools endpoints for BONK and WIF → 200 with real price/FDV/volume/reserve — the exact endpoints tools 1–2 call.

## Roadmap

- Streaming trace (server-sent events) so users watch each tool land in real time.
- Multi-token questions ("compare X and Y") and a watchlist mode with scheduled re-investigations and change alerts.
- Holder distribution from CoinGecko token info as a second source for the concentration factor.
- Optional LLM narration layer on top of the deterministic verdict — narration only, never new numbers.

## Notes

- Verdicts are automated research heuristics, **not financial advice**.
- Demo-mode tokens are fictional and labelled as such; no demo figure is presented as real market data.
- Data attribution: market data by the **CoinGecko API**; onchain data via **Solana JSON-RPC**.
