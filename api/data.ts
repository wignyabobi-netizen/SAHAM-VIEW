import type { VercelRequest, VercelResponse } from '@vercel/node';
import { withCORS } from './cors.js';
import { setNoStore } from './_lib/http.js';
import { collectRanking } from './_lib/collector.js';
import { buildMarketStatusBody } from './_lib/status.js';

const DEADLINE_MS = 7500;

function combinedPayload(now: Date): Record<string, unknown> {
  return {
    ranking: [],
    ranking_by_period: { '1D': [], '1W': [], '1M': [], '1Y': [] },
    meta: {
      supervisor_status: 'STANDBY',
      runtime_status: 'OK',
      status: 'OK',
      market_status: 'CLOSED',
      data_status: 'UNAVAILABLE',
      source_timestamp: now.toISOString(),
      ranking_updated_at: null,
      active_candidates: 0,
      coverage: null,
    },
    market: buildMarketStatusBody(now),
    revision: now.getTime(),
  };
}

// GET /data.json - combined snapshot endpoint for frontend polling
export default withCORS(async function handler(req: VercelRequest, res: VercelResponse) {
  setNoStore(res);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method && req.method !== 'GET') {
    res.status(405).json({ error: 'Metode tidak didukung' });
    return;
  }

  const now = new Date();

  try {
    const result = await collectRanking({
      limit: 100,
      offset: 0,
      deadlineMs: DEADLINE_MS,
    });

    if (!result.ok || result.rowsRaw.length === 0) {
      res.status(200).json(combinedPayload(now));
      return;
    }

    const marketBody = buildMarketStatusBody(now);

    const payload = {
      ranking: result.rowsRaw,
      ranking_by_period: result.rawByPeriod ?? { '1D': [], '1W': [], '1M': [], '1Y': [] },
      meta: {
        supervisor_status: 'RUNNING',
        runtime_status: 'OK',
        status: 'OK',
        market_status: marketBody.market_status,
        data_status: 'LIVE_VERIFIED',
        source_timestamp: now.toISOString(),
        ranking_updated_at: marketBody.checked_at,
        active_candidates: result.processedTotal,
        coverage: result.coverage ?? null,
      },
      market: marketBody,
      revision: now.getTime(),
    };

    res.status(200).json(payload);
  } catch (error) {
    console.error('[api/data] gagal:', error instanceof Error ? error.message : 'unknown');
    res.status(200).json(combinedPayload(now));
  }
});