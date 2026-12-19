import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  applyAnalysesToPeriodMap,
  doesAnalysisMatchCandidate,
  isIncomingAnalysisStale,
  limitNarrativeSentences,
  mergeAnalysisSafe,
  normalizeOpenCodeAnalysis,
  UNAVAILABLE_ANALYSIS_LABEL,
} from '../src/data/opencodeAnalysis.ts';
import { normalizePeriodRankings } from '../src/data/periods.ts';
import type { RawCandidateInput, RawOpenCodeAnalysis } from '../src/types/ranking.ts';

function makeCandidate(overrides: Partial<RawCandidateInput> = {}): RawCandidateInput {
  return {
    prediction_id: 'pred-bbca-1d-001',
    symbol: 'BBCA',
    company_name: 'Bank Central Asia Tbk',
    prediction_period: '1D',
    buy_price: 10000,
    sell_price: 10300,
    score: 84.5,
    evidence_strength: 'KUAT',
    candidate_status: 'KANDIDAT_TERVERIFIKASI',
    verification_status: 'VERIFIED',
    verification_evidence_id: 'ver-201',
    verification_timestamp: '2026-12-19T02:00:00Z',
    validation_method: 'MODEL_CHECK',
    data_status: 'HISTORICAL',
    source: 'IDX_EOD',
    source_timestamp: '2026-12-19T02:00:00Z',
    ...overrides,
  };
}

function makeAnalysis(overrides: Partial<RawOpenCodeAnalysis> = {}): RawOpenCodeAnalysis {
  return {
    prediction_id: 'pred-bbca-1d-001',
    symbol: 'BBCA',
    prediction_period: '1D',
    source: 'OPENCODE',
    generated_at: '2026-12-19T02:10:00Z',
    updated_at: '2026-12-19T02:15:00Z',
    revision: 2,
    summary: 'Kandidat terdeteksi pada data penutupan. Bukti pendukung terbatas pada data yang tersedia. Risiko volatilitas tetap perlu dicermati.',
    detection_reason: 'Terdeteksi pada screening periode 1 hari.',
    supporting_evidence: 'Data harga acuan dan estimasi tersedia dan terverifikasi.',
    risk_factors: 'Pergerakan pasar dapat menyimpang dari estimasi.',
    conclusion: 'Perlu dipantau dengan kesadaran risiko.',
    evidence_sufficient: true,
    facts: ['Harga acuan 10.000'],
    model_interpretation: 'Model mengidentifikasi potensi kenaikan sesuai horizon.',
    uncertainty: 'Sampel historis terbatas.',
    ...overrides,
  };
}

test('OpenCode 1: Narrative matches strictly by ticker, prediction period, and prediction_id', () => {
  const res = normalizePeriodRankings({
    ranking_by_period: {
      '1D': [makeCandidate({ prediction_id: 'pred-1d', symbol: 'BBCA', prediction_period: '1D' })],
      '1W': [makeCandidate({ prediction_id: 'pred-1w', symbol: 'BBCA', prediction_period: '1W', sell_price: 10700 })],
    },
    opencode_analyses: [
      makeAnalysis({
        prediction_id: 'pred-1d',
        symbol: 'BBCA',
        prediction_period: '1D',
        summary: 'Narasi khusus 1 hari.',
      }),
      makeAnalysis({
        prediction_id: 'pred-1w',
        symbol: 'BBCA',
        prediction_period: '1W',
        summary: 'Narasi khusus 1 minggu.',
      }),
    ],
  });

  assert.equal(res.rankingsByPeriod['1D'][0].openCodeAnalysis?.summary, 'Narasi khusus 1 hari.');
  assert.equal(res.rankingsByPeriod['1W'][0].openCodeAnalysis?.summary, 'Narasi khusus 1 minggu.');
});

