import assert from 'node:assert/strict';
import test from 'node:test';
import { parseOhlcvSeries, parseUniverseEntries } from '../api/_lib/sources.ts';
import { setNoStore, SourceError } from '../api/_lib/http.ts';
import { computeMarketStatus } from '../api/_lib/status.ts';
import { collectRanking, decodeCursor, encodeCursor, resolveBatchParams } from '../api/_lib/collector.ts';
import {
  getProductionProviders,
  getProviderAudit,
  type MarketDataProvider,
  type ProviderCallOptions,
} from '../api/_lib/providers.ts';
import type { FundamentalsData, NewsData, OhlcvBar, UniverseEntry } from '../api/_lib/types.ts';

const LAST_BAR_MS = Date.UTC(2026, 11, 18, 2, 0, 0);
const DAILY_PATTERN = [0.006, -0.005, 0.005, 0.004, -0.004, 0.006, -0.003, 0.005, -0.003, 0.005];

function makeUptrendBars(count: number, start = 3000, volume = 80_000_000, driftScale = 1): OhlcvBar[] {
  const bars: OhlcvBar[] = [];
  let price = start;
  const startMs = LAST_BAR_MS - (count - 1) * 86_400_000;
  for (let i = 0; i < count; i += 1) {
    price = price * (1 + DAILY_PATTERN[i % DAILY_PATTERN.length] * driftScale);
    const close = Number(price.toFixed(2));
    const half = close * 0.03;
    bars.push({
      timestamp: startMs + i * 86_400_000,
      open: close - half * 0.2,
      high: close + half,
      low: close - half,
      close,
      volume: volume + (i % 5) * 1_000_000,
    });
  }
  return bars;
}

const STOCK_BARS = makeUptrendBars(1200);
const INDEX_BARS = makeUptrendBars(500, 6800, 1_000_000_000, 0.4);

const FUNDAMENTALS: FundamentalsData = {
  peRatio: 7.2,
  forwardPE: 7.56,
  eps: 422,
  revenueGrowthPct: 10.304,
  netIncome: '63.56T',
  source: 'Fixture Fundamental',
  lastChecked: '2026-12-18T03:00:00.000Z',
};

const NEWS: NewsData = { itemCount: 3, latestPublishedAt: '2026-12-18T03:48:52.000Z' };

function makeUniverse(symbols: string[]): UniverseEntry[] {
  return symbols.map((symbol, index) => ({
    symbol,
    name: `Perusahaan ${symbol} Tbk`,
    marketCap: 900_000_000_000 - index * 10_000_000_000,
    price: 3000 + index * 100,
    changePct: 1.25,
    revenue: 10_000_000_000,
  }));
}

interface FixtureProviderOptions {
  universe?: string[];
  onDailyBars?: (symbol: string, attempt: number, options: ProviderCallOptions) => Promise<OhlcvBar[]> | OhlcvBar[];
  onIndex?: () => Promise<OhlcvBar[]> | OhlcvBar[];
  onUniverse?: () => Promise<UniverseEntry[]> | UniverseEntry[];
}

function makeFixtureProvider(options: FixtureProviderOptions = {}) {
  const universe = options.universe ?? ['BBRI', 'BBCA', 'BREN', 'PTMR', 'TLKM'];
  const calls = { universe: 0, index: 0, daily: [] as string[], fundamentals: 0, news: 0 };
  const attempts = new Map<string, number>();
  const provider: MarketDataProvider = {
    id: 'fixture_provider',
    label: 'Fixture Provider Uji',
    dataTypes: ['universe', 'ohlcv', 'indeks', 'fundamental', 'berita'],
    termsUrl: 'https://example.invalid/terms',
    async fetchUniverse() {
      calls.universe += 1;
      if (options.onUniverse) return options.onUniverse();
      return makeUniverse(universe);
    },
    async fetchDailyBars(symbol) {
      calls.daily.push(symbol);
      const attempt = (attempts.get(symbol) ?? 0) + 1;
      attempts.set(symbol, attempt);
      if (options.onDailyBars) {
        return { symbol, companyName: `Perusahaan ${symbol} Tbk`, bars: await options.onDailyBars(symbol, attempt, { timeoutMs: 1, deadlineAt: Date.now() + 1000 }), badBars: 0 };
      }
      return { symbol, companyName: `Perusahaan ${symbol} Tbk`, bars: STOCK_BARS, badBars: 0 };
    },
    async fetchIndexBars() {
      calls.index += 1;
      if (options.onIndex) return options.onIndex();
      return INDEX_BARS;
    },
    async fetchFundamentals() {
      calls.fundamentals += 1;
      return FUNDAMENTALS;
    },
    async fetchNews() {
      calls.news += 1;
      return NEWS;
    },
  };
  return { provider, calls };
}

