// MintSleuth tool registry.
//
// The agent never "knows" a number — it can only cite what a tool returned.
// Each tool below wraps exactly one external call (or one local computation),
// so the investigation trace maps 1:1 to real evidence:
//
//   fetch_token_market          → CoinGecko Onchain API: token info
//   fetch_liquidity_pools       → CoinGecko Onchain API: pools for that token
//   inspect_mint_authorities    → Solana JSON-RPC: getAccountInfo (parsed mint)
//   analyze_holder_concentration→ Solana JSON-RPC: getTokenLargestAccounts
//   score_risk                  → local transparent scoring engine (scoring.js)
//
// The CoinGecko/Solana call patterns are adapted from the shared data layer of
// the team's Analytics-track project "Solana Token Diligence" (../analytics);
// the tool decomposition, summaries and trace contract are new to MintSleuth.
//
// In demo mode every tool reads the matching slice of a built-in fictional
// sample token and is flagged `simulated: true` in the trace — demo evidence
// is never presented as real market data.
import { config } from './config.js';
import { getSample } from './sampleData.js';
import { scoreToken } from './scoring.js';

const NETWORK = 'solana';
const fmtUsd = (n) =>
  n == null ? 'n/a' : '$' + Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(n);
const fmtPct = (n) => (n == null ? 'n/a' : n.toFixed(1) + '%');

// ---------------------------------------------------------------- CoinGecko
async function cg(path) {
  const headers = { accept: 'application/json' };
  if (config.coingeckoApiKey) {
    // Paid (Analyst/Pro) keys: x-cg-pro-api-key on pro-api.coingecko.com.
    // Free Demo keys: x-cg-demo-api-key on api.coingecko.com. Pick by base.
    const h = config.coingeckoApiBase.includes('pro-api') ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key';
    headers[h] = config.coingeckoApiKey;
  }
  const res = await fetch(`${config.coingeckoApiBase}${path}`, { headers });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`CoinGecko API ${res.status} on ${path}: ${text.slice(0, 160)}`);
  }
  return res.json();
}

// ------------------------------------------------------------------- Solana
let rpcId = 0;
async function rpc(method, params) {
  const res = await fetch(config.solanaRpcUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }),
  });
  if (!res.ok) throw new Error(`Solana RPC HTTP ${res.status}`);
  const body = await res.json();
  if (body.error) throw new Error(`Solana RPC ${method}: ${body.error.message}`);
  return body.result;
}

function daysSince(iso) {
  if (!iso) return null;
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000));
}

function sampleOrThrow(address) {
  const sample = getSample(address);
  if (!sample) {
    throw new Error(
      `Demo mode: no sample token for "${address}". Ask about one of the sample tokens, or set COINGECKO_API_KEY for live investigations.`
    );
  }
  return sample;
}

