// Provenance: shared data/scoring layer, reused from the team's Analytics-track
// project "Solana Token Diligence" (../analytics). MintSleuth (this repo) is an
// independent AI-Agents-track product built on top of that layer — see README.
//
// Transparent due-diligence scoring engine.
// Every factor shows its raw inputs and its data source, so a reader can verify
// each number instead of trusting a black-box score. Total = 100.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const fmtUsd = (n) =>
  n == null ? 'n/a' : '$' + Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(n);
const fmtPct = (n) => (n == null ? 'n/a' : n.toFixed(1) + '%');

export function scoreToken(t) {
  const factors = [];
  const flags = [];

  // 1) Liquidity depth — can you actually exit? (CoinGecko total reserve in USD)
  const reserve = t.reserveUsd || 0;
  const liqScore = Math.round(25 * clamp((Math.log10(Math.max(reserve, 1)) - 3) / 4, 0, 1));
  factors.push({
    key: 'liquidity',
    label: 'Liquidity depth',
    score: liqScore,
    max: 25,
    detail: `Total DEX reserve ${fmtUsd(reserve)} across pools (top pool: ${t.topPool ? `${t.topPool.name} on ${t.topPool.dex}, ${fmtUsd(t.topPool.reserveUsd)}` : 'n/a'}).`,
    source: 'CoinGecko Onchain API — token info & pools',
  });
  if (reserve < 10_000) flags.push(`Critically thin liquidity (${fmtUsd(reserve)} reserve): exits will move the price heavily.`);

  // 2) Holder concentration — whale / insider risk (Solana RPC largest accounts)
  const top10 = t.solana?.top10SharePct;
  const top1 = t.solana?.top1SharePct;
  let concScore = 12; // neutral when unknown
  let concDetail = 'Largest-account data unavailable for this mint; scored neutral.';
  if (top10 != null) {
    concScore = Math.round(25 * clamp(1 - (top10 - 10) / 60, 0, 1));
    concDetail = `Top holder owns ${fmtPct(top1)} of supply; top 10 own ${fmtPct(top10)}. Note: exchange and pool wallets are included, so treat this as an upper bound.`;
    if (top1 != null && top1 > 20) flags.push(`Single largest holder controls ${fmtPct(top1)} of supply — high dump risk.`);
    if (top10 > 60) flags.push(`Top 10 holders control ${fmtPct(top10)} of supply — highly concentrated.`);
  }
  factors.push({
    key: 'concentration',
    label: 'Holder concentration',
    score: concScore,
    max: 25,
    detail: concDetail,
    source: 'Solana JSON-RPC — getTokenLargestAccounts',
  });

  // 3) Mint & freeze authorities — can supply be inflated or wallets frozen? (Solana RPC)
  let authScore = 0;
  const authNotes = [];
  if (t.solana?.mintAuthority == null) {
    authScore += 12;
    authNotes.push('mint authority revoked (supply is fixed)');
  } else {
    flags.push('Mint authority is still active — the issuer can mint new supply at any time.');
    authNotes.push('mint authority ACTIVE');
  }
  if (t.solana?.freezeAuthority == null) {
    authScore += 8;
    authNotes.push('freeze authority revoked');
  } else {
    flags.push('Freeze authority is still active — the issuer can freeze holder wallets.');
    authNotes.push('freeze authority ACTIVE');
  }
  factors.push({
    key: 'authorities',
    label: 'Mint & freeze authority',
    score: authScore,
    max: 20,
    detail: authNotes.join('; ') + '.',
    source: 'Solana JSON-RPC — getAccountInfo (parsed mint)',
  });

  // 4) Maturity — market cap and age (CoinGecko)
  const mcap = t.marketCapUsd ?? t.fdvUsd ?? 0;
  let matScore = mcap >= 100e6 ? 8 : mcap >= 10e6 ? 6 : mcap >= 1e6 ? 4 : mcap >= 1e5 ? 2 : 1;
  const age = t.ageDays ?? 0;
  matScore += age >= 365 ? 7 : age >= 90 ? 5 : age >= 30 ? 3 : age >= 7 ? 1 : 0;
  factors.push({
    key: 'maturity',
    label: 'Market maturity',
    score: Math.min(15, matScore),
    max: 15,
    detail: `Market cap / FDV ${fmtUsd(mcap)}; token age ~${t.ageDays == null ? 'unknown' : t.ageDays + ' days'} (earliest pool); ${t.holderCount ? Intl.NumberFormat('en-US').format(t.holderCount) + ' holders' : 'holder count n/a'}.`,
    source: 'CoinGecko Onchain API — token info & pools',
  });
  if (age < 7) flags.push(`Token is only ~${age} days old — no track record.`);

  // 5) Trading health — turnover and 24h volatility (CoinGecko)
  const r = mcap > 0 ? (t.volume24hUsd || 0) / mcap : 0;
  let tradeScore = r <= 2 ? 15 * clamp(r / 0.25, 0, 1) : 15 * Math.max(0.4, 2 / r);
  const chg = Math.abs(t.priceChange24hPct || 0);
  if (chg > 40) {
    tradeScore -= Math.min(5, (chg - 40) / 20);
    flags.push(`Extreme 24h move (${(t.priceChange24hPct || 0).toFixed(1)}%) — expect violent swings.`);
  }
  factors.push({
    key: 'trading',
    label: 'Trading health',
    score: Math.round(clamp(tradeScore, 0, 15)),
    max: 15,
    detail: `24h volume ${fmtUsd(t.volume24hUsd)} = ${(r * 100).toFixed(1)}% of market cap; 24h price change ${(t.priceChange24hPct || 0).toFixed(1)}%.`,
    source: 'CoinGecko Onchain API — token info',
  });

  const total = factors.reduce((a, f) => a + f.score, 0);
  const level = total >= 75 ? 'Low risk' : total >= 55 ? 'Moderate risk' : total >= 35 ? 'High risk' : 'Extreme risk';
  return { total, level, factors, flags };
}

export function buildReport(t) {
  const { total, level, factors, flags } = scoreToken(t);
  return {
    token: {
      address: t.address,
      name: t.name,
      symbol: t.symbol,
      imageUrl: t.imageUrl,
      priceUsd: t.priceUsd,
      marketCapUsd: t.marketCapUsd,
      fdvUsd: t.fdvUsd,
      volume24hUsd: t.volume24hUsd,
      priceChange24hPct: t.priceChange24hPct,
      closes: t.closes || [],
    },
    score: total,
    level,
    factors,
    flags,
    mode: t.mode,
    generatedAt: new Date().toISOString(),
    attribution: 'Market data: CoinGecko API · Onchain data: Solana JSON-RPC',
  };
}
