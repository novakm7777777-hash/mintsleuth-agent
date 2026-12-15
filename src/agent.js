// MintSleuth agent core.
//
// The agent is a plan → execute → synthesize loop:
//   1. Parse the user's natural-language question (find the mint address,
//      classify the intent: buy decision / safety check / general diligence).
//   2. Emit an investigation plan: an ordered list of tool calls, each with a
//      stated purpose. The plan is shown to the user before results stream in.
//   3. Execute the tools one by one, recording a full trace (tool, purpose,
//      inputs, evidence summary, data source, latency, simulated-or-live).
//   4. Synthesize a reasoning chain from the scored evidence — every sentence
//      cites a number a tool actually returned — and issue a verdict.
//
// The planner and verdict logic are deterministic on purpose: an investment
// research agent must be grounded. It cannot invent a figure, because the
// only numbers it can cite are the ones in its tool trace.
import { config } from './config.js';
import { TOOLS } from './tools.js';
import { SAMPLE_TOKENS } from './sampleData.js';

const ADDRESS_RE = /[1-9A-HJ-NP-Za-km-z]{32,44}/;

const fmtUsd = (n) =>
  n == null ? 'n/a' : '$' + Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(n);
const fmtPct = (n) => (n == null ? 'n/a' : n.toFixed(1) + '%');

export function parseQuestion(question) {
  const q = String(question || '').trim();
  const match = q.match(ADDRESS_RE);
  let address = match ? match[0] : null;

  // In demo mode, let users name a sample token instead of pasting an address.
  if (!address && config.demoMode) {
    const lower = q.toLowerCase();
    for (const t of Object.values(SAMPLE_TOKENS)) {
      if (lower.includes(t.symbol.toLowerCase()) || lower.includes(t.name.toLowerCase().replace(' (demo)', ''))) {
        address = t.address;
        break;
      }
    }
  }

  let intent = 'diligence';
  if (/\b(buy|buying|invest|ape|purchase)\b/i.test(q) || /买|投资|上车|入/.test(q)) intent = 'buy_decision';
  else if (/\b(safe|safety|risk|rug|scam|legit)\b/i.test(q) || /安全|风险|骗局|靠谱/.test(q)) intent = 'safety_check';

  return { address, intent, question: q };
}

const PLAN = [
  { tool: 'fetch_token_market', purpose: 'Pull live market data (price, market cap, volume, holders) from CoinGecko.' },
  { tool: 'fetch_liquidity_pools', purpose: 'Check where the token trades and how deep its liquidity is — can a holder actually exit?' },
  { tool: 'inspect_mint_authorities', purpose: 'Read the mint account on Solana: can the issuer print new supply or freeze wallets?' },
  { tool: 'analyze_holder_concentration', purpose: 'Measure whale concentration from the largest token accounts on Solana.' },
  { tool: 'score_risk', purpose: 'Run the transparent scoring engine over all collected evidence.' },
];

function buildReasoning(scored, record) {
  const lines = [];
  for (const f of scored.factors) {
    const ratio = f.score / f.max;
    if (ratio >= 0.8) lines.push(`✓ ${f.label} is strong (${f.score}/${f.max}): ${f.detail}`);
    else if (ratio <= 0.35) lines.push(`✗ ${f.label} is weak (${f.score}/${f.max}): ${f.detail}`);
    else lines.push(`• ${f.label} is middling (${f.score}/${f.max}): ${f.detail}`);
  }
  for (const flag of scored.flags) lines.push(`⚠ Red flag: ${flag}`);
  lines.push(
    `Token snapshot: market cap ${fmtUsd(record.marketCapUsd ?? record.fdvUsd)}, 24h volume ${fmtUsd(record.volume24hUsd)}, top-10 holder share ${fmtPct(record.solana?.top10SharePct)}.`
  );
  return lines;
}

