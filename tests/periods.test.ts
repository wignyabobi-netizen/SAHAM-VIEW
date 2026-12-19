import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  extractAccuracyEvidence,
  formatAccuracyCell,
  parsePredictionPeriod,
} from '../src/data/normalizers.ts';
import {
  calculateNetTargetChangePct,
  calculateTargetChangePct,
  INTERNAL_MIN_TARGET_PCT,
  meetsPeriodThreshold,
  normalizePeriodRankings,
  PERIOD_LABELS,
} from '../src/data/periods.ts';
import { resolveInitialSnapshot } from '../src/hooks/useSahamData.ts';
import type { FetchLike } from '../src/hooks/useSahamData.ts';
import type { RawCandidateInput } from '../src/types/ranking.ts';

function makeCandidate(overrides: Partial<RawCandidateInput> = {}): RawCandidateInput {
  return {
    symbol: 'BBCA',
    company_name: 'Bank Central Asia Tbk',
    prediction_period: '1D',
    buy_price: 10000,
    sell_price: 10300, // +3%
    verification_status: 'VERIFIED',
    verification_evidence_id: 'ver-101',
    verification_timestamp: '2026-12-19T02:00:00Z',
    validation_method: 'MODEL_CHECK',
    data_status: 'HISTORICAL',
    source: 'IDX_EOD',
    source_timestamp: '2026-12-19T02:00:00Z',
    prediction_timestamp: '2026-12-19T02:00:00Z',
    reference_price_timestamp: '2026-12-19T01:59:00Z',
    ...overrides,
  };
}

function makeAccuracyFields(overrides: Partial<RawCandidateInput> = {}): Partial<RawCandidateInput> {
  return {
    accuracy: 0.75,
    accuracy_validation_id: 'val-101',
    accuracy_method: 'WALK_FORWARD_OOS',
    accuracy_evaluated_at: '2026-12-18T10:00:00Z',
    accuracy_horizon: '1D',
    accuracy_sample_size: 40,
    successful_sample_count: 30,
    failed_sample_count: 10,
    dataset_reference: 'idx-oos-2025-2026',
    evaluation_status: 'VALID',
    horizon_reached: true,
    leakage_free: true,
    ...overrides,
  };
}

test('Period 1: Target price change calculation matches exact formula for all 4 periods', () => {
  assert.equal(PERIOD_LABELS['1D'], '1 hari');
  assert.equal(PERIOD_LABELS['1W'], '1 minggu');
  assert.equal(PERIOD_LABELS['1M'], '1 bulan');
  assert.equal(PERIOD_LABELS['1Y'], '1 tahun');

  assert.equal(INTERNAL_MIN_TARGET_PCT['1D'], 2);
  assert.equal(INTERNAL_MIN_TARGET_PCT['1W'], 5);
  assert.equal(INTERNAL_MIN_TARGET_PCT['1M'], 10);
  assert.equal(INTERNAL_MIN_TARGET_PCT['1Y'], 20);

  assert.equal(calculateTargetChangePct(1000, 1020), 2);
  assert.equal(calculateTargetChangePct(1000, 1050), 5);
  assert.equal(calculateTargetChangePct(1000, 1100), 10);
  assert.equal(calculateTargetChangePct(1000, 1200), 20);
  assert.equal(calculateTargetChangePct(0, 100), null);
  assert.equal(calculateTargetChangePct('1.000', 1200), null);

  // Transaction cost config reduces net target change accurately
  const net = calculateNetTargetChangePct(1000, 1025, { buyFeePct: 0.15, sellFeePct: 0.25 });
  assert.ok(net !== null);
  assert.ok(net < 2.5 && net > 2.0);
});

