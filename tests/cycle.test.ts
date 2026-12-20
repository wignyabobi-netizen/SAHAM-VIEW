import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BATCH_LIMIT,
  runRankingCycle,
  type FetchLike,
} from '../src/hooks/useSahamData.ts';
import { normalizeCoverage } from '../src/data/normalizers.ts';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

function candidate(symbol: string, period = '1D') {
  return {
    symbol,
    company_name: `PT ${symbol} Tbk`,
    rank: 1,
    buy_price: 1000,
    lot_buy: 100,
    sell_price: 1050,
    lot_sell: 100,
    verification_status: 'VERIFIED',
    verification_evidence_id: `ev-${symbol}`,
    verification_timestamp: '2026-12-18T02:00:00Z',
    validation_method: 'PUBLIC_SOURCE_CROSSCHECK_V1',
    data_status: 'END_OF_DAY',
    source: 'PUBLIC_EOD_PROVIDER',
    source_timestamp: '2026-12-18T02:00:00Z',
    fetch_timestamp: '2026-12-20T04:00:00Z',
    prediction_period: period,
    prediction_timestamp: '2026-12-20T04:00:00Z',
    reference_price_timestamp: '2026-12-18T02:00:00Z',
    accuracy: 0.6,
    accuracy_validation_id: `bt-${symbol}-${period}`,
    accuracy_method: 'WALK_FORWARD_BARRIER_5Y',
    accuracy_evaluated_at: '2026-12-20T04:00:00Z',
    accuracy_horizon: period,
    accuracy_sample_size: 30,
    successful_sample_count: 18,
    failed_sample_count: 12,
    dataset_reference: 'PUBLIC_EOD_PROVIDER 5y daily OHLCV',
    strategy_version: 'V1',
    evaluation_status: 'VALID',
    horizon_reached: true,
    leakage_free: true,
    no_lookahead_bias: true,
    score: 0.8,
    risk_reward: 1.5,
    evidence_strength: 'KUAT',
    candidate_status: 'KANDIDAT',
  };
}

function batchBody(args: {
  symbols: string[];
  offset: number;
  universeTotal: number;
  hasMore: boolean;
  nextOffset: number | null;
  processed?: number;
  failed?: number;
  error?: string | null;
}) {
  const byPeriod = { '1D': args.symbols.map((s) => candidate(s)), '1W': [], '1M': [], '1Y': [] };
  return {
    ranking: [],
    ranking_by_period: byPeriod,
    revision: Date.now(),
    meta: {
      supervisor_status: 'STANDBY',
      data_status: 'END_OF_DAY',
      data_source_status: 'PUBLIC_EOD_SOURCE',
      ranking_updated_at: '2026-12-20T04:00:00Z',
      source_timestamp: '2026-12-18T02:00:00Z',
      sources_used: ['Fixture Provider Uji'],
      coverage: {
        scope: 'PARTIAL_BATCH',
        status: 'PARTIAL',
        offset: args.offset,
        limit: BATCH_LIMIT,
        batch_requested: args.symbols.length,
        batch_processed: args.processed ?? args.symbols.length,
        batch_failed: args.failed ?? 0,
        universe_total: args.universeTotal,
        next_offset: args.nextOffset,
        has_more: args.hasMore,
        is_final_batch: !args.hasMore,
        full_coverage: false,
        partial: true,
        error: args.error ?? null,
        note: null,
      },
    },
  };
}