test('Parser OHLCV: menormalkan data valid, menolak bar rusak dan duplikat tanpa mengarang', () => {
  const parsed = parseOhlcvSeries([
    { t: '2026-12-18', o: 3000, h: 3100, l: 2950, c: 3050, v: 1000 },
    { t: '2026-12-19', o: 3050, h: 3000, l: 3100, c: 3050, v: 1000 }, // high < low -> rusak
    { t: '2026-12-18', o: 3000, h: 3100, l: 2950, c: 3050, v: 1000 }, // duplikat
    [1700000000000, 10, 12, 9, 11, 500],
    'bukan bar',
  ]);
  assert.equal(parsed.bars.length, 2);
  assert.equal(parsed.duplicates, 1);
  assert.equal(parsed.badBars, 3);
  assert.ok(parsed.bars[0].timestamp < parsed.bars[1].timestamp);
  assert.throws(() => parseOhlcvSeries([]), /Tidak ada bar OHLCV valid/);
});

test('Parser universe: hanya simbol BEI valid, tanpa duplikat/ticker AS', () => {
  const parsed = parseUniverseEntries([
    { symbol: 'bbri', name: 'Bank Rakyat', marketCap: 100 },
    { symbol: 'BBRI', name: 'Duplikat' },
    { symbol: 'AAPL', name: 'Apple US' },
    { symbol: 'INVALID!', name: 'Rusak' },
    { symbol: 'BBCA', name: 'Bank Central Asia', marketCap: 200 },
    null,
  ]);
  assert.deepEqual(parsed.entries.map((e) => e.symbol), ['BBRI', 'BBCA']);
  assert.equal(parsed.rejected.length, 4);
});

test('Provider production kosong & audit tidak mengaktifkan Yahoo/StockAnalysis/TradingView', () => {
  assert.equal(getProductionProviders().length, 0);
  const providers = getProviderAudit();
  assert.ok(providers.length >= 5);
  assert.ok(providers.every((p) => p.status === 'DISABLED'));
  for (const id of ['yahoo_finance', 'stockanalysis', 'tradingview', 'stooq']) {
    const entry = providers.find((p) => p.id === id);
    assert.ok(entry, `audit ${id} harus ada`);
    assert.equal(entry!.status, 'DISABLED');
    assert.ok(entry!.reason.length > 10);
  }
});

test('Production collector tanpa provider: UNAVAILABLE 503 jujur, tanpa seed, ranking kosong', async () => {
  const result = await collectRanking({
    limit: 24,
    offset: 0,
    deadlineMs: 2000,
    now: new Date('2026-12-20T04:00:00Z'),
  });
  assert.equal(result.httpStatus, 503);
  assert.equal(result.payload.meta.data_status, 'UNAVAILABLE');
  assert.equal(result.payload.meta.supervisor_status, 'STANDBY');
  assert.match(String(result.payload.meta.data_source_status), /NO_APPROVED_PUBLIC_SOURCE/);
  assert.match(String(result.payload.meta.last_error), /tidak ada sumber/i);
  assert.deepEqual(result.payload.ranking, []);
  for (const p of ['1D', '1W', '1M', '1Y'] as const) {
    assert.deepEqual(result.payload.ranking_by_period[p], []);
  }
  const coverage = result.payload.meta.coverage as Record<string, unknown>;
  assert.equal(coverage.status, 'UNAVAILABLE');
  assert.equal(coverage.full_coverage, false);
  assert.equal(coverage.partial, true);
  assert.equal(coverage.batch_requested, 0);
  assert.ok(Array.isArray(result.payload.meta.providers));
});

