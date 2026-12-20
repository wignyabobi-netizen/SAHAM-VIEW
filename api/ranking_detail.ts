import type { VercelRequest, VercelResponse } from '@vercel/node';
import { withCORS } from './cors.js';
import { collectRanking } from './_lib/collector.js';
import { setNoStore } from './_lib/http.js';
import { PERIODS } from './_lib/screening.js';
import type { PeriodKey } from './_lib/types.js';

const DEADLINE_MS = 7500;
const SYMBOL_RE = /^[A-Z0-9]{2,6}$/;

// GET /api/ranking/:symbol -> detail satu simbol saja (on-demand, no-store).
export default withCORS(async function handler(req: VercelRequest, res: VercelResponse) {
  setNoStore(res);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method && req.method !== 'GET') {
    res.status(405).json({ error: 'Metode tidak didukung' });
    return;
  }

  const query = (req.query ?? {}) as Record<string, unknown>;
  const symbol = typeof query.symbol === 'string' ? query.symbol.trim().toUpperCase() : '';
  if (!SYMBOL_RE.test(symbol)) {
    res.status(400).json({ error: 'Simbol tidak valid', symbol: symbol || null });
    return;
  }

  try {
    const result = await collectRanking({ symbol, deadlineMs: DEADLINE_MS });
    const periods = result.payload.ranking_by_period as Record<PeriodKey, unknown[]>;
    const candidates = PERIODS.flatMap((period) => periods[period] ?? []);
    res.status(result.httpStatus).json({
      symbol,
      candidate: candidates[0] ?? null,
      ranking_by_period: periods,
      meta: result.payload.meta,
      revision: result.payload.revision,
    });
  } catch (error) {
    console.error('[api/ranking/:symbol] gagal:', error instanceof Error ? error.message : 'unknown');
    res.status(503).json({
      symbol,
      candidate: null,
      error: 'Screening detail gagal; tidak ada data yang dikarang.',
    });
  }
});