test('OpenCode 2: Mismatched ticker, period, or prediction_id never cross-contaminates', () => {
  const res = normalizePeriodRankings({
    ranking_by_period: {
      '1D': [makeCandidate({ prediction_id: 'pred-1d', symbol: 'BBCA', prediction_period: '1D' })],
    },
    opencode_analyses: [
      makeAnalysis({ prediction_id: 'pred-other', symbol: 'BBCA', prediction_period: '1D', summary: 'Salah ID.' }),
      makeAnalysis({ prediction_id: 'pred-1d', symbol: 'BBRI', prediction_period: '1D', summary: 'Salah ticker.' }),
      makeAnalysis({ prediction_id: 'pred-1d', symbol: 'BBCA', prediction_period: '1M', summary: 'Salah periode.' }),
    ],
  });

  assert.equal(res.rankingsByPeriod['1D'][0].openCodeAnalysis, null);
  assert.equal(
    doesAnalysisMatchCandidate(
      normalizeOpenCodeAnalysis(makeAnalysis({ prediction_id: 'pred-wrong' }))!,
      res.rankingsByPeriod['1D'][0],
      true
    ),
    false
  );
});

test('OpenCode 3: Older narrative (lower revision or timestamp) never overwrites newer narrative', () => {
  const newer = normalizeOpenCodeAnalysis(
    makeAnalysis({ revision: 5, updated_at: '2026-12-19T05:00:00Z', summary: 'Narasi terbaru.' })
  )!;
  const olderRev = normalizeOpenCodeAnalysis(
    makeAnalysis({ revision: 3, updated_at: '2026-12-19T06:00:00Z', summary: 'Revisi lebih lama.' })
  )!;
  const olderTs = normalizeOpenCodeAnalysis(
    makeAnalysis({ revision: null, updated_at: '2026-12-19T04:00:00Z', summary: 'Timestamp lebih lama.' })
  )!;
  const newerNoRev = normalizeOpenCodeAnalysis(
    makeAnalysis({ revision: null, updated_at: '2026-12-19T05:00:00Z', summary: 'Narasi terbaru ts.' })
  )!;

  assert.equal(isIncomingAnalysisStale(newer, olderRev), true);
  assert.equal(mergeAnalysisSafe(newer, olderRev)?.summary, 'Narasi terbaru.');
  assert.equal(isIncomingAnalysisStale(newerNoRev, olderTs), true);
  assert.equal(mergeAnalysisSafe(newerNoRev, olderTs)?.summary, 'Narasi terbaru ts.');

  const base = normalizePeriodRankings({
    ranking_by_period: {
      '1D': [makeCandidate({ opencode_analysis: makeAnalysis({ revision: 5, summary: 'Narasi terbaru.' }) })],
    },
  });
  const afterStale = applyAnalysesToPeriodMap(base.rankingsByPeriod, [olderRev]);
  assert.equal(afterStale['1D'][0].openCodeAnalysis?.summary, 'Narasi terbaru.');
});

test('OpenCode 4: Missing or empty analysis stays null and UI uses honest unavailable label', () => {
  assert.equal(UNAVAILABLE_ANALYSIS_LABEL, 'Analisis belum tersedia');
  assert.equal(normalizeOpenCodeAnalysis({ prediction_id: 'x', summary: '   ' }), null);
  assert.equal(normalizeOpenCodeAnalysis(null), null);

  const res = normalizePeriodRankings({
    ranking_by_period: {
      '1D': [makeCandidate()],
    },
  });
  assert.equal(res.rankingsByPeriod['1D'][0].openCodeAnalysis, null);
});

