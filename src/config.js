import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// Minimal .env loader (no dependencies): KEY=VALUE lines, # comments.
function loadDotEnv() {
  const path = join(root, '.env');
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i < 0) continue;
    const key = t.slice(0, i).trim();
    const val = t.slice(i + 1).trim().replace(/^["']|["']$/g, '');
    if (!(key in process.env)) process.env[key] = val;
  }
}
loadDotEnv();

export const config = {
  coingeckoApiKey: process.env.COINGECKO_API_KEY || '',
  coingeckoApiBase: (process.env.COINGECKO_API_BASE || 'https://pro-api.coingecko.com/api/v3').replace(/\/$/, ''),
  solanaRpcUrl: process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com',
  port: Number(process.env.PORT || 8791),
  // Demo mode: explicit flag, or automatically when no CoinGecko key is configured.
  demoMode: process.env.DEMO_MODE === '1' || !process.env.COINGECKO_API_KEY,
};
