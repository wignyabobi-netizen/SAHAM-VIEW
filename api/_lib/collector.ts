import {
  errorMessage,
  mapLimit,
  withSourceRetry,
  SourceError,
} from './http.js';
import { computeMarketStatus } from './status.js';
import { parseOhlcvSeries, parseUniverseEntries } from './sources.js';
import {
  getProviderAudit,
  resolveProviders,
  type MarketDataProvider,
  type ProviderAuditEntry,
  type ProviderBarsResult,
  type ProviderCallOptions,
} from './providers.js';
import {
  PERIODS,
  STAGE_NAMES,
  screenSymbolAllPeriods,
  type PeriodAnalysis,
  type ScreenInput,
} from './screening.js';
import type { CandidatePayload, FundamentalsData, NewsData, OhlcvBar, PeriodKey, StageResult, UniverseEntry } from './types.js';

const DEFAULT_LIMIT = 24;
const MAX_LIMIT = 40;
const DEFAULT_BUDGET_MS = 8000;
const CHART_CONCURRENCY = 6;
const DEEP_CONCURRENCY = 4;
const DETAIL_SYMBOL_RE = /^[A-Z0-9]{2,6}$/;

export const NO_APPROVED_SOURCE_REASON =
  'Tidak ada sumber data pasar publik yang lolos audit izin otomatis/ToS dan dapat diakses tanpa API key atau bypass; tidak ada data yang dikarang.';

export const NO_APPROVED_SOURCE_ERROR_CODE = 'NO_APPROVED_PUBLIC_SOURCE';

export interface CollectorDeps {
  sleep?: (ms: number) => Promise<void>;
  maxRetries?: number;
}

export interface CollectOptions {
  limit?: unknown;
  offset?: unknown;
  cursor?: unknown;
  symbol?: string;
  deadlineMs?: number;
  now?: Date;
  deps?: CollectorDeps;
  /** Hanya untuk pengujian atau provider yang sudah lolos audit; production default kosong. */
  providers?: MarketDataProvider[];
}

export interface RankingPayload {
  ranking: unknown[];
  ranking_by_period: Record<PeriodKey, CandidatePayload[]>;
  meta: Record<string, unknown>;
  revision: number;
}

export interface CollectResult {
  httpStatus: number;
  payload: RankingPayload;
}

export interface ResolvedBatchParams {
  limit: number;
  offset: number;
}

export type BatchParamResolution =
  | { ok: true; params: ResolvedBatchParams }
  | { ok: false; error: string };

export function encodeCursor(offset: number): string {
  return `offset:${offset}`;
}

export function decodeCursor(cursor: string): number | null {
  const trimmed = cursor.trim();
  const match = /^(?:offset:)?(\d+)$/i.exec(trimmed);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export function resolveBatchParams(input: {
  limit?: unknown;
  offset?: unknown;
  cursor?: unknown;
}): BatchParamResolution {
  let offset: number | null = null;
  if (input.cursor !== undefined && input.cursor !== null && input.cursor !== '') {
    if (typeof input.cursor !== 'string') return { ok: false, error: 'Cursor tidak valid' };
    offset = decodeCursor(input.cursor);
    if (offset === null) return { ok: false, error: 'Cursor tidak valid (format yang benar: offset:<angka>)' };
  }

  if (input.offset !== undefined && input.offset !== null && input.offset !== '') {
    let numeric: number;
    if (typeof input.offset === 'number') {
      numeric = input.offset;
    } else if (typeof input.offset === 'string' && /^\d+$/.test(input.offset.trim())) {
      numeric = Number(input.offset.trim());
    } else {
      return { ok: false, error: 'Parameter offset harus bilangan bulat >= 0' };
    }
    if (!Number.isSafeInteger(numeric) || numeric < 0) {
      return { ok: false, error: 'Parameter offset harus bilangan bulat >= 0' };
    }
    if (offset !== null && offset !== numeric) {
      return { ok: false, error: 'Cursor dan offset tidak konsisten' };
    }
    offset = numeric;
  }

  let limit = DEFAULT_LIMIT;
  if (input.limit !== undefined && input.limit !== null && input.limit !== '') {
    let numeric: number;
    if (typeof input.limit === 'number') {
      numeric = input.limit;
    } else if (typeof input.limit === 'string' && /^\d+$/.test(input.limit.trim())) {
      numeric = Number(input.limit.trim());
    } else {
      return { ok: false, error: `Parameter limit harus bilangan bulat 1..${MAX_LIMIT}` };
    }
    if (!Number.isInteger(numeric) || numeric < 1 || numeric > MAX_LIMIT) {
      return { ok: false, error: `Parameter limit harus bilangan bulat 1..${MAX_LIMIT}` };
    }
    limit = numeric;
  }

  return { ok: true, params: { limit, offset: offset ?? 0 } };
}

function emptyPeriods(): Record<PeriodKey, CandidatePayload[]> {
  return { '1D': [], '1W': [], '1M': [], '1Y': [] };
}

function emptyStageCounts(): Array<Record<string, unknown>> {
  return STAGE_NAMES.map((name, index) => ({
    stage_id: index + 1,
    stage_name: name,
    pass: 0,
    fail: 0,
    insufficient_data: 0,
    blocked: 0,
    pending: 0,
    warning: 0,
    not_run: 0,
  }));
}

function emptyScreeningPeriods(): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const period of PERIODS) {
    out[period] = {
      evaluated: 0,
      lolos: 0,
      ditolak: 0,
      data_tidak_cukup: 0,
      menunggu_konfirmasi: 0,
      below_threshold: 0,
      top_rejection_reasons: [],
      stages: emptyStageCounts(),
    };
  }
  return out;
}