test('Period 2: Candidates below minimum threshold (including after fees) are rejected', () => {
  assert.equal(meetsPeriodThreshold('1D', 1000, 1019), false);
  assert.equal(meetsPeriodThreshold('1D', 1000, 1020), true);
  assert.equal(meetsPeriodThreshold('1W', 1000, 1049), false);
  assert.equal(meetsPeriodThreshold('1W', 1000, 1050), true);
  assert.equal(meetsPeriodThreshold('1M', 1000, 1099), false);
  assert.equal(meetsPeriodThreshold('1M', 1000, 1100), true);
  assert.equal(meetsPeriodThreshold('1Y', 1000, 1199), false);
  assert.equal(meetsPeriodThreshold('1Y', 1000, 1200), true);

  // +2.2% gross falls below 2% after 0.15% buy + 0.25% sell fee
  assert.equal(
    meetsPeriodThreshold('1D', 1000, 1022, { buyFeePct: 0.15, sellFeePct: 0.25 }),
    false
  );

  const res = normalizePeriodRankings({
    ranking_by_period: {
      '1D': [
        makeCandidate({ symbol: 'LOW1D', prediction_period: '1D', buy_price: 1000, sell_price: 1015 }),
        makeCandidate({ symbol: 'OK1D', prediction_period: '1D', buy_price: 1000, sell_price: 1025 }),
      ],
      '1W': [
        makeCandidate({ symbol: 'LOW1W', prediction_period: '1W', buy_price: 1000, sell_price: 1040 }),
        makeCandidate({ symbol: 'OK1W', prediction_period: '1W', buy_price: 1000, sell_price: 1060 }),
      ],
      '1M': [
        makeCandidate({ symbol: 'LOW1M', prediction_period: '1M', buy_price: 1000, sell_price: 1090 }),
      ],
      '1Y': [
        makeCandidate({ symbol: 'LOW1Y', prediction_period: '1Y', buy_price: 1000, sell_price: 1180 }),
      ],
    },
  });

  assert.deepEqual(res.rankingsByPeriod['1D'].map((r) => r.ticker), ['OK1D']);
  assert.equal(res.statsByPeriod['1D'].rejectedBelowThreshold, 1);
  assert.deepEqual(res.rankingsByPeriod['1W'].map((r) => r.ticker), ['OK1W']);
  assert.equal(res.statsByPeriod['1W'].rejectedBelowThreshold, 1);
  assert.equal(res.rankingsByPeriod['1M'].length, 0);
  assert.equal(res.rankingsByPeriod['1Y'].length, 0);
});

test('Period 3: Four periods stay strictly separated and rank by quality, not target % alone', () => {
  const res = normalizePeriodRankings({
    ranking_by_period: {
      '1D': [
        // Higher target % (+8%) but LOWER quality score (60)
        makeCandidate({
          symbol: 'HIGHPCT',
          prediction_period: '1D',
          buy_price: 1000,
          sell_price: 1080,
          score: 60,
          ...makeAccuracyFields({ accuracy_horizon: '1D', accuracy: 0.6, successful_sample_count: 24, failed_sample_count: 16 }),
        }),
        // Lower target % (+3%) but HIGHER quality score (90) and higher verified accuracy (80%)
        makeCandidate({
          symbol: 'HIGHQUAL',
          prediction_period: '1D',
          buy_price: 1000,
          sell_price: 1030,
          score: 90,
          ...makeAccuracyFields({ accuracy_horizon: '1D', accuracy: 0.8, successful_sample_count: 32, failed_sample_count: 8 }),
        }),
      ],
      '1M': [
        // Same ticker can appear in a different period independently
        makeCandidate({
          symbol: 'HIGHQUAL',
          prediction_period: '1M',
          buy_price: 1000,
          sell_price: 1150,
          score: 88,
          ...makeAccuracyFields({ accuracy_horizon: '1M', accuracy: 0.75 }),
        }),
      ],
    },
  });

  assert.deepEqual(res.rankingsByPeriod['1D'].map((r) => r.ticker), ['HIGHQUAL', 'HIGHPCT']);
  assert.deepEqual(res.rankingsByPeriod['1D'].map((r) => r.rank), [1, 2]);
  assert.deepEqual(res.rankingsByPeriod['1M'].map((r) => r.ticker), ['HIGHQUAL']);
  assert.equal(res.rankingsByPeriod['1M'][0].rank, 1);
  assert.equal(res.rankingsByPeriod['1W'].length, 0);
  assert.equal(res.rankingsByPeriod['1Y'].length, 0);
});

