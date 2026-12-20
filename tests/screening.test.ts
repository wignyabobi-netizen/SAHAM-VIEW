import assert from 'node:assert/strict';
import test from 'node:test';
import type { OhlcvBar } from '../api/_lib/indicators.ts';
import { atrSeries, rsiSeries, smaSeries } from '../api/_lib/indicators.ts';
import {
  runBacktest,
  screenSymbolAllPeriods,
  screenSymbolPeriod,
  type ScreenInput,
} from '../api/_lib/screening.ts';
import { normalizePeriodRankings } from '../src/data/periods.ts';

function makeBar(timestamp: number, close: number, range = 0.02, volume = 50_000_000): OhlcvBar {
  const half = close * range;
  return {
    timestamp,
    open: close - half * 0.2,
    high: close + half,
    low: close - half,
    close,
    volume,
  };
}

// Siklus 10 hari: naik lebih sering daripada turun, drift positif, RSI tetap di rentang sehat.
const DAILY_PATTERN = [0.006, -0.005, 0.005, 0.004, -0.004, 0.006, -0.003, 0.005, -0.003, 0.005];
const LAST_BAR_MS = Date.UTC(2026, 11, 18, 2, 0, 0); // 2026-12-18T02:00Z; fetchedAt uji 2026-12-20T04:00Z

function makeUptrendBars(count: number, start = 3000, volume = 80_000_000, driftScale = 1): OhlcvBar[] {
  const bars: OhlcvBar[] = [];
  let price = start;
  const startMs = LAST_BAR_MS - (count - 1) * 86_400_000;
  for (let i = 0; i < count; i += 1) {
    const step = DAILY_PATTERN[i % DAILY_PATTERN.length] * driftScale;
    price = price * (1 + step);
    bars.push(makeBar(startMs + i * 86_400_000, Number(price.toFixed(2)), 0.03, volume + (i % 5) * 1_000_000));
  }
  return bars;
}

function makeGoodInput(overrides: Partial<ScreenInput> = {}): ScreenInput {
  const bars = makeUptrendBars(1200);
  // Indeks naik lebih lambat agar relative strength saham uji positif di semua horizon.
  const indexBars = makeUptrendBars(500, 6800, 1_000_000_000, 0.4);
  return {
    symbol: 'BBRI',
    companyName: 'PT Bank Rakyat Indonesia (Persero) Tbk',
    source: 'PUBLIC_EOD_PROVIDER',
    badBars: 0,
    bars,
    indexBars,
    fundamentals: {
      peRatio: 7.2,
      forwardPE: 7.56,
      eps: 422,
      revenueGrowthPct: 10.304,
      netIncome: '63.56T',
      source: 'S&P Global Market Intelligence',
      lastChecked: '2026-12-18T03:00:00.000Z',
    },
    news: {
      itemCount: 12,
      latestPublishedAt: '2026-12-18T03:48:52.000Z',
    },
    fetchedAt: '2026-12-20T04:00:00.000Z',
    ...overrides,
  };
}

test('Indikator: SMA, RSI, dan ATR menghitung nilai nyata tanpa mengisi data hilang', () => {
  const sma = smaSeries([1, 2, 3, 4, 5], 3);
  assert.equal(sma[0], null);
  assert.equal(sma[1], null);
  assert.equal(sma[2], 2);
  assert.equal(sma[4], 4);

  const up = rsiSeries(Array.from({ length: 20 }, (_, i) => 100 + i), 14);
  // RSI(14) butuh 15 close; nilai pertama yang valid ada di indeks 14.
  assert.equal(up[13], null);
  assert.equal(up[14], 100);

  const flatBars = Array.from({ length: 20 }, (_, i) => makeBar(i, 1000, 0.002));
  const atr = atrSeries(flatBars, 14);
  assert.ok(atr[19] !== null && atr[19]! > 0);
  assert.equal(atr[10], null);

  const shortAtr = atrSeries(flatBars.slice(0, 5), 14);
  assert.equal(shortAtr[4], null);
});

test('Backtest: data terlalu pendek untuk horizon 1Y menghasilkan nol sampel (anti-lookahead)', () => {
  const bars = makeUptrendBars(300);
  const result = runBacktest(bars, '1Y');
  assert.equal(result.sampleSize, 0);
  assert.equal(result.accuracy, null);
  assert.equal(result.leakageFree, true);
  assert.equal(result.successfulSampleCount + result.failedSampleCount, result.sampleSize);
});