function periodStatsTemplate() {
  return {
    evaluated: 0,
    lolos: 0,
    ditolak: 0,
    data_tidak_cukup: 0,
    menunggu_konfirmasi: 0,
    below_threshold: 0,
    rejectionReasons: new Map<string, number>(),
    stages: emptyStageCounts(),
  };
}

type PeriodStats = ReturnType<typeof periodStatsTemplate>;

function countStageStatuses(stageCounts: Array<Record<string, unknown>>, stages: StageResult[]): void {
  for (const result of stages) {
    const row = stageCounts[result.stage_id - 1];
    if (!row) continue;
    switch (result.status) {
      case 'PASS':
        (row.pass as number) += 1;
        break;
      case 'FAIL':
        (row.fail as number) += 1;
        break;
      case 'INSUFFICIENT_DATA':
        (row.insufficient_data as number) += 1;
        break;
      case 'BLOCKED':
        (row.blocked as number) += 1;
        break;
      case 'PENDING':
        (row.pending as number) += 1;
        break;
      case 'WARNING':
        (row.warning as number) += 1;
        break;
      default:
        (row.not_run as number) += 1;
    }
  }
}

function finalizePeriodStats(stats: PeriodStats): Record<string, unknown> {
  const top = [...stats.rejectionReasons.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([reason, count]) => ({ reason, count }));
  return {
    evaluated: stats.evaluated,
    lolos: stats.lolos,
    ditolak: stats.ditolak,
    data_tidak_cukup: stats.data_tidak_cukup,
    menunggu_konfirmasi: stats.menunggu_konfirmasi,
    below_threshold: stats.below_threshold,
    top_rejection_reasons: top,
    stages: stats.stages,
  };
}

function buildBaseMeta(now: Date, dataStatus: string, dataSourceStatus: string): Record<string, unknown> {
  const fetchedAt = now.toISOString();
  return {
    supervisor_status: 'STANDBY',
    runtime_status: 'OK',
    status: 'OK',
    market_status: computeMarketStatus(now),
    data_status: dataStatus,
    data_source_status: dataSourceStatus,
    ranking_updated_at: null,
    source_timestamp: null,
    fetch_timestamp: fetchedAt,
    last_update: fetchedAt,
    timestamp: fetchedAt,
    ranking_updated_at_note:
      'Data harga adalah bar harian akhir hari (EOD) publik, bukan feed real-time.',
  };
}