test('Pagination: resolusi offset/limit/cursor valid dan invalid', () => {
  assert.deepEqual(resolveBatchParams({ limit: '24', offset: '24' }), { ok: true, params: { limit: 24, offset: 24 } });
  assert.deepEqual(resolveBatchParams({ cursor: encodeCursor(48) }), { ok: true, params: { limit: 24, offset: 48 } });
  assert.equal(decodeCursor('offset:7'), 7);
  assert.equal(decodeCursor('7'), 7);
  assert.equal(decodeCursor('abc'), null);
  assert.equal(resolveBatchParams({ limit: 41 }).ok, false);
  assert.equal(resolveBatchParams({ limit: 0 }).ok, false);
  assert.equal(resolveBatchParams({ offset: -1 }).ok, false);
  assert.equal(resolveBatchParams({ offset: '1.5' }).ok, false);
  assert.equal(resolveBatchParams({ cursor: 'bad' }).ok, false);
  assert.equal(resolveBatchParams({ cursor: 'offset:24', offset: 10 }).ok, false);
  assert.deepEqual(resolveBatchParams({}), { ok: true, params: { limit: 24, offset: 0 } });
});

test('Pagination batch pertama: offset 0, limit 2, universe 5 -> PARTIAL + next_cursor', async () => {
  const { provider, calls } = makeFixtureProvider();
  const result = await collectRanking({
    limit: 2,
    offset: 0,
    providers: [provider],
    deadlineMs: 5000,
    now: new Date('2026-12-20T04:00:00Z'),
  });
  assert.equal(result.httpStatus, 200);
  assert.equal(calls.universe, 1);
  assert.deepEqual(calls.daily.sort(), ['BBCA', 'BBRI']);
  const coverage = result.payload.meta.coverage as Record<string, unknown>;
  assert.equal(coverage.offset, 0);
  assert.equal(coverage.limit, 2);
  assert.equal(coverage.batch_requested, 2);
  assert.equal(coverage.batch_processed, 2);
  assert.equal(coverage.batch_failed, 0);
  assert.equal(coverage.universe_total, 5);
  assert.equal(coverage.has_more, true);
  assert.equal(coverage.is_final_batch, false);
  assert.equal(coverage.next_offset, 2);
  assert.equal(coverage.next_cursor, 'offset:2');
  assert.equal(coverage.scope, 'PARTIAL_BATCH');
  assert.equal(coverage.status, 'PARTIAL');
  assert.equal(coverage.full_coverage, false);
  assert.equal(coverage.partial, true);
  assert.match(String(coverage.note), /bukan klaim seluruh BEI/i);
  assert.deepEqual(result.payload.meta.sources_used, [provider.label]);
  assert.ok(!JSON.stringify(result.payload.ranking_by_period).includes('YAHOO'));
  assert.ok(!JSON.stringify(result.payload.ranking_by_period).includes('StockAnalysis'));
  assert.ok(!JSON.stringify(result.payload.meta.sources_used).includes('YAHOO'));
});

test('Pagination batch terakhir: offset 4 memproses sisa universe, has_more false', async () => {
  const { provider, calls } = makeFixtureProvider();
  const result = await collectRanking({
    limit: 2,
    offset: 4,
    providers: [provider],
    deadlineMs: 5000,
    now: new Date('2026-12-20T04:00:00Z'),
  });
  assert.equal(result.httpStatus, 200);
  assert.deepEqual(calls.daily, ['TLKM']);
  const coverage = result.payload.meta.coverage as Record<string, unknown>;
  assert.equal(coverage.offset, 4);
  assert.equal(coverage.batch_requested, 1);
  assert.equal(coverage.batch_processed, 1);
  assert.equal(coverage.universe_total, 5);
  assert.equal(coverage.has_more, false);
  assert.equal(coverage.is_final_batch, true);
  assert.equal(coverage.next_offset, 5);
  assert.equal(coverage.next_cursor, null);
  // offset 4 bukan offset 0: tetap bukan FULL_COVERAGE seluruh universe.
  assert.equal(coverage.full_coverage, false);
  assert.equal(coverage.status, 'PARTIAL');
});

