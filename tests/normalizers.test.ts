import assert from 'node:assert/strict';
import test from 'node:test';
import {
  areCandidatesEqual,
  computeDirectionalChanges,
  extractAccuracyEvidence,
  formatAccuracyCell,
  formatLotId,
  formatPriceId,
  normalizeMeta,
  normalizeSnapshotRows,
  EMPTY_META,
} from '../src/data/normalizers.ts';
import { extractCanonicalCandidates } from '../src/hooks/useSahamData.ts';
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

function makeValidAccuracyFields(overrides: Partial<RawCandidateInput> = {}): Partial<RawCandidateInput> {
  return {
    accuracy: 0.75,
    accuracy_validation_id: 'val-001',
    accuracy_method: 'WALK_FORWARD_OOS',
    accuracy_evaluated_at: '2026-12-17T09:00:00Z',
    accuracy_horizon: '5D',
    accuracy_sample_size: 40,
    successful_sample_count: 30,
    failed_sample_count: 10,
    dataset_reference: 'idx-oos-2025-2026',
    strategy_version: 'v1.0',
    evaluation_status: 'VALID',
    horizon_reached: true,
    leakage_free: true,
    ...overrides,
  };
}

// --- Normalizers (1..11) ---
test('1. Candidate without verification_status is rejected', () => {
  const res = normalizeSnapshotRows([makeValidCandidate({ verification_status: null })]);
  assert.equal(res.verifiedCount, 0);
  assert.equal(res.rejectedCount, 1);
});

test('2. Candidate with ACTIVE verification_status only is rejected', () => {
  const res = normalizeSnapshotRows([makeValidCandidate({ verification_status: 'ACTIVE' })]);
  assert.equal(res.verifiedCount, 0);
  assert.equal(res.rejectedCount, 1);
});

test('3. Candidate with valid verification evidence is accepted', () => {
  const res = normalizeSnapshotRows([makeValidCandidate()]);
  assert.equal(res.verifiedCount, 1);
  assert.equal(res.rows[0].ticker, 'TEST');
  assert.equal(res.rows[0].verificationEvidence.verificationEvidenceId, 'ver-001');
});

test('4. Candidate with STALE data_status is rejected', () => {
  const res = normalizeSnapshotRows([makeValidCandidate({ data_status: 'STALE' })]);
  assert.equal(res.verifiedCount, 0);
});

test('5. Candidate with INVALID data_status is rejected', () => {
  const res = normalizeSnapshotRows([makeValidCandidate({ data_status: 'INVALID' })]);
  assert.equal(res.verifiedCount, 0);
});

test('6. Candidate with HISTORICAL data_status is allowed with label preserved', () => {
  const res = normalizeSnapshotRows([makeValidCandidate({ data_status: 'HISTORICAL' })]);
  assert.equal(res.verifiedCount, 1);
  assert.equal(res.rows[0].dataStatus, 'HISTORICAL');
});

test('7. Candidate with DELAYED data_status is allowed with label preserved', () => {
  const res = normalizeSnapshotRows([makeValidCandidate({ data_status: 'DELAYED' })]);
  assert.equal(res.verifiedCount, 1);
  assert.equal(res.rows[0].dataStatus, 'DELAYED');
});

test('8. Candidate with empty source is rejected', () => {
  const res = normalizeSnapshotRows([makeValidCandidate({ source: '  ' })]);
  assert.equal(res.verifiedCount, 0);
});

test('9. Candidate with empty or invalid source timestamp is rejected', () => {
  const res = normalizeSnapshotRows([
    makeValidCandidate({ source_timestamp: null, timestamp: null }),
    makeValidCandidate({ symbol: 'BAD2', source_timestamp: 'not-a-date' }),
  ]);
  assert.equal(res.verifiedCount, 0);
  assert.equal(res.rejectedCount, 2);
});

test('10. Candidate with invalid symbol is rejected', () => {
  const res = normalizeSnapshotRows([
    makeValidCandidate({ symbol: '' }),
    makeValidCandidate({ symbol: 'BAD SYMBOL!' }),
  ]);
  assert.equal(res.verifiedCount, 0);
});

test('11. Duplicate ticker is rejected while keeping first verified entry', () => {
  const res = normalizeSnapshotRows([
    makeValidCandidate({ symbol: 'DUPA', rank: 1, buy_price: 5000 }),
    makeValidCandidate({ symbol: 'DUPA', rank: 2, buy_price: 6000 }),
  ]);
  assert.equal(res.verifiedCount, 1);
  assert.equal(res.rejectedCount, 1);
  assert.equal(res.rows[0].buyPrice, '5.000');
});

// --- Accuracy (1..9) ---
test('Accuracy 1: 100 without evidence -> BELUM TERUKUR', () => {
  const ev = extractAccuracyEvidence({});
  assert.equal(formatAccuracyCell(100, ev).display, 'BELUM TERUKUR');
});

test('Accuracy 2: 80 without evidence -> BELUM TERUKUR', () => {
  const ev = extractAccuracyEvidence({});
  assert.equal(formatAccuracyCell(80, ev).display, 'BELUM TERUKUR');
});

test('Accuracy 3: sample_size without success/failed records -> BELUM TERUKUR', () => {
  const ev = extractAccuracyEvidence(
    makeValidAccuracyFields({ successful_sample_count: null, failed_sample_count: null })
  );
  assert.equal(formatAccuracyCell(0.75, ev).display, 'BELUM TERUKUR');
});