function buildUnavailablePayload(
  now: Date,
  coverage: Record<string, unknown>,
  reason: string,
  audit: ProviderAuditEntry[]
): RankingPayload {
  const revision = now.getTime();
  return {
    ranking: [],
    ranking_by_period: emptyPeriods(),
    revision,
    meta: {
      ...buildBaseMeta(now, 'UNAVAILABLE', NO_APPROVED_SOURCE_ERROR_CODE),
      ranking_revision: revision,
      snapshot_id: `screening-unavailable-${now.toISOString()}`,
      active_candidates: 0,
      strategy_version: 'SAHAM-INTEL-SCREENING-V1',
      model_version: 'ATR-MOMENTUM-BARRIER-V1',
      rule_version: 'NINE-STAGE-V1',
      sources_used: [],
      providers: audit,
      coverage: {
        scope: 'UNAVAILABLE',
        status: 'UNAVAILABLE',
        offset: null,
        limit: null,
        batch_requested: 0,
        batch_processed: 0,
        batch_failed: 0,
        universe_total: null,
        next_offset: null,
        next_cursor: null,
        has_more: false,
        is_final_batch: true,
        full_coverage: false,
        partial: true,
        ...coverage,
        error: reason,
      },
      screening: {
        periods: emptyScreeningPeriods(),
        note:
          'Screening 9 tahap tidak dijalankan karena tidak ada sumber data pasar yang sah; tidak ada hasil yang dikarang.',
      },
      last_error: reason,
      disclaimer:
        'Data publik dapat tertunda/berubah dan tunduk pada ketentuan masing-masing sumber. Target harga adalah estimasi model, bukan jaminan hasil.',
    },
  };
}

function unavailableResult(
  now: Date,
  audit: ProviderAuditEntry[],
  params: ResolvedBatchParams | null,
  reason: string,
  extraCoverage: Record<string, unknown> = {},
  httpStatus = 503
): CollectResult {
  return {
    httpStatus,
    payload: buildUnavailablePayload(
      now,
      {
        ...(params ? { offset: params.offset, limit: params.limit } : {}),
        ...extraCoverage,
      },
      reason,
      audit
    ),
  };
}

function providerCallOptions(deadlineAt: number, capMs = 6000): ProviderCallOptions {
  const remaining = deadlineAt - Date.now();
  return {
    timeoutMs: Math.max(250, Math.min(capMs, remaining)),
    deadlineAt,
  };
}

function passesEarlyStages(analyses: PeriodAnalysis[]): boolean {
  return analyses.some((analysis) => analysis.stages.slice(0, 5).every((s) => s.status === 'PASS'));
}