test('Pagination via cursor + offset di luar universe -> batch kosong jujur tanpa error', async () => {
  const { provider, calls } = makeFixtureProvider();
  const result = await collectRanking({
    cursor: encodeCursor(99),
    limit: 2,
    providers: [provider],
    deadlineMs: 5000,
    now: new Date('2026-12-20T04:00:00Z'),
  });
  assert.equal(result.httpStatus, 200);
  assert.equal(calls.daily.length, 0);
  assert.deepEqual(result.payload.ranking_by_period['1D'], []);
  const coverage = result.payload.meta.coverage as Record<string, unknown>;
  assert.equal(coverage.batch_requested, 0);
  assert.equal(coverage.batch_processed, 0);
  assert.equal(coverage.has_more, false);
  assert.equal(coverage.is_final_batch, true);
  assert.equal(coverage.offset, 99);
  assert.match(String(coverage.note), /di luar universe/i);
});

test('Parameter tidak valid -> 400, simbol invalid -> 400', async () => {
  const { provider } = makeFixtureProvider();
  const badLimit = await collectRanking({ limit: 999, providers: [provider], deadlineMs: 2000 });
  assert.equal(badLimit.httpStatus, 400);
  const coverage = badLimit.payload.meta.coverage as Record<string, unknown>;
  assert.equal(coverage.error_code, 'INVALID_PAGINATION_PARAMS');

  const badCursor = await collectRanking({ cursor: 'xxx', providers: [provider], deadlineMs: 2000 });
  assert.equal(badCursor.httpStatus, 400);

  const badSymbol = await collectRanking({ symbol: 'INVALID_SYMBOL', providers: [provider], deadlineMs: 2000 });
  assert.equal(badSymbol.httpStatus, 400);
});

test('Detail simbol: BBRI sukses via provider fixture, simbol tak dikenal -> 404', async () => {
  const { provider } = makeFixtureProvider();
  const ok = await collectRanking({
    symbol: 'BBRI',
    providers: [provider],
    deadlineMs: 5000,
    now: new Date('2026-12-20T04:00:00Z'),
  });
  assert.equal(ok.httpStatus, 200);
  const coverage = ok.payload.meta.coverage as Record<string, unknown>;
  assert.equal(coverage.scope, 'SINGLE_SYMBOL');
  assert.equal(coverage.full_coverage, false);
  assert.match(String(coverage.note), /bukan seluruh BEI/i);

  const unknown = await collectRanking({
    symbol: 'ZZZZ',
    providers: [
      {
        ...provider,
        async fetchDailyBars(symbol) {
          throw new SourceError(`Simbol ${symbol} tidak ditemukan`, 'validation');
        },
      },
    ],
    deadlineMs: 5000,
  });
  assert.equal(unknown.httpStatus, 404);
  const cov2 = unknown.payload.meta.coverage as Record<string, unknown>;
  assert.equal(cov2.error_code, 'SYMBOL_NOT_FOUND');
});

test('Retry 429: percobaan kedua berhasil, jumlah fetch tercatat 2', async () => {
  let flakyAttempts = 0;
  const { provider } = makeFixtureProvider({
    universe: ['BBRI'],
    onDailyBars: (symbol, attempt) => {
      if (symbol === 'BBRI') {
        flakyAttempts = attempt;
        if (attempt === 1) {
          throw new SourceError('HTTP 429 (rate limit) dari sumber', 'http', 429, 0);
        }
      }
      return STOCK_BARS;
    },
  });
  const result = await collectRanking({
    limit: 1,
    providers: [provider],
    deadlineMs: 5000,
    deps: { sleep: async () => {}, maxRetries: 2 },
    now: new Date('2026-12-20T04:00:00Z'),
  });
  assert.equal(result.httpStatus, 200);
  assert.equal(flakyAttempts, 2);
  const coverage = result.payload.meta.coverage as Record<string, unknown>;
  assert.equal(coverage.batch_processed, 1);
  assert.equal(coverage.batch_failed, 0);
});