test('OpenCode 5: Attaching narratives never alters prediction values, score, status, accuracy, or rank', () => {
  const base = normalizePeriodRankings({
    ranking_by_period: {
      '1D': [
        makeCandidate({ symbol: 'AAA', prediction_id: 'p-a', rank: 1, score: 90, buy_price: 5000, sell_price: 5250 }),
        makeCandidate({ symbol: 'BBB', prediction_id: 'p-b', rank: 2, score: 75, buy_price: 2000, sell_price: 2100 }),
      ],
    },
  });

  const before = base.rankingsByPeriod['1D'].map((r) => ({
    rank: r.rank,
    ticker: r.ticker,
    buyPrice: r.buyPrice,
    sellPrice: r.sellPrice,
    score: r.score,
    evidenceStrength: r.evidenceStrength,
    candidateStatus: r.candidateStatus,
    accuracy: r.accuracy,
    predictionPeriod: r.predictionPeriod,
  }));

  const incoming = [
    normalizeOpenCodeAnalysis(makeAnalysis({ symbol: 'AAA', prediction_id: 'p-a', summary: 'Analisis A.' }))!,
    normalizeOpenCodeAnalysis(makeAnalysis({ symbol: 'BBB', prediction_id: 'p-b', summary: 'Analisis B.', evidence_sufficient: false }))!,
  ];

  const updated = applyAnalysesToPeriodMap(base.rankingsByPeriod, incoming);
  const after = updated['1D'].map((r) => ({
    rank: r.rank,
    ticker: r.ticker,
    buyPrice: r.buyPrice,
    sellPrice: r.sellPrice,
    score: r.score,
    evidenceStrength: r.evidenceStrength,
    candidateStatus: r.candidateStatus,
    accuracy: r.accuracy,
    predictionPeriod: r.predictionPeriod,
  }));

  assert.deepEqual(after, before);
  assert.equal(updated['1D'][0].openCodeAnalysis?.summary, 'Analisis A.');
  assert.equal(updated['1D'][1].openCodeAnalysis?.evidenceSufficient, false);
});

test('OpenCode 6: Short table narrative limits cleanly to 4 sentences without inventing words', () => {
  const five = 'Kalimat satu. Kalimat dua. Kalimat tiga. Kalimat empat. Kalimat lima.';
  assert.equal(
    limitNarrativeSentences(five, 4),
    'Kalimat satu. Kalimat dua. Kalimat tiga. Kalimat empat.'
  );
});

test('OpenCode 7: RankingTable displays all 10 required columns and public/rankings.json includes empty opencode_analyses', () => {
  const tableSrc = fs.readFileSync('src/components/RankingTable.tsx', 'utf8');
  const expectedHeaders = [
    'Ranking',
    'Nama saham',
    'Prediksi',
    'Harga beli',
    'Harga jual',
    'Skor kandidat',
    'Kekuatan bukti',
    'Status kandidat',
    'Keakuratan',
    'Analisis OpenCode',
  ];
  for (const header of expectedHeaders) {
    assert.match(tableSrc, new RegExp(`>\\s*${header}\\s*<`), `Missing header: ${header}`);
  }
  assert.match(tableSrc, /table-scroll/);
  assert.match(tableSrc, /const COLUMN_COUNT = 10/);
  assert.equal(/potensi\s+profit/i.test(tableSrc), false);

  const exportJson = JSON.parse(fs.readFileSync('public/rankings.json', 'utf8')) as Record<string, unknown>;
  assert.deepEqual(exportJson.opencode_analyses, []);
});

test('OpenCode 8: analyses_by_prediction map attaches narratives cleanly by prediction_id', () => {
  const res = normalizePeriodRankings({
    ranking_by_period: {
      '1M': [makeCandidate({ prediction_id: 'pred-m-9', symbol: 'TLKM', prediction_period: '1M', buy_price: 3000, sell_price: 3450 })],
    },
    analyses_by_prediction: {
      'pred-m-9': makeAnalysis({
        prediction_id: undefined,
        symbol: 'TLKM',
        prediction_period: '1M',
        summary: 'Narasi dari peta ID prediksi.',
      }),
    },
  });

  assert.equal(res.rankingsByPeriod['1M'][0].openCodeAnalysis?.summary, 'Narasi dari peta ID prediksi.');
});
