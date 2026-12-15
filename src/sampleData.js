// Provenance: shared demo fixture, reused from the team's Analytics-track
// project "Solana Token Diligence" (../analytics). See README.
//
// Built-in sample data for demo mode (no CoinGecko API key configured).
// These are FICTIONAL tokens, clearly labelled DEMO in the UI. The shapes mirror
// what the live CoinGecko Onchain API + Solana RPC return, so the scoring engine
// runs on exactly the same code path in demo and live modes.

// Deterministic pseudo-random walk so demo charts look stable between runs.
function priceSeries(seed, start, drift, volatility, points = 48) {
  let s = seed;
  const rnd = () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
  const out = [];
  let p = start;
  for (let i = 0; i < points; i++) {
    p *= 1 + drift + (rnd() - 0.5) * 2 * volatility;
    out.push(Number(p.toFixed(10)));
  }
  return out;
}

export const SAMPLE_TOKENS = {
  // A mature, liquid token with revoked authorities and spread-out holders.
  'DEMOhealthy1111111111111111111111111111111111': {
    address: 'DEMOhealthy1111111111111111111111111111111111',
    name: 'PawCoin (DEMO)',
    symbol: 'PAW',
    imageUrl: '',
    coingeckoCoinId: null,
    priceUsd: 0.00241,
    fdvUsd: 241_000_000,
    marketCapUsd: 198_000_000,
    volume24hUsd: 38_000_000,
    reserveUsd: 12_400_000,
    priceChange24hPct: 6.2,
    ageDays: 640,
    holderCount: 184_203,
    topPool: { name: 'PAW / SOL', dex: 'Raydium', reserveUsd: 6_900_000 },
    closes: priceSeries(42, 0.0021, 0.0012, 0.012),
    solana: {
      decimals: 6,
      supplyUi: 82_200_000_000,
      mintAuthority: null,
      freezeAuthority: null,
      top1SharePct: 4.1,
      top10SharePct: 21.0,
    },
  },
  // A 3-day-old token: thin liquidity, concentrated holders, live mint authority.
  'DEMOrisky222222222222222222222222222222222222': {
    address: 'DEMOrisky222222222222222222222222222222222222',
    name: 'MoonRocket (DEMO)',
    symbol: 'MROCK',
    imageUrl: '',
    coingeckoCoinId: null,
    priceUsd: 0.0000031,
    fdvUsd: 3_100_000,
    marketCapUsd: null,
    volume24hUsd: 890_000,
    reserveUsd: 8_200,
    priceChange24hPct: 212.0,
    ageDays: 3,
    holderCount: 412,
    topPool: { name: 'MROCK / SOL', dex: 'PumpSwap', reserveUsd: 8_200 },
    closes: priceSeries(7, 0.0000009, 0.028, 0.16),
    solana: {
      decimals: 6,
      supplyUi: 1_000_000_000,
      mintAuthority: 'DEMOriskyMintAuthority11111111111111111111',
      freezeAuthority: 'DEMOriskyMintAuthority11111111111111111111',
      top1SharePct: 38.0,
      top10SharePct: 81.0,
    },
  },
};

export function getSample(address) {
  return SAMPLE_TOKENS[address] || null;
}

export function listSamples() {
  return Object.values(SAMPLE_TOKENS).map((t) => ({
    address: t.address,
    name: t.name,
    symbol: t.symbol,
  }));
}