test('Retry habis karena timeout: batch gagal total -> 503 PARTIAL dengan alasan', async () => {
  let attempts = 0;
  const { provider } = makeFixtureProvider({
    universe: ['BBRI', 'BBCA', 'BREN'],
    onDailyBars: async () => {
      attempts += 1;
      throw new SourceError('Waktu permintaan sumber habis', 'timeout');
    },
  });
  const result = await collectRanking({
    limit: 2,
    providers: [provider],
    deadlineMs: 4000,
    deps: { sleep: async () => {}, maxRetries: 2 },
    now: new Date('2026-12-20T04:00:00Z'),
  });
  assert.equal(result.httpStatus, 503);
  assert.equal(attempts, 4); // 2 simbol x 2 percobaan
  assert.equal(result.payload.meta.data_status, 'UNAVAILABLE');
  const coverage = result.payload.meta.coverage as Record<string, unknown>;
  assert.equal(coverage.status, 'PARTIAL');
  assert.equal(coverage.batch_requested, 2);
  assert.equal(coverage.batch_processed, 0);
  assert.equal(coverage.batch_failed, 2);
  assert.equal(coverage.has_more, true);
  assert.equal(coverage.next_offset, 2);
  assert.equal(coverage.next_cursor, 'offset:2');
  assert.match(String(result.payload.meta.last_error), /gagal/i);
});

test('Batch parsial: sebagian chart gagal tetap diproses, kegagalan dilaporkan tanpa data karangan', async () => {
  const { provider } = makeFixtureProvider({
    universe: ['BBRI', 'GAGAL'],
    onDailyBars: (symbol) => {
      if (symbol === 'GAGAL') throw new SourceError('HTTP 500 dari sumber', 'http', 500);
      return STOCK_BARS;
    },
  });
  const result = await collectRanking({
    limit: 2,
    providers: [provider],
    deadlineMs: 5000,
    deps: { sleep: async () => {}, maxRetries: 1 },
    now: new Date('2026-12-20T04:00:00Z'),
  });
  assert.equal(result.httpStatus, 200);
  const coverage = result.payload.meta.coverage as Record<string, unknown>;
  assert.equal(coverage.batch_requested, 2);
  assert.equal(coverage.batch_processed, 1);
  assert.equal(coverage.batch_failed, 1);
  assert.equal(coverage.full_coverage, false);
  assert.equal(coverage.partial, true);
  assert.match(String(coverage.error), /gagal/i);
  const failed = coverage.failed as Array<{ symbol: string }>;
  assert.equal(failed[0].symbol, 'GAGAL');
  // Simbol gagal tidak boleh muncul sebagai kandidat.
  for (const p of ['1D', '1W', '1M', '1Y'] as const) {
    for (const c of result.payload.ranking_by_period[p]) {
      assert.notEqual(c.symbol, 'GAGAL');
    }
  }
});

test('Provider gagal total saat universe/indeks -> 503 UNAVAILABLE dengan provider_failed', async () => {
  const { provider } = makeFixtureProvider({
    onUniverse: () => {
      throw new SourceError('Offline', 'network');
    },
  });
  const result = await collectRanking({
    limit: 2,
    providers: [provider],
    deadlineMs: 3000,
    deps: { sleep: async () => {}, maxRetries: 1 },
  });
  assert.equal(result.httpStatus, 503);
  assert.equal(result.payload.meta.data_status, 'UNAVAILABLE');
  const coverage = result.payload.meta.coverage as Record<string, unknown>;
  assert.equal(coverage.error_code, 'SOURCE_UNAVAILABLE');
  assert.ok(Array.isArray(coverage.providers_failed));
});

test('Status pasar dihitung dari jam WIB, bukan hard-coded', () => {
  assert.equal(computeMarketStatus(new Date('2026-12-18T03:00:00Z')), 'OPEN');
  assert.equal(computeMarketStatus(new Date('2026-12-20T03:00:00Z')), 'CLOSED');
  assert.equal(computeMarketStatus(new Date('2026-12-18T01:50:00Z')), 'PRE_OPEN');
});

test('Cache-Control no-store dipasang lewat helper respons', () => {
  const headers: Record<string, string> = {};
  const fakeRes = { setHeader: (k: string, v: string) => { headers[k.toLowerCase()] = v; } };
  setNoStore(fakeRes);
  assert.equal(headers['cache-control'], 'no-store');
  assert.equal(headers['pragma'], 'no-cache');
});
