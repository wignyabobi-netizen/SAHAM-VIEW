import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EMPTY_META,
  getDataSourceLabel,
  normalizeExportMeta,
  sanitizeStaticDataStatus,
} from '../src/data/normalizers.ts';
import { resolveInitialSnapshot } from '../src/hooks/useSahamData.ts';
import type { FetchLike } from '../src/hooks/useSahamData.ts';
import type { RawCandidateInput } from '../src/types/ranking.ts';

function makeValidCandidate(overrides: Partial<RawCandidateInput> = {}): RawCandidateInput {
  return {
    symbol: 'TEST',
    rank: 1,
    buy_price: 9800,
    lot_buy: 100,
    sell_price: 10200,
    lot_sell: 100,
    verification_status: 'VERIFIED',
    verification_evidence_id: 'ver-001',
    verification_timestamp: '2026-12-18T02:00:00Z',
    validation_method: 'MULTI_AGENT_CHECK',
    data_status: 'LIVE_VERIFIED',
    source: 'IDX_FEED',
    source_timestamp: '2026-12-18T02:01:00Z',
    fetch_timestamp: '2026-12-18T02:01:02Z',
    ranking_change: 'NEW',
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

function htmlResponse(status = 200): Response {
  return new Response('<!doctype html><html><body>SPA</body></html>', {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });
}

function createOfflineApiFetch(staticHandler: () => Response | Promise<Response>): FetchLike {
  return async (url: string) => {
    if (url === '/rankings.json') {
      return staticHandler();
    }
    throw new TypeError('Failed to fetch');
  };
}

test('Scenario 1: API succeeds -> LIVE_API mode and SSE enabled', async () => {
  const fetchFn: FetchLike = async (url) => {
    if (url === '/api/ranking') {
      return jsonResponse({
        ranking: [makeValidCandidate({ symbol: 'LIVE1' })],
        meta: {
          supervisor_status: 'RUNNING',
          market_status: 'OPEN',
          data_status: 'LIVE_VERIFIED',
          ranking_updated_at: '2026-12-19T02:00:00Z',
          source_timestamp: '2026-12-19T02:00:00Z',
          ranking_revision: 5,
        },
      });
    }
    if (url === '/api/system/status') {
      return jsonResponse({ supervisor_status: 'RUNNING' });
    }
    if (url === '/api/market/status') {
      return jsonResponse({ market_status: 'OPEN' });
    }
    if (url === '/health') {
      return jsonResponse({ status: 'ok' });
    }
    return jsonResponse({}, 404);
  };

  const res = await resolveInitialSnapshot({ fetchFn });
  assert.equal(res.sourceMode, 'LIVE_API');
  assert.equal(res.shouldOpenStream, true);
  assert.equal(res.backendReachable, true);
  assert.equal(res.rows.length, 1);
  assert.equal(res.rows[0].ticker, 'LIVE1');
  assert.equal(res.rows[0].dataStatus, 'LIVE_VERIFIED');
  assert.equal(getDataSourceLabel(res.meta), 'DATA LIVE API');
});

test('Scenario 2: API offline (or SPA HTML 200) -> falls back to /rankings.json without SSE', async () => {
  const fetchFn: FetchLike = async (url) => {
    if (url === '/rankings.json') {
      return jsonResponse({
        ranking: [makeValidCandidate({ symbol: 'STAT1', data_status: 'END_OF_DAY' })],
        meta: {
          supervisor_status: 'UNKNOWN',
          market_status: 'CLOSED',
          data_status: 'END_OF_DAY',
          ranking_updated_at: '2026-12-18T10:00:00Z',
          source_timestamp: '2026-12-18T09:59:00Z',
          active_candidates: 1,
        },
        export: {
          mode: 'STATIC_EXPORT',
          status: 'READY',
          exported_at: '2026-12-18T10:05:00Z',
          note: 'Snapshot penutupan pasar.',
        },
      });
    }
    return htmlResponse(200);
  };

  const res = await resolveInitialSnapshot({ fetchFn });
  assert.equal(res.sourceMode, 'STATIC_EXPORT');
  assert.equal(res.shouldOpenStream, false);
  assert.equal(res.backendReachable, false);
  assert.equal(res.meta.streamConnectionStatus, 'DISCONNECTED');
  assert.equal(res.meta.supervisorStatus, 'UNKNOWN');
  assert.equal(res.rows.length, 1);
  assert.equal(res.rows[0].ticker, 'STAT1');
  assert.equal(getDataSourceLabel(res.meta), 'DATA EKSPOR STATIS');
});

test('Scenario 3: /rankings.json with empty array -> honest empty state and DATA BELUM TERSEDIA', async () => {
  const fetchFn = createOfflineApiFetch(() =>
    jsonResponse({
      ranking: [],
      meta: {
        supervisor_status: 'UNKNOWN',
        market_status: 'UNKNOWN',
        data_status: 'UNAVAILABLE',
        ranking_updated_at: null,
        source_timestamp: null,
        active_candidates: 0,
      },
      export: {
        mode: 'STATIC_EXPORT',
        status: 'EMPTY',
        exported_at: null,
        note: 'Belum ada snapshot aktual dari backend SAHAM-Intelligence.',
      },
    })
  );

  const res = await resolveInitialSnapshot({ fetchFn });
  assert.equal(res.sourceMode, 'UNAVAILABLE');
  assert.equal(res.shouldOpenStream, false);
  assert.equal(res.rows.length, 0);
  assert.equal(res.stats.verifiedCount, 0);
  assert.equal(res.meta.supervisorStatus, 'UNKNOWN');
  assert.equal(res.meta.dataStatus, 'UNAVAILABLE');
  assert.equal(res.meta.exportMeta?.exportedAt, null);
  assert.equal(getDataSourceLabel(res.meta), 'DATA BELUM TERSEDIA');
});

test('Scenario 4: /rankings.json not found (404) -> empty state with honest error message', async () => {
  const fetchFn = createOfflineApiFetch(() => jsonResponse({ error: 'Not found' }, 404));

  const res = await resolveInitialSnapshot({ fetchFn });
  assert.equal(res.sourceMode, 'UNAVAILABLE');
  assert.equal(res.shouldOpenStream, false);
  assert.equal(res.meta.streamConnectionStatus, 'OFFLINE');
  assert.equal(res.rows.length, 0);
  assert.match(res.meta.lastError ?? '', /404/);
  assert.equal(getDataSourceLabel(res.meta), 'DATA BELUM TERSEDIA');
});

test('Scenario 5: malformed/broken JSON in /rankings.json -> handled safely with error', async () => {
  const fetchFnSyntax = createOfflineApiFetch(
    () =>
      new Response('{broken-json', {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
  );
  const resSyntax = await resolveInitialSnapshot({ fetchFn: fetchFnSyntax });
  assert.equal(resSyntax.sourceMode, 'UNAVAILABLE');
  assert.equal(resSyntax.rows.length, 0);
  assert.match(resSyntax.meta.lastError ?? '', /JSON tidak valid/i);

  const fetchFnShape = createOfflineApiFetch(() => jsonResponse({ foo: 'bar' }));
  const resShape = await resolveInitialSnapshot({ fetchFn: fetchFnShape });
  assert.equal(resShape.sourceMode, 'UNAVAILABLE');
  assert.equal(resShape.rows.length, 0);
  assert.match(resShape.meta.lastError ?? '', /array ranking/i);
});

test('Scenario 6: unverified candidate inside /rankings.json is strictly rejected', async () => {
  const fetchFn = createOfflineApiFetch(() =>
    jsonResponse({
      ranking: [
        makeValidCandidate({ symbol: 'NOVER', verification_status: null }),
        makeValidCandidate({ symbol: 'ACTV', verification_status: 'ACTIVE' }),
        makeValidCandidate({ symbol: 'GOOD', data_status: 'HISTORICAL' }),
      ],
      meta: { data_status: 'HISTORICAL' },
      export: { mode: 'STATIC_EXPORT', status: 'READY', exported_at: '2026-12-18T12:00:00Z' },
    })
  );

  const res = await resolveInitialSnapshot({ fetchFn });
  assert.equal(res.stats.totalReceived, 3);
  assert.equal(res.stats.verifiedCount, 1);
  assert.equal(res.stats.rejectedCount, 2);
  assert.equal(res.rows[0].ticker, 'GOOD');
});

test('Scenario 7: candidate accuracy without evidence in /rankings.json stays BELUM TERUKUR', async () => {
  const fetchFn = createOfflineApiFetch(() =>
    jsonResponse({
      ranking: [makeValidCandidate({ symbol: 'ACC1', accuracy: 92, data_status: 'HISTORICAL' })],
      meta: { data_status: 'HISTORICAL' },
      export: { mode: 'STATIC_EXPORT', status: 'READY', exported_at: '2026-12-18T12:00:00Z' },
    })
  );

  const res = await resolveInitialSnapshot({ fetchFn });
  assert.equal(res.rows.length, 1);
  assert.equal(res.rows[0].accuracy, 'BELUM TERUKUR');
  assert.equal(res.rows[0].accuracyMeasured, false);
});

test('Scenario 8: static data claiming LIVE_VERIFIED is NEVER labeled LIVE or DATA LIVE API', async () => {
  assert.equal(sanitizeStaticDataStatus('LIVE_VERIFIED'), 'HISTORICAL');

  const fetchFn = createOfflineApiFetch(() =>
    jsonResponse({
      ranking: [makeValidCandidate({ symbol: 'NOTLIVE', data_status: 'LIVE_VERIFIED' })],
      meta: {
        supervisor_status: 'UNKNOWN',
        market_status: 'CLOSED',
        data_status: 'LIVE_VERIFIED',
      },
      export: {
        mode: 'STATIC_EXPORT',
        status: 'READY',
        exported_at: '2026-12-18T12:00:00Z',
      },
    })
  );

  const res = await resolveInitialSnapshot({ fetchFn });
  assert.equal(res.sourceMode, 'STATIC_EXPORT');
  assert.equal(res.meta.dataStatus, 'HISTORICAL');
  assert.equal(res.rows[0].dataStatus, 'HISTORICAL');
  assert.equal(getDataSourceLabel(res.meta), 'DATA EKSPOR STATIS');
  assert.notEqual(getDataSourceLabel(res.meta), 'DATA LIVE API');
});

test('Scenario 9: empty or invalid exported_at stays null without inventing timestamp', () => {
  const empty = normalizeExportMeta({ mode: 'STATIC_EXPORT', status: 'EMPTY', exported_at: null });
  assert.equal(empty?.exportedAt, null);

  const invalid = normalizeExportMeta({
    mode: 'STATIC_EXPORT',
    status: 'READY',
    exported_at: 'not-a-timestamp',
  });
  assert.equal(invalid?.exportedAt, null);
});

test('Scenario 10: actual export metadata is preserved and stale snapshot does not overwrite newer state', async () => {
  const newerMeta = {
    ...EMPTY_META,
    revision: 10,
    rankingUpdatedAt: '2026-12-19T05:00:00Z',
    dataSourceMode: 'STATIC_EXPORT' as const,
  };

  const olderStaticFetch = createOfflineApiFetch(() =>
    jsonResponse({
      ranking: [makeValidCandidate({ symbol: 'OLD1', data_status: 'HISTORICAL' })],
      meta: {
        supervisor_status: 'UNKNOWN',
        data_status: 'HISTORICAL',
        ranking_updated_at: '2026-12-18T05:00:00Z',
        ranking_revision: 4,
      },
      export: {
        mode: 'STATIC_EXPORT',
        status: 'READY',
        exported_at: '2026-12-18T05:05:00Z',
        note: 'Snapshot lama',
      },
    })
  );

  const skipped = await resolveInitialSnapshot({
    fetchFn: olderStaticFetch,
    currentMeta: newerMeta,
    currentRowCount: 1,
  });
  assert.equal(skipped.skippedStale, true);

  const staleStatusFetch = createOfflineApiFetch(() =>
    jsonResponse({
      ranking: [],
      meta: {
        supervisor_status: 'UNKNOWN',
        market_status: 'CLOSED',
        data_status: 'STALE',
        ranking_updated_at: '2026-12-19T06:00:00Z',
      },
      export: {
        mode: 'STATIC_EXPORT',
        status: 'READY',
        exported_at: '2026-12-19T06:05:00Z',
        note: 'Data sudah kedaluwarsa.',
      },
    })
  );

  const staleRes = await resolveInitialSnapshot({ fetchFn: staleStatusFetch });
  assert.equal(staleRes.sourceMode, 'STALE');
  assert.equal(staleRes.meta.exportMeta?.exportedAt, '2026-12-19T06:05:00Z');
  assert.equal(staleRes.meta.exportMeta?.note, 'Data sudah kedaluwarsa.');
  assert.equal(getDataSourceLabel(staleRes.meta), 'DATA KEDALUWARSA');
});

test('Scenario 11: API EOD data is never labeled LIVE', async () => {
  const fetchFn: FetchLike = async (url) => {
    if (url === '/api/ranking') {
      return jsonResponse({
        ranking: [],
        ranking_by_period: { '1D': [], '1W': [], '1M': [], '1Y': [] },
        meta: {
          supervisor_status: 'STANDBY',
          market_status: 'CLOSED',
          data_status: 'END_OF_DAY',
          data_source_status: 'PUBLIC_EOD_SOURCE',
          ranking_updated_at: '2026-12-20T04:00:00Z',
          source_timestamp: '2026-12-18T02:00:00Z',
        },
      });
    }
    if (url === '/api/system/status') return jsonResponse({ supervisor_status: 'STANDBY' });
    if (url === '/api/market/status') return jsonResponse({ market_status: 'CLOSED' });
    if (url === '/health') return jsonResponse({ status: 'OK' });
    return jsonResponse({}, 404);
  };

  const res = await resolveInitialSnapshot({ fetchFn });
  assert.equal(res.meta.dataStatus, 'END_OF_DAY');
  assert.notEqual(getDataSourceLabel(res.meta), 'DATA LIVE API');
  assert.equal(getDataSourceLabel(res.meta), 'DATA API PUBLIK');
});