// -------------------------------------------------------------------- tools
// A tool receives (ctx, address); ctx.memory is the agent's working memory —
// facts established by earlier tools that later tools may rely on (e.g. the
// mint's total supply, needed to turn largest-account balances into shares).
export const TOOLS = {
  async fetch_token_market(ctx, address) {
    if (config.demoMode) {
      const s = sampleOrThrow(address);
      const data = {
        name: s.name, symbol: s.symbol, imageUrl: s.imageUrl,
        priceUsd: s.priceUsd, fdvUsd: s.fdvUsd, marketCapUsd: s.marketCapUsd,
        volume24hUsd: s.volume24hUsd, priceChange24hPct: s.priceChange24hPct,
        holderCount: s.holderCount,
      };
      Object.assign(ctx.memory, data);
      return {
        simulated: true,
        source: 'CoinGecko Onchain API — token info (SIMULATED in demo mode)',
        summary: `${data.name} (${data.symbol}): price $${data.priceUsd}, market cap ${fmtUsd(data.marketCapUsd)}, 24h volume ${fmtUsd(data.volume24hUsd)} (${data.priceChange24hPct}% in 24h), ${data.holderCount?.toLocaleString('en-US')} holders.`,
        data,
      };
    }
    const res = await cg(`/onchain/networks/${NETWORK}/tokens/${address}`);
    const a = res?.data?.attributes;
    if (!a) throw new Error(`CoinGecko has no onchain data for ${address}`);
    const data = {
      name: a.name, symbol: a.symbol, imageUrl: a.image_url || '',
      priceUsd: Number(a.price_usd || 0),
      fdvUsd: a.fdv_usd ? Number(a.fdv_usd) : null,
      marketCapUsd: a.market_cap_usd ? Number(a.market_cap_usd) : null,
      volume24hUsd: Number(a.volume_usd?.h24 || 0),
      reserveUsd: Number(a.total_reserve_in_usd || 0),
      priceChange24hPct: Number(a.price_change_percentage?.h24 || 0),
      holderCount: a.holders?.count ?? null,
    };
    Object.assign(ctx.memory, data);
    return {
      simulated: false,
      source: 'CoinGecko Onchain API — GET /onchain/networks/solana/tokens/{address}',
      summary: `${data.name} (${data.symbol}): price $${data.priceUsd}, market cap ${fmtUsd(data.marketCapUsd)}, 24h volume ${fmtUsd(data.volume24hUsd)} (${data.priceChange24hPct}% in 24h)${data.holderCount ? `, ${data.holderCount.toLocaleString('en-US')} holders` : ''}.`,
      data,
    };
  },

  async fetch_liquidity_pools(ctx, address) {
    if (config.demoMode) {
      const s = sampleOrThrow(address);
      const data = { reserveUsd: s.reserveUsd, topPool: s.topPool, ageDays: s.ageDays };
      Object.assign(ctx.memory, data);
      return {
        simulated: true,
        source: 'CoinGecko Onchain API — token pools (SIMULATED in demo mode)',
        summary: `Total DEX reserve ${fmtUsd(data.reserveUsd)}; deepest pool ${data.topPool.name} on ${data.topPool.dex} (${fmtUsd(data.topPool.reserveUsd)}). Earliest pool ~${data.ageDays} days old.`,
        data,
      };
    }
    let data = { reserveUsd: ctx.memory.reserveUsd ?? null, topPool: null, ageDays: null };
    try {
      const res = await cg(`/onchain/networks/${NETWORK}/tokens/${address}/pools?page=1`);
      const pools = res?.data || [];
      if (pools.length) {
        const top = pools[0].attributes;
        data.topPool = {
          name: top.name,
          dex: pools[0].relationships?.dex?.data?.id || 'unknown',
          reserveUsd: Number(top.reserve_in_usd || 0),
        };
        const created = pools.map((p) => p.attributes.pool_created_at).filter(Boolean).sort();
        data.ageDays = daysSince(created[0]);
      }
    } catch {
      // Pools are an enhancement; market data alone still yields an investigation.
    }
    Object.assign(ctx.memory, data);
    return {
      simulated: false,
      source: 'CoinGecko Onchain API — GET /onchain/networks/solana/tokens/{address}/pools',
      summary: data.topPool
        ? `Total DEX reserve ${fmtUsd(data.reserveUsd)}; deepest pool ${data.topPool.name} on ${data.topPool.dex} (${fmtUsd(data.topPool.reserveUsd)}). Earliest pool ~${data.ageDays} days old.`
        : 'No pool data returned by CoinGecko for this token.',
      data,
    };
  },

  async inspect_mint_authorities(ctx, address) {
    if (config.demoMode) {
      const s = sampleOrThrow(address);
      const data = {
        decimals: s.solana.decimals, supplyUi: s.solana.supplyUi,
        mintAuthority: s.solana.mintAuthority, freezeAuthority: s.solana.freezeAuthority,
      };
      ctx.memory.mint = data;
      return {
        simulated: true,
        source: 'Solana JSON-RPC — getAccountInfo (SIMULATED in demo mode)',
        summary: `Mint authority: ${data.mintAuthority ? 'ACTIVE — issuer can mint new supply' : 'revoked (supply fixed)'}; freeze authority: ${data.freezeAuthority ? 'ACTIVE — issuer can freeze wallets' : 'revoked'}. Supply ${data.supplyUi.toLocaleString('en-US')} tokens (${data.decimals} decimals).`,
        data,
      };
    }
    const info = await rpc('getAccountInfo', [address, { encoding: 'jsonParsed' }]);
    const parsed = info?.value?.data?.parsed?.info;
    if (!parsed || info?.value?.data?.parsed?.type !== 'mint') {
      throw new Error(`${address} is not an SPL token mint`);
    }
    const data = {
      decimals: parsed.decimals,
      supplyUi: Number(parsed.supply) / 10 ** parsed.decimals,
      mintAuthority: parsed.mintAuthority ?? null,
      freezeAuthority: parsed.freezeAuthority ?? null,
    };
    ctx.memory.mint = data;
    return {
      simulated: false,
      source: 'Solana JSON-RPC — getAccountInfo (jsonParsed mint)',
      summary: `Mint authority: ${data.mintAuthority ? 'ACTIVE — issuer can mint new supply' : 'revoked (supply fixed)'}; freeze authority: ${data.freezeAuthority ? 'ACTIVE — issuer can freeze wallets' : 'revoked'}. Supply ${data.supplyUi.toLocaleString('en-US')} tokens (${data.decimals} decimals).`,
      data,
    };
  },

  async analyze_holder_concentration(ctx, address) {
    if (config.demoMode) {
      const s = sampleOrThrow(address);
      const data = { top1SharePct: s.solana.top1SharePct, top10SharePct: s.solana.top10SharePct };
      ctx.memory.concentration = data;
      return {
        simulated: true,
        source: 'Solana JSON-RPC — getTokenLargestAccounts (SIMULATED in demo mode)',
        summary: `Largest holder owns ${fmtPct(data.top1SharePct)} of supply; top 10 own ${fmtPct(data.top10SharePct)} (upper bound — includes exchange/pool wallets).`,
        data,
      };
    }
    const supplyUi = ctx.memory.mint?.supplyUi;
    let data = { top1SharePct: null, top10SharePct: null };
    try {
      const largest = await rpc('getTokenLargestAccounts', [address]);
      const amounts = (largest?.value || []).map((a) => Number(a.uiAmount || 0));
      if (supplyUi > 0 && amounts.length) {
        data = {
          top1SharePct: (amounts[0] / supplyUi) * 100,
          top10SharePct: (amounts.slice(0, 10).reduce((a, b) => a + b, 0) / supplyUi) * 100,
        };
      }
    } catch {
      // Some mints/RPCs can't serve largest accounts; the scoring engine then
      // scores concentration as neutral and the trace says so — never guessed.
    }
    ctx.memory.concentration = data;
    return {
      simulated: false,
      source: 'Solana JSON-RPC — getTokenLargestAccounts',
      summary: data.top10SharePct != null
        ? `Largest holder owns ${fmtPct(data.top1SharePct)} of supply; top 10 own ${fmtPct(data.top10SharePct)} (upper bound — includes exchange/pool wallets).`
        : 'Largest-account data unavailable from this RPC for this mint; concentration will be scored neutral and disclosed.',
      data,
    };
  },

  // Local computation over the evidence collected so far — no external call.
  async score_risk(ctx, address) {
    const m = ctx.memory;
    const record = {
      address,
      name: m.name, symbol: m.symbol, imageUrl: m.imageUrl || '',
      priceUsd: m.priceUsd, fdvUsd: m.fdvUsd, marketCapUsd: m.marketCapUsd,
      volume24hUsd: m.volume24hUsd, reserveUsd: m.reserveUsd || 0,
      priceChange24hPct: m.priceChange24hPct, ageDays: m.ageDays,
      holderCount: m.holderCount, topPool: m.topPool, closes: [],
      solana: {
        decimals: m.mint?.decimals, supplyUi: m.mint?.supplyUi,
        mintAuthority: m.mint?.mintAuthority ?? null,
        freezeAuthority: m.mint?.freezeAuthority ?? null,
        top1SharePct: m.concentration?.top1SharePct ?? null,
        top10SharePct: m.concentration?.top10SharePct ?? null,
      },
      mode: config.demoMode ? 'demo' : 'live',
    };
    const scored = scoreToken(record);
    ctx.memory.record = record;
    ctx.memory.scored = scored;
    return {
      simulated: false,
      source: 'Local scoring engine (transparent weights, see scoring.js)',
      summary: `Score ${scored.total}/100 — ${scored.level}. ${scored.flags.length} red flag(s) raised.`,
      data: scored,
    };
  },
};

export const TOOL_ORDER = [
  'fetch_token_market',
  'fetch_liquidity_pools',
  'inspect_mint_authorities',
  'analyze_holder_concentration',
  'score_risk',
];