test('Backtest: jumlah sukses + gagal selalu sama dengan sampleSize dan accuracy konsisten', () => {
  const result = runBacktest(makeUptrendBars(1200), '1W');
  assert.equal(result.successfulSampleCount + result.failedSampleCount, result.sampleSize);
  if (result.sampleSize > 0) {
    assert.equal(result.accuracy !== null, true);
    assert.ok(Math.abs(result.accuracy! - result.successfulSampleCount / result.sampleSize) < 1e-12);
  }
});

test('Screening: ticker tidak valid/US diblokir di tahap 1 (hard gate)', () => {
  const input = makeGoodInput({ symbol: 'AAPL' });
  const result = screenSymbolPeriod(input, '1D');
  assert.equal(result.stages.length, 9);
  assert.equal(result.stages[0].status, 'FAIL');
  assert.equal(result.finalStatus, 'DITOLAK');
  assert.equal(result.candidate, null);
  assert.ok(result.stages.slice(1).every((s) => s.status === 'BLOCKED'));
});

test('Screening: data fundamental atau berita hilang tidak boleh LOLOS', () => {
  const input = makeGoodInput({ fundamentals: null });
  const result = screenSymbolPeriod(input, '1D');
  const stage6 = result.stages[5];
  assert.equal(stage6.status, 'INSUFFICIENT_DATA');
  assert.notEqual(result.finalStatus, 'LOLOS');
  assert.equal(result.candidate, null);
});

test('Screening: riwayat pendek ditandai DATA TIDAK CUKUP dan tidak mengarang hasil', () => {
  const bars = makeUptrendBars(90);
  const result = screenSymbolPeriod(makeGoodInput({ bars }), '1Y');
  assert.equal(result.stages[1].status, 'INSUFFICIENT_DATA');
  assert.equal(result.finalStatus, 'DATA TIDAK CUKUP');
  assert.equal(result.candidate, null);
});

test('Screening: indeks pasar hilang membuat tahap 4 tidak cukup data, bukan PASS', () => {
  const result = screenSymbolPeriod(makeGoodInput({ indexBars: [] }), '1D');
  assert.equal(result.stages[3].status, 'INSUFFICIENT_DATA');
  assert.notEqual(result.finalStatus, 'LOLOS');
});

test('Screening tahap 4: IHSG di bawah SMA20 adalah FAIL, bukan kandidat', () => {
  // Bar terakhir jatuh jauh di bawah SMA20 (bukan sekadar koreksi kecil).
  const base = makeUptrendBars(500, 6800, 1_000_000_000, 0.4);
  const last = base[base.length - 1];
  const crash = {
    ...last,
    open: Number((last.close * 0.8).toFixed(2)),
    high: Number((last.close * 0.85).toFixed(2)),
    low: Number((last.close * 0.45).toFixed(2)),
    close: Number((last.close * 0.5).toFixed(2)),
  };
  const falling = [...base.slice(0, -1), crash];
  const result = screenSymbolPeriod(makeGoodInput({ indexBars: falling }), '1D');
  assert.equal(result.stages[3].status, 'FAIL');
  assert.match(String(result.stages[3].reason), /SMA20/i);
  assert.notEqual(result.finalStatus, 'LOLOS');
});

test('Screening tahap 4: IHSG kedaluwarsa (>10 hari) ditolak, bukan dianggap data terbaru', () => {
  const stale = makeUptrendBars(500, 6800, 1_000_000_000, 0.4).map((b) => ({
    ...b,
    timestamp: b.timestamp - 20 * 86_400_000,
  }));
  const result = screenSymbolPeriod(makeGoodInput({ indexBars: stale }), '1D');
  assert.equal(result.stages[3].status, 'FAIL');
  assert.match(String(result.stages[3].reason), /kedaluwarsa/i);
  assert.notEqual(result.finalStatus, 'LOLOS');
});

test('Screening tahap 4: IHSG tidak konsisten tanggal dengan saham -> INSUFFICIENT_DATA', () => {
  const shifted = makeUptrendBars(500, 6800, 1_000_000_000, 0.4).map((b) => ({
    ...b,
    timestamp: b.timestamp + 2 * 86_400_000,
  }));
  const result = screenSymbolPeriod(makeGoodInput({ indexBars: shifted }), '1D');
  assert.equal(result.stages[3].status, 'INSUFFICIENT_DATA');
  assert.notEqual(result.finalStatus, 'LOLOS');
});