export async function collectRanking(options: CollectOptions = {}): Promise<CollectResult> {
  const startedAt = Date.now();
  const now = options.now ?? new Date();
  const fetchedAt = now.toISOString();
  const budgetMs = Math.max(1000, options.deadlineMs ?? DEFAULT_BUDGET_MS);
  const deadlineAt = startedAt + budgetMs;
  const resolvedProviders = resolveProviders(options.providers);
  const { active: providers, audit } = resolvedProviders;
  const sleep = options.deps?.sleep;
  const maxAttempts = Math.max(1, Math.min(3, options.deps?.maxRetries ?? 2));

  const requestedSymbol =
    typeof options.symbol === 'string' && options.symbol.trim()
      ? options.symbol.trim().toUpperCase()
      : null;

  const paramResolution = resolveBatchParams({
    limit: options.limit,
    offset: options.offset,
    cursor: options.cursor,
  });
  const params = paramResolution.ok ? paramResolution.params : null;

  if (requestedSymbol && !DETAIL_SYMBOL_RE.test(requestedSymbol)) {
    return unavailableResult(
      now,
      audit,
      params,
      'Simbol tidak valid',
      { scope: 'SINGLE_SYMBOL', error_code: 'INVALID_SYMBOL' },
      400
    );
  }
  if (!paramResolution.ok) {
    return unavailableResult(
      now,
      audit,
      null,
      paramResolution.error,
      {
        scope: requestedSymbol ? 'SINGLE_SYMBOL' : 'UNAVAILABLE',
        error_code: 'INVALID_PAGINATION_PARAMS',
      },
      400
    );
  }
  const batchParams = params!;

  // Production: belum ada provider yang lolos audit -> UNAVAILABLE jujur, tanpa fetch apa pun.
  if (providers.length === 0) {
    return unavailableResult(now, audit, batchParams, NO_APPROVED_SOURCE_REASON, {
      error_code: NO_APPROVED_SOURCE_ERROR_CODE,
      providers_audited: audit.length,
      provider_status: audit.map((p) => ({ id: p.id, status: p.status, reason: p.reason })),
    });
  }

  if (requestedSymbol) {
    return collectSingleSymbol({
      now,
      fetchedAt,
      deadlineAt,
      requestedSymbol,
      providers,
      audit,
      sleep,
      maxAttempts,
    });
  }

  const retryOptions = {
    deadlineAt: deadlineAt - 150,
    maxAttempts,
    baseDelayMs: 120,
    maxDelayMs: 400,
    sleep,
  };

  // 1) Universe + indeks dari provider aktif (fallback berurutan bila gagal).
  const providerFailures: Array<{ provider_id: string; reason: string }> = [];
  let chosen: {
    provider: MarketDataProvider;
    entries: UniverseEntry[];
    rejected: Array<{ symbol: string; reason: string }>;
    indexBars: OhlcvBar[];
  } | null = null;

  for (const provider of providers) {
    try {
      const universeRaw = await withSourceRetry(
        () => provider.fetchUniverse(providerCallOptions(deadlineAt, 5000)),
        retryOptions
      );
      const parsedUniverse = parseUniverseEntries(universeRaw);
      if (parsedUniverse.entries.length === 0) {
        throw new SourceError('Daftar universe kosong dari provider', 'parse');
      }
      const indexRaw = await withSourceRetry(
        () => provider.fetchIndexBars(providerCallOptions(deadlineAt, 5000)),
        retryOptions
      );
      const parsedIndex = parseOhlcvSeries(indexRaw);
      chosen = {
        provider,
        entries: parsedUniverse.entries,
        rejected: parsedUniverse.rejected,
        indexBars: parsedIndex.bars,
      };
      break;
    } catch (error) {
      providerFailures.push({ provider_id: provider.id, reason: errorMessage(error) });
    }
  }

  if (!chosen) {
    const reason = `Sumber universe/indeks gagal: ${providerFailures.map((f) => `${f.provider_id}: ${f.reason}`).join('; ')}`;
    return unavailableResult(
      now,
      audit,
      batchParams,
      reason,
      {
        scope: 'UNAVAILABLE',
        error_code: 'SOURCE_UNAVAILABLE',
        providers_failed: providerFailures,
        batch_requested: batchParams.limit,
      },
      503
    );
  }

  const sorted = chosen.entries.slice().sort((a, b) => {
    const capDiff = (b.marketCap ?? -1) - (a.marketCap ?? -1);
    if (capDiff !== 0) return capDiff;
    return a.symbol.localeCompare(b.symbol);
  });
  const universeTotal = sorted.length;
  const entries = sorted.slice(batchParams.offset, batchParams.offset + batchParams.limit);
  const baseCoverage = {
    provider_id: chosen.provider.id,
    universe_rejected_count: chosen.rejected.length,
    universe_rejected_sample: chosen.rejected.slice(0, 10),
  };

  // Offset di luar universe: batch kosong yang jujur, bukan error.
  if (entries.length === 0) {
    const revision = now.getTime();
    return {
      httpStatus: 200,
      payload: {
        ranking: [],
        ranking_by_period: emptyPeriods(),
        revision,
        meta: {
          ...buildBaseMeta(now, 'END_OF_DAY', 'PUBLIC_EOD_SOURCE'),
          ranking_revision: revision,
          snapshot_id: `screening-empty-offset-${fetchedAt}`,
          active_candidates: 0,
          provider_id: chosen.provider.id,
          sources_used: [chosen.provider.label],
          providers: audit,
          coverage: {
            ...baseCoverage,
            scope: 'PARTIAL_BATCH',
            status: 'PARTIAL',
            offset: batchParams.offset,
            limit: batchParams.limit,
            batch_requested: 0,
            batch_processed: 0,
            batch_failed: 0,
            universe_total: universeTotal,
            next_offset: null,
            next_cursor: null,
            has_more: false,
            is_final_batch: true,
            full_coverage: false,
            partial: true,
            note: `Offset ${batchParams.offset} berada di luar universe (${universeTotal} saham); tidak ada batch yang diproses.`,
            error: null,
          },
          screening: {
            periods: emptyScreeningPeriods(),
            note: 'Tidak ada saham pada offset ini; screening tidak dijalankan.',
          },
        },
      },
    };
  }

  return runScreeningBatch({
    now,
    fetchedAt,
    deadlineAt,
    entries,
    indexBars: chosen.indexBars,
    universeTotal,
    universeRejectedCount: chosen.rejected.length,
    scope: 'PARTIAL_BATCH',
    offset: batchParams.offset,
    limit: batchParams.limit,
    provider: chosen.provider,
    audit,
    baseCoverage,
    sleep,
    maxAttempts,
  });
}