test('Period 4: Flat ranking requires valid period and rejects future price leakage', () => {
  const res = normalizePeriodRankings({
    ranking: [
      makeCandidate({ symbol: 'NOPER', prediction_period: null, buy_price: 1000, sell_price: 1500 }),
      makeCandidate({
        symbol: 'LEAK',
        prediction_period: '1D',
        buy_price: 1000,
        sell_price: 1050,
        prediction_timestamp: '2026-12-19T02:00:00Z',
        reference_price_timestamp: '2026-12-19T03:00:00Z', // future!
      }),
      makeCandidate({ symbol: 'VALID1Y', prediction_period: '1 tahun', buy_price: 1000, sell_price: 1250 }),
    ],
  });

  assert.equal(res.unassignedRejected, 1);
  assert.equal(res.statsByPeriod['1D'].rejectedFutureLeakage, 1);
  assert.equal(res.rankingsByPeriod['1D'].length, 0);
  assert.deepEqual(res.rankingsByPeriod['1Y'].map((r) => r.ticker), ['VALID1Y']);
});

test('Period 5: Accuracy keeps legacy rules, blocks horizon mismatch, and ignores immature predictions', () => {
  assert.equal(parsePredictionPeriod('1 hari'), '1D');
  assert.equal(parsePredictionPeriod('1 minggu'), '1W');
  assert.equal(parsePredictionPeriod('1 bulan'), '1M');
  assert.equal(parsePredictionPeriod('1 tahun'), '1Y');

  const ev1D = extractAccuracyEvidence(makeAccuracyFields({ accuracy_horizon: '1D' }));
  // Same horizon -> exact legacy output
  const matched = formatAccuracyCell(0.75, ev1D, { expectedPeriod: '1D' });
  assert.equal(matched.measured, true);
  assert.equal(matched.display, '75% (n=40)');

  // Horizon mismatch (1D accuracy used for 1W candidate) -> rejected as unmeasured
  const mismatched = formatAccuracyCell(0.75, ev1D, { expectedPeriod: '1W' });
  assert.equal(mismatched.measured, false);
  assert.equal(mismatched.horizonMismatch, true);
  assert.equal(mismatched.display, 'BELUM TERUKUR');

  // Immature prediction (horizon_reached: false) -> unmeasured
  const evUnreached = extractAccuracyEvidence(makeAccuracyFields({ horizon_reached: false }));
  assert.equal(formatAccuracyCell(0.75, evUnreached, { expectedPeriod: '1D' }).display, 'BELUM TERUKUR');

  // Maturity timestamp strictly after evaluation timestamp -> unmeasured
  const unmatured = formatAccuracyCell(0.75, ev1D, {
    expectedPeriod: '1D',
    maturityTimestamp: '2026-12-20T10:00:00Z', // after evaluated_at 2026-12-18
  });
  assert.equal(unmatured.measured, false);
  assert.equal(unmatured.display, 'BELUM TERUKUR');

  // Pending outcome status -> unmeasured
  const pending = formatAccuracyCell(0.75, ev1D, {
    expectedPeriod: '1D',
    evaluationOutcome: 'PENDING',
  });
  assert.equal(pending.measured, false);
  assert.equal(pending.display, 'BELUM TERUKUR');
});

test('Period 6: public/rankings.json export is valid JSON with honest empty 4-period buckets', () => {
  const raw = fs.readFileSync('public/rankings.json', 'utf8');
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  assert.deepEqual(parsed.ranking, []);
  const byPeriod = parsed.ranking_by_period as Record<string, unknown[]>;
  assert.deepEqual(byPeriod['1D'], []);
  assert.deepEqual(byPeriod['1W'], []);
  assert.deepEqual(byPeriod['1M'], []);
  assert.deepEqual(byPeriod['1Y'], []);
  const meta = parsed.meta as Record<string, unknown>;
  assert.equal(meta.supervisor_status, 'UNKNOWN');
  assert.equal(meta.data_status, 'UNAVAILABLE');
  const exp = parsed.export as Record<string, unknown>;
  assert.equal(exp.mode, 'STATIC_EXPORT');
  assert.equal(exp.status, 'EMPTY');
  assert.equal(exp.exported_at, null);
});