test('Screening tahap 4: candle IHSG rusak/duplikat ditolak (FAIL)', () => {
  const bars = makeUptrendBars(500, 6800, 1_000_000_000, 0.4);
  bars[300] = { ...bars[300], high: bars[300].low * 0.5 };
  const result = screenSymbolPeriod(makeGoodInput({ indexBars: bars }), '1D');
  assert.equal(result.stages[3].status, 'FAIL');
  assert.notEqual(result.finalStatus, 'LOLOS');
});

test('Screening: saham sangat tidak likuid gagal tahap 3 dan tidak menghasilkan kandidat', () => {
  const bars = makeUptrendBars(1200, 3000).map((b) => ({ ...b, volume: 1000 }));
  const result = screenSymbolPeriod(makeGoodInput({ bars }), '1D');
  assert.equal(result.stages[2].status, 'FAIL');
  assert.equal(result.candidate, null);
});

test('Screening: empat horizon dievaluasi terpisah dengan ambang internal masing-masing', () => {
  const input = makeGoodInput();
  const results = screenSymbolAllPeriods(input);
  assert.deepEqual(results.map((r) => r.period), ['1D', '1W', '1M', '1Y']);
  for (const r of results) {
    assert.equal(r.stages.length, 9);
    assert.equal(r.stages[8].stage_id, 9);
  }

  // Data sangat tenang -> proyeksi target di bawah ambang periode mana pun.
  const flatBars = Array.from({ length: 1200 }, (_, i) =>
    makeBar(LAST_BAR_MS - (1199 - i) * 86_400_000, 1000 + (i % 2) * 0.05, 0.0005, 80_000_000)
  );
  const flat = screenSymbolAllPeriods(makeGoodInput({ bars: flatBars }));
  assert.ok(flat.every((r) => r.candidate === null));
});

test('Screening: kandidat LOLOS memenuhi kontrak frontend 4 periode, tanpa future leakage', () => {
  const input = makeGoodInput();
  const results = screenSymbolAllPeriods(input);
  const lolos = results.filter((r) => r.finalStatus === 'LOLOS');
  assert.ok(lolos.length > 0, 'fixture uji harus menghasilkan minimal satu kandidat LOLOS');

  const payload = {
    ranking_by_period: {
      '1D': results.filter((r) => r.candidate && r.period === '1D').map((r) => r.candidate!),
      '1W': results.filter((r) => r.candidate && r.period === '1W').map((r) => r.candidate!),
      '1M': results.filter((r) => r.candidate && r.period === '1M').map((r) => r.candidate!),
      '1Y': results.filter((r) => r.candidate && r.period === '1Y').map((r) => r.candidate!),
    },
    meta: {
      supervisor_status: 'STANDBY',
      data_status: 'END_OF_DAY',
      source_timestamp: input.fetchedAt,
    },
  };

  const normalized = normalizePeriodRankings(payload, { fallbackFlatRows: [] });
  for (const period of ['1D', '1W', '1M', '1Y'] as const) {
    const expected = results.filter((r) => r.candidate && r.period === period).length;
    assert.equal(normalized.rankingsByPeriod[period].length, expected, `kandidat ${period} harus lolos normalisasi frontend`);
  }

  for (const r of lolos) {
    const c = r.candidate!;
    assert.equal(c.verification_status, 'VERIFIED');
    assert.equal(c.data_status, 'END_OF_DAY');
    assert.equal(c.prediction_period, r.period);
    assert.ok(String(c.source).includes('PUBLIC_EOD_PROVIDER'));
    assert.ok(!/yahoo|stockanalysis/i.test(JSON.stringify(c)));
    assert.ok(Date.parse(String(c.reference_price_timestamp)) <= Date.parse(String(c.prediction_timestamp)));
    assert.equal(typeof c.accuracy_validation_id, 'string');
    assert.equal(c.leakage_free, true);
    assert.equal(c.horizon_reached, true);
    assert.ok(c.successful_sample_count + c.failed_sample_count === c.accuracy_sample_size);
    assert.ok(c.accuracy_sample_size >= 5);
  }
});
