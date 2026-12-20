import type { VercelRequest, VercelResponse } from '@vercel/node';
import { withCORS } from './cors.js';
import { collectRanking } from './_lib/collector.js';
import { setNoStore } from './_lib/http.js';
import { computeMarketStatus } from './_lib/status.js';

const DEADLINE_MS = 7500;

function unavailablePayload(now: Date) {
  const revision = now.getTime();
  return {
    ranking: [],
    ranking_by_period: { '1D': [], '1W': [], '1M': [], '1Y': [] },
    meta: {
      supervisor_status: 'STANDBY',
      runtime_status: 'OK',
      status: 'OK',
      market_status: computeMarketStatus(now),
      data_status: 'UNAVAILABLE',
      data_source_status: 'UNAVAILABLE',
      ranking_updated_at: null,
      source_timestamp: null,
      fetch_timestamp: now.toISOString(),
      timestamp: now.toISOString(),
      active_candidates: 0,
      coverage: {
        scope: 'UNAVAILABLE',
        note: 'Terjadi kesalahan internal saat screening; tidak ada data yang dikarang.',
      },
    },
    revision,
  };
}

// GET /api/ranking - screening on-demand (ephemeral, tanpa penyimpanan hasil).
export default withCORS(async function handler(req: VercelRequest, res: VercelResponse) {
  setNoStore(res);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method && req.method !== 'GET') {
    res.status(405).json({ error: 'Metode tidak didukung' });
    return;
  }

  const query = (req.query ?? {}) as Record<string, unknown>;
  const symbolRaw = typeof query.symbol === 'string' ? query.symbol : undefined;

  try {
    const result = await collectRanking({
      limit: query.limit,
      offset: query.offset,
      cursor: query.cursor,
      symbol: symbolRaw,
      deadlineMs: DEADLINE_MS,
    });
    res.status(result.httpStatus).json(result.payload);
  } catch (error) {
    // Hanya pesan error yang dicatat; isi data pasar tidak pernah masuk log.
    console.error('[api/ranking] gagal:', error instanceof Error ? error.message : 'unknown');
    res.status(503).json(unavailablePayload(new Date()));
  }
});
