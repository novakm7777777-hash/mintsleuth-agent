// Terminal front-end for the MintSleuth agent.
// Usage: node src/cli.js "Should I buy <mint address>?"
import { runAgent } from './agent.js';

const question = process.argv.slice(2).join(' ');
if (!question) {
  console.error('Usage: node src/cli.js "Should I buy <Solana mint address>?"');
  process.exit(2);
}

const result = await runAgent(question);
console.log(`\n🕵️  MintSleuth investigation — mode: ${result.mode.toUpperCase()}`);
console.log(`Q: ${result.question}\n`);
console.log('Plan:');
for (const p of result.plan) console.log(`  · ${p.tool} — ${p.purpose}`);
console.log('\nTrace:');
for (const t of result.trace) {
  if (t.kind === 'tool') {
    console.log(`  ${t.step}. [${t.tool}]${t.simulated ? ' (SIMULATED)' : ''} ${t.summary}`);
    console.log(`     source: ${t.source} · ${t.durationMs}ms`);
  } else if (t.kind === 'reasoning') {
    console.log(`  ${t.step}. [synthesis]`);
    for (const line of t.lines) console.log(`     ${line}`);
  } else if (t.kind === 'verdict') {
    console.log(`  ${t.step}. [verdict] ${t.verdict} — ${t.headline}`);
  }
}
console.log(`\nVERDICT: ${result.verdict} — ${result.verdictHeadline}`);
console.log(`Score: ${result.score}/100 (${result.level}) · ${result.durationMs}ms total`);
for (const r of result.rationale) console.log(`  - ${r}`);
console.log(`\n${result.attribution}`);