test('Period 7: Frontend resolver reads ranking_by_period from static export without SSE or LIVE label', async () => {
  const fetchFn: FetchLike = async (url) => {
    if (url === '/rankings.json') {
      return new Response(
        JSON.stringify({
          ranking: [],
          ranking_by_period: {
            '1D': [
              makeCandidate({
                symbol: 'SMPL1',
                prediction_period: '1D',
                buy_price: 5000,
                sell_price: 5200,
                data_status: 'LIVE_VERIFIED',
                ...makeAccuracyFields({ accuracy_horizon: '1D' }),
              }),
            ],
            '1W': [
              makeCandidate({
                symbol: 'SMPLW',
                prediction_period: '1W',
                buy_price: 2000,
                sell_price: 2150,
                data_status: 'END_OF_DAY',
                // Mismatched 1D accuracy must NOT leak into 1W
                ...makeAccuracyFields({ accuracy_horizon: '1D' }),
              }),
            ],
            '1M': [],
            '1Y': [],
          },
          meta: {
            supervisor_status: 'UNKNOWN',
            market_status: 'CLOSED',
            data_status: 'LIVE_VERIFIED',
          },
          export: {
            mode: 'STATIC_EXPORT',
            status: 'READY',
            exported_at: '2026-12-19T05:00:00Z',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    throw new TypeError('Offline');
  };

  const res = await resolveInitialSnapshot({ fetchFn });
  assert.equal(res.sourceMode, 'STATIC_EXPORT');
  assert.equal(res.shouldOpenStream, false);
  assert.equal(res.meta.dataStatus, 'HISTORICAL');
  assert.equal(res.rankingsByPeriod['1D'].length, 1);
  assert.equal(res.rankingsByPeriod['1D'][0].dataStatus, 'HISTORICAL');
  assert.equal(res.rankingsByPeriod['1D'][0].accuracyMeasured, true);
  assert.equal(res.rankingsByPeriod['1D'][0].accuracy, '75% (n=40)');
  assert.equal(res.rankingsByPeriod['1W'].length, 1);
  assert.equal(res.rankingsByPeriod['1W'][0].accuracyMeasured, false);
  assert.equal(res.rankingsByPeriod['1W'][0].accuracyHorizonMismatch, true);
});

test('Period 8: Public RankingTable hides Potensi Profit and internal target thresholds', () => {
  const tableSrc = fs.readFileSync('src/components/RankingTable.tsx', 'utf8');
  assert.equal(/potensi\s+profit/i.test(tableSrc), false);
  assert.equal(/INTERNAL_MIN_TARGET_PCT/.test(tableSrc), false);
  assert.equal(/>\s*2%\s*</.test(tableSrc), false);
  assert.equal(/>\s*5%\s*</.test(tableSrc), false);
  assert.equal(/>\s*10%\s*</.test(tableSrc), false);
  assert.equal(/>\s*20%\s*</.test(tableSrc), false);
  // Ranking and Analisis OpenCode columns removed; 8 required column headers exist
  assert.equal(/>\s*Ranking\s*</.test(tableSrc), false);
  assert.equal(/>\s*Analisis OpenCode\s*</.test(tableSrc), false);
  assert.match(tableSrc, /const COLUMN_COUNT = 8/);
  assert.match(tableSrc, />\s*Nama saham\s*</);
  assert.match(tableSrc, />\s*Prediksi\s*</);
  assert.match(tableSrc, />\s*Harga beli\s*</);
  assert.match(tableSrc, />\s*Harga jual\s*</);
  assert.match(tableSrc, />\s*Skor kandidat\s*</);
  assert.match(tableSrc, />\s*Kekuatan bukti\s*</);
  assert.match(tableSrc, />\s*Status kandidat\s*</);
  assert.match(tableSrc, />\s*Keakuratan\s*</);
});