async function collectSingleSymbol(args: {
  now: Date;
  fetchedAt: string;
  deadlineAt: number;
  requestedSymbol: string;
  providers: MarketDataProvider[];
  audit: ProviderAuditEntry[];
  sleep?: (ms: number) => Promise<void>;
  maxAttempts: number;
}): Promise<CollectResult> {
  const { now, fetchedAt, deadlineAt, requestedSymbol, providers, audit, sleep, maxAttempts } = args;
  const retryOptions = {
    deadlineAt: deadlineAt - 150,
    maxAttempts,
    baseDelayMs: 120,
    maxDelayMs: 400,
    sleep,
  };
  const failures: string[] = [];
  for (const provider of providers) {
    try {
      const chartRaw = await withSourceRetry(
        () => provider.fetchDailyBars(requestedSymbol, providerCallOptions(deadlineAt, 6000)),
        retryOptions
      );
      const parsedChart = parseOhlcvSeries(chartRaw?.bars);
      const indexRaw = await withSourceRetry(
        () => provider.fetchIndexBars(providerCallOptions(deadlineAt, 5000)),
        retryOptions
      );
      const parsedIndex = parseOhlcvSeries(indexRaw);
      const chart: ProviderBarsResult = {
        symbol: requestedSymbol,
        companyName: chartRaw?.companyName ?? null,
        bars: parsedChart.bars,
        badBars: (chartRaw?.badBars ?? 0) + parsedChart.badBars,
      };
      return runScreeningBatch({
        now,
        fetchedAt,
        deadlineAt,
        entries: [
          {
            symbol: requestedSymbol,
            name: chart.companyName ?? '',
            marketCap: null,
            price: null,
            changePct: null,
            revenue: null,
          },
        ],
        indexBars: parsedIndex.bars,
        universeTotal: 1,
        universeRejectedCount: 0,
        scope: 'SINGLE_SYMBOL',
        offset: 0,
        limit: 1,
        provider,
        audit,
        baseCoverage: { provider_id: provider.id },
        prefetchedCharts: new Map([[requestedSymbol, chart]]),
        sleep,
        maxAttempts,
      });
    } catch (error) {
      failures.push(`${provider.id}: ${errorMessage(error)}`);
    }
  }

  const reason = `Data simbol ${requestedSymbol} tidak tersedia: ${failures.join('; ')}`;
  const isValidationFailure =
    providers.length > 0 &&
    failures.length === providers.length &&
    providers.every((_, index) => /validasi|tidak ditemukan|tidak valid/i.test(failures[index] ?? ''));
  return {
    ...unavailableResult(
      now,
      audit,
      { limit: 1, offset: 0 },
      reason,
      {
        scope: 'SINGLE_SYMBOL',
        error_code: isValidationFailure ? 'SYMBOL_NOT_FOUND' : 'SOURCE_UNAVAILABLE',
        failed: failures.slice(0, 10),
        batch_requested: 1,
        batch_failed: failures.length,
      },
      isValidationFailure ? 404 : 503
    ),
  };
}

interface BatchArgs {
  now: Date;
  fetchedAt: string;
  deadlineAt: number;
  entries: UniverseEntry[];
  indexBars: OhlcvBar[];
  universeTotal: number;
  universeRejectedCount: number;
  scope: 'PARTIAL_BATCH' | 'SINGLE_SYMBOL';
  offset: number;
  limit: number;
  provider: MarketDataProvider;
  audit: ProviderAuditEntry[];
  baseCoverage: Record<string, unknown>;
  prefetchedCharts?: Map<string, ProviderBarsResult>;
  sleep?: (ms: number) => Promise<void>;
  maxAttempts: number;
}

interface ChartOk {
  entry: UniverseEntry;
  chart: ProviderBarsResult;
}

interface SymbolFetchFailure {
  symbol: string;
  reason: string;
}