test('Accuracy 4: empty horizon -> BELUM TERUKUR', () => {
  const ev = extractAccuracyEvidence(makeValidAccuracyFields({ accuracy_horizon: '' }));
  assert.equal(formatAccuracyCell(0.75, ev).display, 'BELUM TERUKUR');
});

test('Accuracy 5: invalid evaluation_status -> BELUM TERUKUR', () => {
  const ev = extractAccuracyEvidence(makeValidAccuracyFields({ evaluation_status: 'AI_CONFIDENCE' }));
  assert.equal(formatAccuracyCell(0.75, ev).display, 'BELUM TERUKUR');
});

test('Accuracy 6: empty validation reference -> BELUM TERUKUR', () => {
  const ev = extractAccuracyEvidence(makeValidAccuracyFields({ accuracy_validation_id: null }));
  assert.equal(formatAccuracyCell(0.75, ev).display, 'BELUM TERUKUR');
});

test('Accuracy 7: sample total mismatch -> BELUM TERUKUR', () => {
  const ev = extractAccuracyEvidence(
    makeValidAccuracyFields({ accuracy_sample_size: 40, successful_sample_count: 30, failed_sample_count: 5 })
  );
  assert.equal(formatAccuracyCell(0.75, ev).display, 'BELUM TERUKUR');
});

test('Accuracy 8: horizon not reached -> BELUM TERUKUR', () => {
  const ev = extractAccuracyEvidence(makeValidAccuracyFields({ horizon_reached: false }));
  assert.equal(formatAccuracyCell(0.75, ev).display, 'BELUM TERUKUR');
});

test('Accuracy 9: full valid evidence -> formatted percentage with n', () => {
  const ev = extractAccuracyEvidence(makeValidAccuracyFields());
  const out = formatAccuracyCell(0.75, ev);
  assert.equal(out.measured, true);
  assert.equal(out.display, '75% (n=40)');
});

// --- Formatting (1..7) ---
test('Formatting 1: price 9800 -> 9.800', () => {
  assert.equal(formatPriceId(9800), '9.800');
});

test('Formatting 2: lot 100 -> 100', () => {
  assert.equal(formatLotId(100), '100');
});

test('Formatting 3: ambiguous string "9.800" rejected -> —', () => {
  assert.equal(formatPriceId('9.800'), '—');
  assert.equal(formatLotId('9.800'), '—');
});

test('Formatting 4: negative values rejected -> —', () => {
  assert.equal(formatPriceId(-100), '—');
  assert.equal(formatLotId(-10), '—');
});

test('Formatting 5: null values -> —', () => {
  assert.equal(formatPriceId(null), '—');
  assert.equal(formatLotId(null), '—');
});

test('Formatting 6: non-numeric values rejected -> —', () => {
  assert.equal(formatPriceId('abc'), '—');
  assert.equal(formatPriceId(Number.NaN), '—');
  assert.equal(formatLotId(10.5), '—');
});

test('Formatting 7: invalid percentage > 100 -> BELUM TERUKUR', () => {
  const ev = extractAccuracyEvidence(makeValidAccuracyFields());
  assert.equal(formatAccuracyCell(150, ev).display, 'BELUM TERUKUR');
});

// --- Canonical Extraction, Meta Separation, Diff ---
test('Canonical ranking key takes precedence over legacy aliases', () => {
  const extracted = extractCanonicalCandidates({
    ranking: [makeValidCandidate({ symbol: 'CANON' })],
    candidates: [makeValidCandidate({ symbol: 'LEGACY' })],
  });
  assert.equal(extracted?.[0].symbol, 'CANON');
});

test('Empty ranking array clears cleanly without returning null', () => {
  const extracted = extractCanonicalCandidates({ ranking: [] });
  assert.deepEqual(extracted, []);
});

test('Malformed ranking payload returns null', () => {
  assert.equal(extractCanonicalCandidates({ ranking: 'invalid' }), null);
});

test('Separated meta statuses normalize independently', () => {
  const m = normalizeMeta(EMPTY_META, {
    supervisor_status: 'RUNNING',
    market_status: 'CLOSED',
    data_status: 'HISTORICAL',
    ranking_updated_at: '2026-12-18T10:00:00Z',
    source_timestamp: '2026-12-18T09:59:00Z',
    ranking_revision: 12,
  });
  assert.equal(m.supervisorStatus, 'RUNNING');
  assert.equal(m.marketStatus, 'CLOSED');
  assert.equal(m.dataStatus, 'HISTORICAL');
  assert.equal(m.revision, 12);
});

test('Directional diff detects rank and price movements accurately', () => {
  const prev = normalizeSnapshotRows([
    makeValidCandidate({ symbol: 'AAA', rank: 1, buy_price: 1000 }),
    makeValidCandidate({ symbol: 'BBB', rank: 2, buy_price: 2000 }),
  ]).rows;
  const next = normalizeSnapshotRows([
    makeValidCandidate({ symbol: 'BBB', rank: 1, buy_price: 2100, ranking_change: 'NAIK' }),
    makeValidCandidate({ symbol: 'AAA', rank: 2, buy_price: 950, ranking_change: 'TURUN' }),
  ]).rows;
  assert.equal(areCandidatesEqual(prev, next), false);
  const { cellChanges, rowChanges } = computeDirectionalChanges(prev, next);
  assert.equal(rowChanges.BBB, 'up');
  assert.equal(rowChanges.AAA, 'down');
  assert.equal(cellChanges.BBB?.buyPrice, 'up');
  assert.equal(cellChanges.AAA?.buyPrice, 'down');
});