function decideVerdict(scored, record, intent) {
  const mintActive = record.solana?.mintAuthority != null;
  const thinLiquidity = (record.reserveUsd || 0) < 10_000;
  let verdict, headline;
  if (scored.total < 35 || (mintActive && thinLiquidity)) {
    verdict = 'AVOID';
    headline = 'Avoid — the evidence stacks up against this token.';
  } else if (scored.total < 55) {
    verdict = 'HIGH_RISK';
    headline = 'High risk — speculative sizing only, if at all.';
  } else if (scored.total < 75 || scored.flags.length > 0) {
    verdict = 'CAUTION';
    headline = 'Proceed with caution — real strengths, but open questions remain.';
  } else {
    verdict = 'CLEARED';
    headline = 'Cleared the agent’s checks — worth a closer look.';
  }
  const rationale = [];
  rationale.push(`Overall diligence score ${scored.total}/100 (${scored.level}).`);
  if (mintActive) rationale.push('The issuer still holds mint authority, so supply is not fixed — a structural risk no price action can offset.');
  if (thinLiquidity) rationale.push(`DEX reserve is only ${fmtUsd(record.reserveUsd)}; exiting a position would move the price heavily.`);
  if (scored.flags.length === 0) rationale.push('No red flags were raised by any check.');
  if (intent === 'buy_decision') {
    rationale.push('Framed as a buy decision: this verdict weighs downside evidence first, upside second.');
  }
  rationale.push('This is automated research, not financial advice.');
  return { verdict, headline, rationale };
}

/**
 * Run a full investigation. Returns the verdict, the complete tool trace,
 * the reasoning chain and the underlying scored report (same evidence model
 * as the scoring engine produces).
 */
export async function runAgent(question) {
  const started = Date.now();
  const { address, intent } = parseQuestion(question);
  if (!address) {
    throw new Error(
      config.demoMode
        ? 'No token found in your question. In demo mode, ask about "PawCoin" or "MoonRocket", or paste a sample mint address.'
        : 'No Solana mint address found in your question. Paste the token mint address you want investigated.'
    );
  }

  const ctx = { memory: {} };
  const trace = [];
  let step = 0;
  for (const { tool, purpose } of PLAN) {
    const t0 = Date.now();
    const out = await TOOLS[tool](ctx, address);
    trace.push({
      step: ++step,
      kind: 'tool',
      tool,
      purpose,
      input: { address },
      summary: out.summary,
      source: out.source,
      simulated: out.simulated,
      durationMs: Date.now() - t0,
    });
  }

  const scored = ctx.memory.scored;
  const record = ctx.memory.record;
  const reasoning = buildReasoning(scored, record);
  trace.push({ step: ++step, kind: 'reasoning', title: 'Synthesis', lines: reasoning });

  const decision = decideVerdict(scored, record, intent);
  trace.push({ step: ++step, kind: 'verdict', title: 'Verdict', ...decision });

  return {
    product: 'MintSleuth',
    question,
    intent,
    mode: config.demoMode ? 'demo' : 'live',
    token: {
      address,
      name: record.name,
      symbol: record.symbol,
      priceUsd: record.priceUsd,
      marketCapUsd: record.marketCapUsd,
      fdvUsd: record.fdvUsd,
      volume24hUsd: record.volume24hUsd,
      priceChange24hPct: record.priceChange24hPct,
    },
    plan: PLAN.map((p) => ({ tool: p.tool, purpose: p.purpose })),
    trace,
    reasoning,
    verdict: decision.verdict,
    verdictHeadline: decision.headline,
    rationale: decision.rationale,
    score: scored.total,
    level: scored.level,
    factors: scored.factors,
    flags: scored.flags,
    durationMs: Date.now() - started,
    generatedAt: new Date().toISOString(),
    attribution: 'Market data: CoinGecko API · Onchain data: Solana JSON-RPC · Scores are research heuristics, not financial advice.',
  };
}