async function runScreeningBatch(args: BatchArgs): Promise<CollectResult> {
  const {
    now,
    fetchedAt,
    deadlineAt,
    entries,
    indexBars,
    universeTotal,
    universeRejectedCount,
    scope,
    offset,
    limit,
    provider,
    audit,
    baseCoverage,
    sleep,
    maxAttempts,
  } = args;
  const failures: SymbolFetchFailure[] = [];
  const deepFailures: string[] = [];

  const chartOk: ChartOk[] = [];
  if (args.prefetchedCharts) {
    for (const entry of entries) {
      const chart = args.prefetchedCharts.get(entry.symbol);
      if (chart) chartOk.push({ entry, chart });
      else failures.push({ symbol: entry.symbol, reason: 'Chart tidak tersedia' });
    }
  } else {
    const chartResults = await mapLimit(entries, CHART_CONCURRENCY, async (entry) => {
      if (Date.now() >= deadlineAt - 250) {
        return { entry, data: null as ProviderBarsResult | null, reason: 'Batas waktu permintaan habis sebelum fetch chart' };
      }
      try {
        const res = await withSourceRetry(
          () => provider.fetchDailyBars(entry.symbol, providerCallOptions(deadlineAt, 6000)),
          {
            deadlineAt: deadlineAt - 200,
            maxAttempts,
            baseDelayMs: 120,
            maxDelayMs: 400,
            sleep,
          }
        );
        if (!res || !Array.isArray(res.bars) || res.bars.length === 0) {
          throw new SourceError('Provider mengembalikan OHLCV kosong', 'parse');
        }
        const parsed = parseOhlcvSeries(res.bars);
        return {
          entry,
          data: {
            symbol: entry.symbol,
            companyName: res.companyName ?? entry.name,
            bars: parsed.bars,
            badBars: (res.badBars ?? 0) + parsed.badBars,
          },
          reason: null as string | null,
        };
      } catch (error) {
        return { entry, data: null as ProviderBarsResult | null, reason: errorMessage(error) };
      }
    });
    for (const r of chartResults) {
      if (r.data) chartOk.push({ entry: r.entry, chart: r.data });
      else failures.push({ symbol: r.entry.symbol, reason: r.reason ?? 'Gagal mengambil chart' });
    }
  }

  const nextOffset = offset + entries.length;
  const hasMore = scope === 'SINGLE_SYMBOL' ? false : nextOffset < universeTotal;
  const isFinalBatch = !hasMore;

  if (chartOk.length === 0) {
    const reason =
      failures.length > 0
        ? `Semua pengambilan chart dalam batch gagal: ${failures.slice(0, 3).map((f) => `${f.symbol} (${f.reason})`).join('; ')}`
        : 'Semua pengambilan chart dalam batch gagal';
    const coverage = {
      ...baseCoverage,
      scope,
      status: 'PARTIAL',
      offset,
      limit,
      batch_requested: entries.length,
      batch_processed: 0,
      batch_failed: failures.length,
      universe_total: universeTotal,
      next_offset: scope === 'SINGLE_SYMBOL' ? null : nextOffset,
      next_cursor: scope === 'PARTIAL_BATCH' && hasMore ? encodeCursor(nextOffset) : null,
      has_more: hasMore,
      is_final_batch: isFinalBatch,
      full_coverage: false,
      partial: true,
      failed: failures.slice(0, 20),
      error_code: 'BATCH_CHART_FAILED',
      note:
        scope === 'SINGLE_SYMBOL'
          ? 'Cakupan satu simbol; data tidak tersedia dari provider.'
          : `Batch offset ${offset} gagal total (${entries.length} saham diminta). Batch berikutnya belum diproses.`,
    };
    const result = unavailableResult(now, audit, { limit, offset }, reason, coverage, 503);
    const meta = result.payload.meta as Record<string, unknown>;
    meta.providers = audit;
    meta.sources_used = [];
    return result;
  }

  // Pra-saring cepat tahap 1-5 untuk menentukan simbol yang perlu fetch fundamental & berita.
  const partialInputs = new Map<string, ScreenInput>();
  for (const item of chartOk) {
    const companyName = item.entry.name || item.chart.companyName || '';
    partialInputs.set(item.chart.symbol, {
      symbol: item.chart.symbol,
      companyName,
      source: provider.label,
      bars: item.chart.bars,
      indexBars,
      badBars: item.chart.badBars,
      fundamentals: null,
      news: null,
      fetchedAt,
    });
  }

  const deepSymbols = new Map<string, { fundamentals: FundamentalsData | null; news: NewsData | null }>();
  const deepCandidates: string[] = [];
  for (const symbol of partialInputs.keys()) {
    const input = partialInputs.get(symbol)!;
    const pre = screenSymbolAllPeriods(input);
    if (passesEarlyStages(pre)) deepCandidates.push(symbol);
    deepSymbols.set(symbol, { fundamentals: null, news: null });
  }

  if (deepCandidates.length > 0) {
    const deepResults = await mapLimit(deepCandidates, DEEP_CONCURRENCY, async (symbol) => {
      if (Date.now() >= deadlineAt - 400) {
        deepFailures.push(`${symbol}: batas waktu permintaan habis sebelum fetch fundamental/berita`);
        return { symbol, fundamentals: null as FundamentalsData | null, news: null as NewsData | null };
      }
      const opts = providerCallOptions(deadlineAt, 5000);
      const retryOpts = {
        deadlineAt: deadlineAt - 200,
        maxAttempts,
        baseDelayMs: 100,
        maxDelayMs: 300,
        sleep,
      };
      const [fundRes, newsRes] = await Promise.allSettled([
        withSourceRetry(() => provider.fetchFundamentals(symbol, opts), retryOpts),
        withSourceRetry(() => provider.fetchNews(symbol, opts), retryOpts),
      ]);
      let fundamentals: FundamentalsData | null = null;
      let news: NewsData | null = null;
      if (fundRes.status === 'fulfilled') fundamentals = fundRes.value;
      else deepFailures.push(`${symbol} fundamental: ${errorMessage(fundRes.reason)}`);
      if (newsRes.status === 'fulfilled') news = newsRes.value;
      else deepFailures.push(`${symbol} berita: ${errorMessage(newsRes.reason)}`);
      return { symbol, fundamentals, news };
    });
    for (const r of deepResults) {
      deepSymbols.set(r.symbol, { fundamentals: r.fundamentals, news: r.news });
    }
  }

  const byPeriod = emptyPeriods();
  const statsByPeriod: Record<PeriodKey, PeriodStats> = {
    '1D': periodStatsTemplate(),
    '1W': periodStatsTemplate(),
    '1M': periodStatsTemplate(),
    '1Y': periodStatsTemplate(),
  };

  let latestSourceMs: number | null = null;
  let processed = 0;

  for (const item of chartOk) {
    const symbol = item.chart.symbol;
    const deep = deepSymbols.get(symbol);
    const base = partialInputs.get(symbol)!;
    const input: ScreenInput = {
      ...base,
      fundamentals: deep?.fundamentals ?? null,
      news: deep?.news ?? null,
    };

    const analyses = screenSymbolAllPeriods(input);
    processed += 1;
    const lastBar = item.chart.bars[item.chart.bars.length - 1];
    if (lastBar && (latestSourceMs === null || lastBar.timestamp > latestSourceMs)) {
      latestSourceMs = lastBar.timestamp;
    }

    for (const analysis of analyses) {
      const stats = statsByPeriod[analysis.period];
      stats.evaluated += 1;
      countStageStatuses(stats.stages, analysis.stages);
      if (analysis.belowThreshold) stats.below_threshold += 1;
      if (analysis.finalStatus === 'LOLOS' && analysis.candidate) {
        stats.lolos += 1;
        byPeriod[analysis.period].push(analysis.candidate);
      } else {
        if (analysis.finalStatus === 'DITOLAK') stats.ditolak += 1;
        else if (analysis.finalStatus === 'DATA TIDAK CUKUP') stats.data_tidak_cukup += 1;
        else stats.menunggu_konfirmasi += 1;
        const reason = analysis.rejectionReason ?? 'Tidak lulus';
        stats.rejectionReasons.set(reason, (stats.rejectionReasons.get(reason) ?? 0) + 1);
      }
    }
  }

  const uniqueLolos = new Set<string>();
  for (const period of PERIODS) {
    const sorted = [...byPeriod[period]].sort((a, b) => {
      const scoreDiff = (b.score ?? -1) - (a.score ?? -1);
      if (scoreDiff !== 0) return scoreDiff;
      const accDiff = b.accuracy - a.accuracy;
      if (accDiff !== 0) return accDiff;
      const rrDiff = b.risk_reward - a.risk_reward;
      if (rrDiff !== 0) return rrDiff;
      return a.symbol.localeCompare(b.symbol);
    });
    sorted.forEach((candidate, index) => {
      candidate.rank = index + 1;
      candidate.period_rank = index + 1;
      uniqueLolos.add(candidate.symbol);
    });
    byPeriod[period] = sorted;
  }

  const sourceTimestamp = latestSourceMs !== null ? new Date(latestSourceMs).toISOString() : null;
  const revision = now.getTime();
  const processedPeriods: Record<string, unknown> = {};
  for (const period of PERIODS) {
    processedPeriods[period] = finalizePeriodStats(statsByPeriod[period]);
  }

  const allOk = failures.length === 0 && processed === entries.length;
  const fullCoverage = scope === 'PARTIAL_BATCH' && offset === 0 && !hasMore && allOk;
  const coverageStatus = fullCoverage ? 'FULL_COVERAGE' : 'PARTIAL';
  const coverageScope =
    scope === 'SINGLE_SYMBOL'
      ? 'SINGLE_SYMBOL'
      : fullCoverage
        ? 'FULL_COVERAGE'
        : 'PARTIAL_BATCH';

  const scopeNote =
    scope === 'SINGLE_SYMBOL'
      ? 'Cakupan satu simbol atas permintaan detail; bukan seluruh BEI.'
      : `Batch offset ${offset}..${nextOffset - 1} dari universe ${universeTotal} saham: ` +
        `${entries.length} diminta, ${processed} diproses, ${failures.length} gagal chart. ` +
        (hasMore
          ? `Masih ada ${Math.max(0, universeTotal - nextOffset)} saham yang belum diproses pada batch berikutnya; bukan klaim seluruh BEI.`
          : failures.length > 0
            ? 'Batch terakhir memiliki kegagalan; cakupan siklus tidak penuh.'
            : 'Batch terakhir selesai tanpa kegagalan.');

  const meta: Record<string, unknown> = {
    ...buildBaseMeta(now, 'END_OF_DAY', 'PUBLIC_EOD_SOURCE'),
    ranking_updated_at: fetchedAt,
    source_timestamp: sourceTimestamp,
    last_update: fetchedAt,
    timestamp: fetchedAt,
    active_candidates: uniqueLolos.size,
    ranking_revision: revision,
    snapshot_id: `screening-${provider.id}-${fetchedAt}-${offset}`,
    provider_id: provider.id,
    strategy_version: 'SAHAM-INTEL-SCREENING-V1',
    model_version: 'ATR-MOMENTUM-BARRIER-V1',
    rule_version: 'NINE-STAGE-V1',
    data_freshness_note:
      'Diambil on-demand dari sumber publik harian (EOD); data bukan real-time dan hasil tidak disimpan.',
    sources_used: [provider.label],
    providers: audit,
    coverage: {
      ...baseCoverage,
      scope: coverageScope,
      status: coverageStatus,
      offset,
      limit,
      batch_requested: entries.length,
      batch_processed: processed,
      batch_failed: failures.length,
      failed_chart: failures.length,
      universe_total: universeTotal,
      universe_available_symbols: universeTotal,
      universe_rejected_count: universeRejectedCount,
      next_offset: scope === 'SINGLE_SYMBOL' ? null : nextOffset,
      next_cursor: scope === 'PARTIAL_BATCH' && hasMore ? encodeCursor(nextOffset) : null,
      has_more: hasMore,
      is_final_batch: isFinalBatch,
      full_coverage: fullCoverage,
      partial: !fullCoverage,
      failed: failures.slice(0, 20),
      deep_fetch_failed: deepFailures.slice(0, 20),
      note: scopeNote,
      error: allOk ? null : failures.length > 0 ? 'Sebagian saham dalam batch gagal diambil chartnya' : null,
    },
    screening: {
      periods: processedPeriods,
      note:
        'Screening 9 tahap dijalankan nyata untuk setiap horizon dengan data harian 5 tahun; ' +
        'hanya kandidat LOLOS yang dikirim di ranking_by_period. Ambang dan alasan internal tidak ditampilkan di tabel publik.',
    },
    disclaimer:
      'Data publik dapat tertunda/berubah dan tunduk pada ketentuan masing-masing sumber. Target harga adalah estimasi model, bukan jaminan hasil.',
  };

  return {
    httpStatus: 200,
    payload: {
      ranking: [],
      ranking_by_period: byPeriod,
      meta,
      revision,
    },
  };
}