test('Siklus pagination penuh: offset 0, 24, 48 berurutan sampai habis, dedupe, coverage 50/50', async () => {
  const urls: string[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const progress: Array<{ processed: number; total: number | null; status: string }> = [];

  const fetchFn: FetchLike = async (url) => {
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    urls.push(url);
    await new Promise((r) => setTimeout(r, 5));
    inFlight -= 1;
    if (url.endsWith('offset=0')) {
      return jsonResponse(
        batchBody({
          symbols: Array.from({ length: 24 }, (_, i) => `S${String(i).padStart(3, '0')}`),
          offset: 0,
          universeTotal: 50,
          hasMore: true,
          nextOffset: 24,
        })
      );
    }
    if (url.endsWith('offset=24')) {
      // Sertakan satu duplikat simbol batch sebelumnya untuk menguji dedupe.
      return jsonResponse(
        batchBody({
          symbols: ['S000', ...Array.from({ length: 23 }, (_, i) => `T${String(i).padStart(3, '0')}`)],
          offset: 24,
          universeTotal: 50,
          hasMore: true,
          nextOffset: 48,
        })
      );
    }
    return jsonResponse(
      batchBody({
        symbols: ['U000', 'U001'],
        offset: 48,
        universeTotal: 50,
        hasMore: false,
        nextOffset: 50,
      })
    );
  };

  const result = await runRankingCycle({
    baseUrl: 'https://backend.test',
    fetchFn,
    sleep: async () => {},
    onProgress: (p) => progress.push({ processed: p.coverage.processedTotal, total: p.coverage.universeTotal, status: p.coverage.status }),
  });

  assert.equal(maxInFlight, 1, 'request harus berurutan tanpa tumpang tindih');
  assert.deepEqual(urls, [
    `https://backend.test/api/ranking?limit=${BATCH_LIMIT}&offset=0`,
    `https://backend.test/api/ranking?limit=${BATCH_LIMIT}&offset=24`,
    `https://backend.test/api/ranking?limit=${BATCH_LIMIT}&offset=48`,
  ]);
  assert.equal(result.aborted, false);
  assert.equal(result.ok, true);
  assert.equal(result.batchesCompleted, 3);
  assert.equal(result.processedTotal, 50);
  assert.equal(result.failedTotal, 0);
  assert.equal(result.coverage?.processedTotal, 50);
  assert.equal(result.coverage?.universeTotal, 50);
  assert.equal(result.coverage?.status, 'FULL_COVERAGE');
  assert.equal(result.coverage?.fullCoverage, true);
  assert.equal(result.coverage?.partial, false);
  assert.deepEqual(result.coverage?.sourcesUsed, ['Fixture Provider Uji']);
  assert.equal(result.rawByPeriod['1D'].length, 49, 'simbol duplikat S000 tidak boleh dihitung dua kali');
  assert.equal(result.rawByPeriod['1D'][0].symbol, 'S000');
  assert.deepEqual(progress.map((p) => p.processed), [24, 48, 50]);
  assert.equal(progress[0].status, 'PARTIAL');
  assert.equal(progress[2].status, 'FULL_COVERAGE');
});

test('Siklus batch gagal sementara: retry 429 lalu lanjut sampai selesai', async () => {
  let calls = 0;
  const delays: number[] = [];
  const fetchFn: FetchLike = async (url) => {
    calls += 1;
    if (calls === 1) return jsonResponse({ error: 'rate limited' }, 429);
    if (url.endsWith('offset=0')) {
      return jsonResponse(
        batchBody({ symbols: ['AAAA'], offset: 0, universeTotal: 2, hasMore: true, nextOffset: 24 })
      );
    }
    return jsonResponse(
      batchBody({ symbols: ['BBBB'], offset: 24, universeTotal: 2, hasMore: false, nextOffset: 25 })
    );
  };
  const result = await runRankingCycle({
    fetchFn,
    sleep: async (ms) => { delays.push(ms); },
  });
  assert.equal(calls, 3, '1 retry 429 + 2 batch sukses');
  assert.deepEqual(delays, [300]);
  assert.equal(result.coverage?.status, 'FULL_COVERAGE');
  assert.equal(result.processedTotal, 2);
  assert.equal(result.rawByPeriod['1D'].length, 2);
});

test('Siklus batch gagal total setelah retry: PARTIAL + alasan, data batch sebelumnya dipertahankan, tidak skip offset', async () => {
  const urls: string[] = [];
  let call = 0;
  const delays: number[] = [];
  const fetchFn: FetchLike = async (url) => {
    urls.push(url);
    call += 1;
    if (url.endsWith('offset=0')) {
      return jsonResponse(
        batchBody({ symbols: ['AAAA'], offset: 0, universeTotal: 5, hasMore: true, nextOffset: 24 })
      );
    }
    return jsonResponse(
      { error: 'sumber down', meta: { data_status: 'UNAVAILABLE', coverage: { status: 'PARTIAL' } } },
      503
    );
  };
  const result = await runRankingCycle({
    fetchFn,
    sleep: async (ms) => { delays.push(ms); },
  });
  assert.equal(urls.filter((u) => u.endsWith('offset=24')).length, 3, 'batch gagal di-retry maksimal 3 percobaan');
  assert.ok(!urls.some((u) => u.includes('offset=48')), 'offset berikutnya tidak boleh diproses setelah batch gagal total');
  assert.deepEqual(delays, [300, 600]);
  assert.equal(result.ok, false);
  assert.equal(result.batchesCompleted, 1);
  assert.equal(result.processedTotal, 1);
  assert.equal(result.rawByPeriod['1D'].length, 1);
  assert.equal(result.coverage?.status, 'PARTIAL');
  assert.equal(result.coverage?.partial, true);
  assert.equal(result.coverage?.fullCoverage, false);
  assert.match(String(result.coverage?.error), /gagal/i);
  assert.match(String(result.error), /gagal/i);
  assert.equal(result.coverage?.errorCode, 'HTTP_503');
});

test('Siklus 503 UNAVAILABLE (tanpa sumber sah): satu request, jujur UNAVAILABLE tanpa retry/seed', async () => {
  let calls = 0;
  const fetchFn: FetchLike = async () => {
    calls += 1;
    return jsonResponse(
      {
        ranking: [],
        ranking_by_period: { '1D': [], '1W': [], '1M': [], '1Y': [] },
        meta: {
          data_status: 'UNAVAILABLE',
          data_source_status: 'NO_APPROVED_PUBLIC_SOURCE',
          last_error: 'Tidak ada sumber data pasar publik yang lolos audit.',
          coverage: {
            scope: 'UNAVAILABLE',
            status: 'UNAVAILABLE',
            batch_requested: 0,
            batch_processed: 0,
            batch_failed: 0,
            has_more: false,
            full_coverage: false,
            partial: true,
            error: 'Tidak ada sumber data pasar publik yang lolos audit.',
          },
        },
      },
      503
    );
  };
  const result = await runRankingCycle({ fetchFn, sleep: async () => {} });
  assert.equal(calls, 1);
  assert.equal(result.backendReachable, true);
  assert.equal(result.unavailable, true);
  assert.equal(result.batchesCompleted, 0);
  assert.equal(result.coverage?.status, 'UNAVAILABLE');
  assert.equal(result.coverage?.fullCoverage, false);
  assert.match(String(result.error), /tidak ada sumber/i);
  assert.equal(result.rawByPeriod['1D'].length, 0);
});

test('Siklus berhenti saat signal dibatalkan (tab tersembunyi/unmount) tanpa request tambahan', async () => {
  const controller = new AbortController();
  let calls = 0;
  const fetchFn: FetchLike = async (url) => {
    calls += 1;
    if (url.endsWith('offset=0')) {
      controller.abort();
      return jsonResponse(
        batchBody({ symbols: ['AAAA'], offset: 0, universeTotal: 50, hasMore: true, nextOffset: 24 })
      );
    }
    return jsonResponse(batchBody({ symbols: ['BBBB'], offset: 24, universeTotal: 50, hasMore: false, nextOffset: 25 }));
  };
  const result = await runRankingCycle({ fetchFn, signal: controller.signal, sleep: async () => {} });
  assert.equal(calls, 1);
  assert.equal(result.aborted, true);
  assert.equal(result.batchesCompleted, 0);
  assert.equal(result.coverage, null);
});

test('Siklus fallback: respons HTML/network error -> backendReachable false agar hook memakai fallback statis', async () => {
  const htmlFetch: FetchLike = async () =>
    new Response('<!doctype html><html></html>', {
      status: 200,
      headers: { 'content-type': 'text/html' },
    });
  const r1 = await runRankingCycle({ fetchFn: htmlFetch, sleep: async () => {} });
  assert.equal(r1.backendReachable, false);
  assert.equal(r1.batchesCompleted, 0);

  const netFetch: FetchLike = async () => {
    throw new TypeError('Failed to fetch');
  };
  const r2 = await runRankingCycle({ fetchFn: netFetch, sleep: async () => {} });
  assert.equal(r2.backendReachable, false);
});

test('Coverage normalizer: membaca field snake_case dan menolak nilai rusak', () => {
  const c = normalizeCoverage({
    scope: 'PARTIAL_BATCH',
    status: 'PARTIAL',
    offset: 24,
    limit: 24,
    batch_requested: 24,
    batch_processed: 20,
    batch_failed: 4,
    universe_total: 500,
    processed_total: 44,
    has_more: true,
    is_final_batch: false,
    full_coverage: false,
    partial: true,
    error: 'Sebagian gagal',
    sources_used: ['Provider'],
  });
  assert.ok(c);
  assert.equal(c!.offset, 24);
  assert.equal(c!.batchProcessed, 20);
  assert.equal(c!.batchFailed, 4);
  assert.equal(c!.universeTotal, 500);
  assert.equal(c!.hasMore, true);
  assert.equal(c!.fullCoverage, false);
  assert.equal(c!.partial, true);
  assert.equal(normalizeCoverage('rusak'), null);
});
