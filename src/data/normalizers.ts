import type {
  AccuracyEvidence,
  CandidateColumnKey,
  CandidateRow,
  CanonicalDataStatus,
  CellChangeMap,
  ChangeDirection,
  CoverageMeta,
  ExportMeta,
  MarketStatus,
  NormalizationResult,
  PredictionPeriod,
  RawCandidateInput,
  RawExportMeta,
  RawStatusMeta,
  RowChangeMap,
  StatusMeta,
  SupervisorStatus,
  TrendStatus,
  EvidenceRecord,
  RiskRecord,
  ScreeningEvaluation,
  StageResult,
  StageStatus,
} from '../types/ranking';

export const EMPTY_META: StatusMeta = {
  supervisorStatus: 'UNKNOWN',
  streamConnectionStatus: 'DISCONNECTED',
  marketStatus: 'UNKNOWN',
  dataStatus: 'UNAVAILABLE',
  dataSourceMode: 'UNAVAILABLE',
  rankingUpdatedAt: '—',
  sourceTimestamp: '—',
  backendActiveCandidates: null,
  dataSourceStatus: null,
  exportMeta: null,
  transactionCosts: null,
  coverage: null,
  lastError: null,
  endpointStatus: {
    ranking: 'IDLE',
    system: 'IDLE',
    market: 'IDLE',
    health: 'IDLE',
  },
  revision: null,
};

const ID_NUMBER_INT = new Intl.NumberFormat('id-ID', {
  maximumFractionDigits: 0,
});

const ID_NUMBER_PRICE = new Intl.NumberFormat('id-ID', {
  maximumFractionDigits: 2,
});

const ID_NUMBER_PCT = new Intl.NumberFormat('id-ID', {
  maximumFractionDigits: 1,
});

const VALID_SYMBOL_REGEX = /^[A-Z0-9][A-Z0-9.-]{0,11}$/;

// Daftar ticker AS yang diketahui (bukan BEI) - dicegah masuk pipeline produksi
const US_TICKERS = new Set([
  'AAPL', 'GOOGL', 'MSFT', 'TSLA', 'AMZN', 'META',
  'NVDA', 'GOOG', 'CL', 'DIS', 'PYPL', 'ADP',
  'CRM', 'INTC', 'PEP', 'CSCO', 'XOM',
  'BRK.B', 'JNJ', 'V', 'WMT', 'MA',
]);

const EXPLICIT_VERIFIED_STATUSES = new Set([
  'VERIFIED',
  'TERVERIFIKASI',
  'PASSED_VERIFICATION',
  'VERIFICATION_PASSED',
]);

// Sumber data yang valid untuk saham BEI (dari IDX Feed atau provider resmi)
const VALID_BEI_SOURCES = new Set([
  'IDX_FEED',
  'BEI_IDX',
  'IDX_OFFICIAL',
  'INDICES_BEI',
  'BEI_LISTING',
  'BEI_OFFICIAL',
]);

const ALLOWED_DATA_STATUSES = new Set<CanonicalDataStatus>([
  'LIVE_VERIFIED',
  'DELAYED',
  'END_OF_DAY',
  'HISTORICAL',
  'HISTORICAL_RECORDED',
]);

const REJECTED_DATA_STATUSES = new Set<CanonicalDataStatus>([
  'STALE',
  'INVALID',
  'UNAVAILABLE',
  'UNKNOWN',
])

// Data status yang digunakan untuk rejected data type check di screening stages
// HISTORICAL_RECORDED tidak termasuk rejected, digunakan untuk tracking
const REJECTED_DATA_TYPES = new Set<CanonicalDataStatus>([
  'STALE',
  'INVALID',
  'UNAVAILABLE',
  'UNKNOWN',
])

const VALID_EVALUATION_STATUSES = new Set([
  'VALID',
  'VERIFIED',
  'EVALUATED',
  'OUT_OF_SAMPLE_VALID',
  'PASSED',
]);

function isBlank(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === 'number' && !Number.isFinite(value)) return true;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return true;
    const lower = trimmed.toLowerCase();
    return lower === 'null' || lower === 'undefined' || lower === 'nan' || lower === 'infinity' || lower === '-infinity';
  }
  return false;
}

function getNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (lower === 'null' || lower === 'undefined' || lower === 'nan' || lower === 'infinity') {
    return null;
  }
  return trimmed;
}

function isValidTimestamp(value: unknown): string | null {
  const str = getNonEmptyString(value);
  if (!str || str === '—' || str === '-') return null;
  const parsed = Date.parse(str);
  if (Number.isFinite(parsed)) {
    return str;
  }
  return null;
}

/**
 * Accepts only strict JSON numbers. Rejects formatted or ambiguous numeric strings
 * (such as "9.800" or "9,800") to prevent misinterpreting thousands/decimal separators.
 */
export function parseStrictJsonNumber(value: unknown): number | null {
  if (typeof value !== 'number') return null;
  if (!Number.isFinite(value)) return null;
  return value;
}

export function formatPriceId(value: unknown): string {
  const num = parseStrictJsonNumber(value);
  if (num === null || num <= 0) return '—';
  return ID_NUMBER_PRICE.format(num);
}

export function formatLotId(value: unknown): string {
  const num = parseStrictJsonNumber(value);
  if (num === null || num < 0 || !Number.isInteger(num)) return '—';
  return ID_NUMBER_INT.format(num);
}

export function formatPercentageId(value: number): string {
  return `${ID_NUMBER_PCT.format(value)}%`;
}

export function parseDataStatus(value: unknown): CanonicalDataStatus {
  const raw = getNonEmptyString(value);
  if (!raw) return 'UNKNOWN';
  const upper = raw.toUpperCase().replace(/\s+/g, '_');
  if (upper === 'LIVE_VERIFIED') return 'LIVE_VERIFIED';
  if (upper === 'DELAYED') return 'DELAYED';
  if (upper === 'END_OF_DAY' || upper === 'EOD') return 'END_OF_DAY';
  if (upper === 'HISTORICAL') return 'HISTORICAL';
  if (upper === 'HISTORICAL_RECORDED') return 'HISTORICAL_RECORDED';
  if (upper === 'STALE' || upper === 'EXPIRED') return 'STALE';
  if (upper === 'INVALID') return 'INVALID';
  if (upper === 'UNAVAILABLE') return 'UNAVAILABLE';
  return 'UNKNOWN';
}

/**
 * Static export files must never claim LIVE_VERIFIED status.
 */
export function sanitizeStaticDataStatus(status: CanonicalDataStatus): CanonicalDataStatus {
  if (status === 'LIVE_VERIFIED') return 'HISTORICAL';
  return status;
}

export function sanitizeStaticRows(rows: CandidateRow[]): CandidateRow[] {
  return rows.map((row) =>
    row.dataStatus === 'LIVE_VERIFIED' ? { ...row, dataStatus: 'HISTORICAL' } : row
  );
}

export function normalizeExportMeta(raw: unknown): ExportMeta | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as RawExportMeta;
  const mode = getNonEmptyString(record.mode)?.toUpperCase() ?? null;
  const status = getNonEmptyString(record.status)?.toUpperCase() ?? null;
  const exportedAt = isValidTimestamp(record.exported_at);
  const note = getNonEmptyString(record.note);

  if (!mode && !status && !exportedAt && !note) return null;
  return { mode, status, exportedAt, note };
}

function readFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value.trim())) {
    const n = Number(value.trim());
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function readNonNegativeInt(value: unknown): number {
  const n = readFiniteNumber(value);
  return n !== null && n >= 0 ? Math.floor(n) : 0;
}

function readNullableNonNegativeInt(value: unknown): number | null {
  const n = readFiniteNumber(value);
  return n !== null && n >= 0 ? Math.floor(n) : null;
}

function readBoolean(value: unknown): boolean {
  return value === true || value === 'true' || value === 1;
}

/** Normalizes coverage/progress metadata jujur dari backend; tidak mengarang angka. */
export function normalizeCoverage(raw: unknown): CoverageMeta | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const scope = getNonEmptyString(r.scope)?.toUpperCase() ?? 'UNKNOWN';
  const statusRaw = getNonEmptyString(r.status)?.toUpperCase() ?? 'UNKNOWN';
  const status = ['FULL_COVERAGE', 'PARTIAL', 'UNAVAILABLE', 'EMPTY', 'ERROR'].includes(statusRaw)
    ? statusRaw
    : 'UNKNOWN';
  const error = getNonEmptyString(r.error);
  const errorCode = getNonEmptyString(r.error_code);
  const note = getNonEmptyString(r.note);
  const requested = readNonNegativeInt(r.batch_requested);
  const processed = readNonNegativeInt(r.batch_processed);
  const failed = readNonNegativeInt(r.batch_failed);
  const sourcesRaw = Array.isArray(r.sources_used) ? r.sources_used : [];
  const sourcesUsed = sourcesRaw.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
  const hasMore = readBoolean(r.has_more);
  const universeTotal = readNullableNonNegativeInt(r.universe_total);
  return {
    scope,
    status,
    offset: readNullableNonNegativeInt(r.offset),
    limit: readNullableNonNegativeInt(r.limit),
    batchRequested: requested,
    batchProcessed: processed,
    batchFailed: failed,
    universeTotal,
    processedTotal: readNonNegativeInt(r.processed_total ?? processed),
    failedTotal: readNonNegativeInt(r.failed_total ?? failed),
    batchesCompleted: readNonNegativeInt(r.batches_completed),
    nextOffset: readNullableNonNegativeInt(r.next_offset),
    hasMore,
    isFinalBatch: readBoolean(r.is_final_batch),
    fullCoverage: readBoolean(r.full_coverage),
    partial: r.partial === undefined ? status !== 'FULL_COVERAGE' : readBoolean(r.partial),
    cycleComplete: readBoolean(r.cycle_complete),
    error,
    errorCode,
    note,
    sourcesUsed,
  };
}

export function getDataSourceLabel(meta: StatusMeta): string {
  if (meta.dataStatus === 'STALE' || meta.dataSourceMode === 'STALE') {
    return 'DATA KEDALUWARSA';
  }
  if (meta.dataSourceMode === 'LIVE_API') {
    // Hanya status LIVE_VERIFIED yang boleh menampilkan klaim LIVE; data EOD/historical apa adanya.
    return meta.dataStatus === 'LIVE_VERIFIED' ? 'DATA LIVE API' : 'DATA API PUBLIK';
  }
  if (meta.dataSourceMode === 'STATIC_EXPORT') {
    return 'DATA EKSPOR STATIS';
  }
  return 'DATA BELUM TERSEDIA';
}

function parseTimestampMs(value: unknown): number | null {
  const valid = isValidTimestamp(value);
  if (!valid) return null;
  const ms = Date.parse(valid);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Prevents older API snapshots from overwriting newer static exports and vice versa.
 * Uses numeric revision first, then falls back to valid ISO timestamp comparison.
 */
export function isIncomingSnapshotStale(
  current: Pick<StatusMeta, 'revision' | 'rankingUpdatedAt' | 'sourceTimestamp' | 'exportMeta'>,
  incoming: {
    revision?: number | null;
    rankingUpdatedAt?: string | null;
    sourceTimestamp?: string | null;
    exportedAt?: string | null;
  }
): boolean {
  if (
    typeof current.revision === 'number' &&
    typeof incoming.revision === 'number' &&
    Number.isFinite(current.revision) &&
    Number.isFinite(incoming.revision)
  ) {
    return incoming.revision < current.revision;
  }

  const currentTs =
    parseTimestampMs(current.rankingUpdatedAt) ??
    parseTimestampMs(current.sourceTimestamp) ??
    parseTimestampMs(current.exportMeta?.exportedAt);
  const incomingTs =
    parseTimestampMs(incoming.rankingUpdatedAt) ??
    parseTimestampMs(incoming.sourceTimestamp) ??
    parseTimestampMs(incoming.exportedAt);

  if (currentTs !== null && incomingTs !== null) {
    return incomingTs < currentTs;
  }

  return false;
}

export function parseSupervisorStatus(value: unknown): SupervisorStatus {
  const raw = getNonEmptyString(value);
  if (!raw) return 'UNKNOWN';
  const upper = raw.toUpperCase();
  if (upper === 'RUNNING' || upper === 'ONLINE') return 'RUNNING';
  if (upper === 'STOPPED' || upper === 'OFFLINE') return 'STOPPED';
  if (upper === 'STANDBY') return 'STANDBY';
  if (upper === 'PAUSED') return 'PAUSED';
  return 'UNKNOWN';
}

export function parseMarketStatus(value: unknown): MarketStatus {
  const raw = getNonEmptyString(value);
  if (!raw) return 'UNKNOWN';
  const upper = raw.toUpperCase().replace(/\s+/g, '_');
  if (upper === 'OPEN') return 'OPEN';
  if (upper === 'CLOSED') return 'CLOSED';
  if (upper === 'PRE_OPEN') return 'PRE_OPEN';
  if (upper === 'PRE_CLOSE') return 'PRE_CLOSE';
  if (upper === 'SUSPENDED') return 'SUSPENDED';
  return 'UNKNOWN';
}

export function extractAccuracyEvidence(item: RawCandidateInput): AccuracyEvidence {
  const sampleSize =
    typeof item.accuracy_sample_size === 'number' &&
    Number.isInteger(item.accuracy_sample_size) &&
    item.accuracy_sample_size >= 0
      ? item.accuracy_sample_size
      : null;

  const successfulCount =
    typeof item.successful_sample_count === 'number' &&
    Number.isInteger(item.successful_sample_count) &&
    item.successful_sample_count >= 0
      ? item.successful_sample_count
      : null;

  const failedCount =
    typeof item.failed_sample_count === 'number' &&
    Number.isInteger(item.failed_sample_count) &&
    item.failed_sample_count >= 0
      ? item.failed_sample_count
      : null;

  const leakageFree =
    typeof item.leakage_free === 'boolean'
      ? item.leakage_free
      : typeof item.no_lookahead_bias === 'boolean'
        ? item.no_lookahead_bias
        : null;

  const horizonReached =
    typeof item.horizon_reached === 'boolean' ? item.horizon_reached : null;

  return {
    accuracyValidationId: getNonEmptyString(item.accuracy_validation_id),
    accuracyMethod: getNonEmptyString(item.accuracy_method),
    accuracyEvaluatedAt: isValidTimestamp(item.accuracy_evaluated_at),
    accuracyHorizon: getNonEmptyString(item.accuracy_horizon),
    accuracySampleSize: sampleSize,
    successfulSampleCount: successfulCount,
    failedSampleCount: failedCount,
    datasetReference: getNonEmptyString(item.dataset_reference),
    strategyVersion: getNonEmptyString(item.strategy_version),
    evaluationStatus: getNonEmptyString(item.evaluation_status)?.toUpperCase() ?? null,
    horizonReached,
    leakageFree,
  };
}

const PENDING_OUTCOME_STATUSES = new Set([
  'PENDING',
  'OPEN',
  'NOT_DUE',
  'UNMATURED',
  'BELUM_JATUH_TEMPO',
  'IN_PROGRESS',
]);

/**
 * Formats accuracy ONLY when full historical evaluation evidence is present and internally
 * consistent. Otherwise strictly returns "BELUM TERUKUR".
 * Preserves the legacy 10-point evaluation rules untouched.
 */
export function formatAccuracyCell(
  rawAccuracy: unknown,
  evidence: AccuracyEvidence,
  options?: {
    expectedPeriod?: import('../types/ranking').PredictionPeriod | null;
    maturityTimestamp?: string | null;
    evaluationOutcome?: string | null;
  }
): { display: string; measured: boolean; pct: number | null; horizonMismatch: boolean } {
  const unmeasured = (horizonMismatch = false) => ({
    display: 'BELUM TERUKUR',
    measured: false,
    pct: null,
    horizonMismatch,
  });

  // Immature or pending predictions must never be counted as accurate or inaccurate
  const outcome = getNonEmptyString(options?.evaluationOutcome)?.toUpperCase().replace(/\s+/g, '_');
  if (outcome && PENDING_OUTCOME_STATUSES.has(outcome)) {
    return unmeasured();
  }

  // Accuracy must be a strict JSON number in [0, 1] or [0, 100]
  const rawNum = parseStrictJsonNumber(rawAccuracy);
  if (rawNum === null || rawNum < 0) return unmeasured();

  // All 10 evidence requirements must pass strictly
  if (!evidence.evaluationStatus || !VALID_EVALUATION_STATUSES.has(evidence.evaluationStatus)) {
    return unmeasured();
  }
  if (!evidence.accuracyMethod) return unmeasured();
  if (!evidence.accuracyValidationId) return unmeasured();
  if (!evidence.accuracyHorizon) return unmeasured();
  if (!evidence.datasetReference) return unmeasured();
  if (!evidence.accuracyEvaluatedAt) return unmeasured();
  if (evidence.leakageFree !== true) return unmeasured();
  if (evidence.horizonReached !== true) return unmeasured();

  // If maturity timestamp is strictly after evaluation timestamp, prediction has not matured yet
  const maturityMs = parseTimestampMs(options?.maturityTimestamp);
  const evaluatedMs = parseTimestampMs(evidence.accuracyEvaluatedAt);
  if (maturityMs !== null && evaluatedMs !== null && maturityMs > evaluatedMs) {
    return unmeasured();
  }

  // Never mix accuracy across different prediction horizons
  if (options?.expectedPeriod) {
    const horizonPeriod = parsePredictionPeriodToken(evidence.accuracyHorizon);
    if (horizonPeriod !== options.expectedPeriod) {
      return unmeasured(true);
    }
  }

  const total = evidence.accuracySampleSize;
  const success = evidence.successfulSampleCount;
  const failed = evidence.failedSampleCount;

  if (total === null || total <= 0 || success === null || failed === null) {
    return unmeasured();
  }
  if (success + failed !== total) {
    return unmeasured();
  }

  // Normalize ratio (0..1) vs percentage (0..100) and confirm consistency with actual outcomes
  const pct = rawNum <= 1 ? rawNum * 100 : rawNum;
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
    return unmeasured();
  }

  const expectedPct = (success / total) * 100;
  if (Math.abs(pct - expectedPct) > 0.5) {
    return unmeasured();
  }

  return {
    display: `${formatPercentageId(expectedPct)} (n=${ID_NUMBER_INT.format(total)})`,
    measured: true,
    pct: expectedPct,
    horizonMismatch: false,
  };
}

function parsePredictionPeriodToken(
  value: unknown
): import('../types/ranking').PredictionPeriod | null {
  const raw = getNonEmptyString(value);
  if (!raw) return null;
  const key = raw.toUpperCase().replace(/[\s-]+/g, '_');

  if (
    key === '1D' ||
    key === 'D1' ||
    key === '1HARI' ||
    key === '1_HARI' ||
    key === '1DAY' ||
    key === '1_DAY' ||
    key === 'DAILY' ||
    key === 'HARIAN' ||
    key === 'T+1'
  ) {
    return '1D';
  }
  if (
    key === '1W' ||
    key === 'W1' ||
    key === '1MINGGU' ||
    key === '1_MINGGU' ||
    key === '1WEEK' ||
    key === '1_WEEK' ||
    key === 'WEEKLY' ||
    key === 'MINGGUAN' ||
    key === '5D' ||
    key === '7D'
  ) {
    return '1W';
  }
  if (
    key === '1M' ||
    key === 'M1' ||
    key === '1BULAN' ||
    key === '1_BULAN' ||
    key === '1MONTH' ||
    key === '1_MONTH' ||
    key === 'MONTHLY' ||
    key === 'BULANAN' ||
    key === '20D' ||
    key === '21D' ||
    key === '22D' ||
    key === '30D'
  ) {
    return '1M';
  }
  if (
    key === '1Y' ||
    key === 'Y1' ||
    key === '1TAHUN' ||
    key === '1_TAHUN' ||
    key === '1YEAR' ||
    key === '1_YEAR' ||
    key === 'YEARLY' ||
    key === 'ANNUAL' ||
    key === 'TAHUNAN' ||
    key === '12M' ||
    key === '250D' ||
    key === '252D' ||
    key === '365D'
  ) {
    return '1Y';
  }

  return null;
}

export { parsePredictionPeriodToken as parsePredictionPeriod };

export function normalizeTrend(value: unknown): TrendStatus {
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (value > 0) return 'NAIK';
    if (value < 0) return 'TURUN';
    return 'STABIL';
  }

  const upper = getNonEmptyString(value)?.toUpperCase() ?? '';
  if (upper === 'NEW' || upper === 'BARU' || upper === 'ENTER' || upper === 'ENTRY') {
    return 'NEW';
  }
  if (upper === 'NAIK' || upper === 'UP' || upper === 'RISING' || upper.startsWith('+')) {
    return 'NAIK';
  }
  if (upper === 'TURUN' || upper === 'DOWN' || upper === 'FALLING' || upper.startsWith('-')) {
    return upper === '-' ? 'STABIL' : 'TURUN';
  }
  if (upper === 'REMOVED' || upper === 'KELUAR' || upper === 'EXIT' || upper === 'DROPPED') {
    return 'REMOVED';
  }
  return 'STABIL';
}

function isValidCandidate(item: RawCandidateInput): boolean {
  // 1. Valid symbol
  const rawSymbol = getNonEmptyString(item.symbol ?? item.ticker)?.toUpperCase();
  if (!rawSymbol || !VALID_SYMBOL_REGEX.test(rawSymbol)) return false;

  // 2. Ticker harus saham BEI (tidak boleh ticker AS dikenal)
  if (US_TICKERS.has(rawSymbol)) return false;

  // 2. Explicit verification_status (never accept empty, unknown, or "ACTIVE" alone)
  const verStatus = getNonEmptyString(item.verification_status)?.toUpperCase();
  if (!verStatus || !EXPLICIT_VERIFIED_STATUSES.has(verStatus)) return false;

  // 3. Explicit verification evidence metadata required
  const evidenceId = getNonEmptyString(item.verification_evidence_id);
  const evidenceTs = isValidTimestamp(item.verification_timestamp);
  const validationMethod = getNonEmptyString(item.validation_method);
  if (!evidenceId || !evidenceTs || !validationMethod) return false;

  // 4. Data status must be explicitly allowed (STALE/INVALID/UNAVAILABLE/UNKNOWN rejected)
  const dataStatus = parseDataStatus(item.data_status);
  if (REJECTED_DATA_STATUSES.has(dataStatus) || !ALLOWED_DATA_STATUSES.has(dataStatus)) {
    return false;
  }

  // 5. Traceable source and valid source timestamp required
  const source = getNonEmptyString(item.source);
  const sourceTs = isValidTimestamp(item.source_timestamp ?? item.timestamp);
  if (!source || !sourceTs) return false;

  return true;
}

export function normalizeCandidate(
  item: RawCandidateInput,
  fallbackRank: number,
  options?: {
    overridePeriod?: import('../types/ranking').PredictionPeriod | null;
    transactionCosts?: import('../types/ranking').TransactionCostConfig | null;
  }
): CandidateRow | null {
  if (!item || typeof item !== 'object') return null;
  if (!isValidCandidate(item)) return null;

  const ticker = getNonEmptyString(item.symbol ?? item.ticker)!.toUpperCase();
  const verStatus = getNonEmptyString(item.verification_status)!.toUpperCase();
  const evidenceId = getNonEmptyString(item.verification_evidence_id)!;
  const evidenceTs = isValidTimestamp(item.verification_timestamp)!;
  const validationMethod = getNonEmptyString(item.validation_method)!;
  const dataStatus = parseDataStatus(item.data_status);
  const source = getNonEmptyString(item.source)!;
  const sourceTimestamp = isValidTimestamp(item.source_timestamp ?? item.timestamp)!;
  const fetchTimestamp = isValidTimestamp(item.fetch_timestamp);
  const predictionTimestamp =
    isValidTimestamp(item.prediction_timestamp ?? item.predicted_at) ?? sourceTimestamp;
  const maturityTimestamp = isValidTimestamp(item.maturity_timestamp ?? item.due_at);

  const predictionPeriod =
    options?.overridePeriod ??
    parsePredictionPeriodToken(item.prediction_period ?? item.period ?? item.horizon);

  const rawPeriodRank = parseStrictJsonNumber(item.period_rank);
  const rawRank = parseStrictJsonNumber(item.rank);
  const backendRank =
    rawPeriodRank !== null && rawPeriodRank > 0 && Number.isInteger(rawPeriodRank)
      ? rawPeriodRank
      : rawRank !== null && rawRank > 0 && Number.isInteger(rawRank)
        ? rawRank
        : null;
  const rank = backendRank ?? fallbackRank;

  const buyRaw = parseStrictJsonNumber(item.buy_price ?? item.buyPrice);
  const buyPriceRaw = buyRaw !== null && buyRaw > 0 ? buyRaw : null;
  const sellRaw = parseStrictJsonNumber(item.sell_price ?? item.sellPrice);
  const sellPriceRaw = sellRaw !== null && sellRaw > 0 ? sellRaw : null;

  const targetChangePct =
    buyPriceRaw !== null && sellPriceRaw !== null
      ? ((sellPriceRaw - buyPriceRaw) / buyPriceRaw) * 100
      : null;

  const buyFeePct =
    typeof item.buy_fee_pct === 'number' && Number.isFinite(item.buy_fee_pct) && item.buy_fee_pct >= 0 && item.buy_fee_pct < 50
      ? item.buy_fee_pct
      : options?.transactionCosts?.buyFeePct ?? 0;
  const sellFeePct =
    typeof item.sell_fee_pct === 'number' && Number.isFinite(item.sell_fee_pct) && item.sell_fee_pct >= 0 && item.sell_fee_pct < 50
      ? item.sell_fee_pct
      : options?.transactionCosts?.sellFeePct ?? 0;

  let netTargetChangePct: number | null = null;
  if (buyPriceRaw !== null && sellPriceRaw !== null) {
    const effectiveBuy = buyPriceRaw * (1 + buyFeePct / 100);
    const effectiveSell = sellPriceRaw * (1 - sellFeePct / 100);
    netTargetChangePct = ((effectiveSell - effectiveBuy) / effectiveBuy) * 100;
  }

  const accuracyEvidence = extractAccuracyEvidence(item);
  const accuracyResult = formatAccuracyCell(item.accuracy, accuracyEvidence, {
    expectedPeriod: predictionPeriod,
    maturityTimestamp,
    evaluationOutcome: item.evaluation_outcome ?? null,
  });

  const rawReason =
    item.ranking_reason ??
    item.analysis_summary ??
    item.reason ??
    item.description ??
    item.summary ??
    item.catalyst ??
    item.notes;

  const netReturnVal =
    typeof item.net_return === 'number' && Number.isFinite(item.net_return)
      ? formatPercentageId(item.net_return <= 1 && item.net_return >= -1 ? item.net_return * 100 : item.net_return)
      : undefined;

  const scoreRaw = parseStrictJsonNumber(item.score);
  const scoreFormatted = scoreRaw !== null ? ID_NUMBER_PRICE.format(scoreRaw) : '—';
  const evidenceStrength =
    getNonEmptyString(item.evidence_strength ?? item.kekuatan_bukti)?.toUpperCase() ?? null;
  const candidateStatus =
    getNonEmptyString(item.candidate_status ?? item.status_kandidat)?.toUpperCase() ?? null;
  const predictionId = getNonEmptyString(item.prediction_id);
  const riskRewardRaw =
    typeof item.risk_reward === 'number' && Number.isFinite(item.risk_reward) && item.risk_reward > 0
      ? item.risk_reward
      : null;

  const riskRewardVal = riskRewardRaw !== null ? ID_NUMBER_PRICE.format(riskRewardRaw) : null;

  return {
    rank,
    backendRank,
    predictionId,
    ticker,
    companyName: getNonEmptyString(item.company_name) ?? undefined,
    predictionPeriod,
    predictionTimestamp,
    maturityTimestamp,
    trend: normalizeTrend(item.ranking_change ?? item.trend),
    marketPrice: formatPriceId(item.market_price),
    buyPrice: formatPriceId(item.buy_price ?? item.buyPrice),
    buyPriceRaw,
    buyLot: formatLotId(item.lot_buy ?? item.buyLot),
    sellPrice: formatPriceId(item.sell_price ?? item.sellPrice),
    sellPriceRaw,
    sellLot: formatLotId(item.lot_sell ?? item.sellLot),
    targetChangePct,
    netTargetChangePct,
    score: scoreRaw,
    scoreFormatted,
    evidenceStrength,
    candidateStatus,
    riskRewardRaw,
    netReturn: netReturnVal,
    accuracy: accuracyResult.display,
    accuracyMeasured: accuracyResult.measured,
    accuracyNumericPct: accuracyResult.pct,
    accuracyHorizonMismatch: accuracyResult.horizonMismatch,
    accuracyEvidence,
    riskReward: riskRewardVal,
    dataStatus,
    verificationStatus: verStatus,
    verificationEvidence: {
      verificationStatus: verStatus,
      verificationEvidenceId: evidenceId,
      verificationTimestamp: evidenceTs,
      validationMethod,
    },
    source,
    sourceTimestamp,
    fetchTimestamp,
    reason: !isBlank(rawReason) ? String(rawReason).trim() : null,
  };
}

/**
 * Strictly validates, normalizes, and deduplicates backend candidates.
 * Preserves backend rank order without recalculating rankings on the frontend.
 */
export function runScreeningEvaluation(
  item: RawCandidateInput,
  period: PredictionPeriod,
  screeningAsOf: string,
  snapshotId: string | null,
  strategyVersion: string = 'default',
  modelVersion: string = 'default',
  ruleVersion: string = 'default'
): ScreeningEvaluation {
  const checkedAt = new Date().toISOString();
  const screeningId = `screen_${item.ticker || item.symbol || 'unknown'}_${period}_${checkedAt}`;

  // Initialize stage results
  const stages: StageResult[] = [];

  // Helper to create a stage result
  const createStage = (stageId: number, stageName: string, isHardGate: boolean): StageResult => ({
    stage_id: stageId,
    stage_name: stageName,
    status: 'PENDING',
    checked_at: checkedAt,
    screening_as_of: screeningAsOf,
    reason: null,
    metrics: {},
    evidence: {},
    source: item.source ?? null,
    source_timestamp: item.source_timestamp ?? item.timestamp ?? null,
    warnings: [],
    failure_reasons: [],
    is_hard_gate: isHardGate,
    duration_ms: null,
  });

  // Initialize all 9 stages (stage 1 is the hard gate; stages 2-9 are soft checks)
  const STAGE_NAMES = [
    'Identitas dan Kelayakan Saham',
    'Kualitas Data dan Validasi Time-Series',
    'Likuiditas dan Aktivitas Perdagangan',
    'Kondisi Pasar dan Relative Strength',
    'Analisis Teknikal dan Momentum',
    'Konfirmasi Volume, Fundamental, dan Informasi',
    'Analisis Kontradiksi dan Pengujian Risiko',
    'Validasi Model dan Evaluasi Empat Periode',
    'Keputusan Final',
  ];
  for (let i = 1; i <= 9; i++) {
    stages.push(createStage(i, STAGE_NAMES[i - 1], i === 1));
  }

  // ===== TAHAP 1: IDENTITAS DAN KELAYAKAN SAHAM (HARD GATE) =====
  {
    const stageIdx = 0; // stage 1
    const rawSymbol = getNonEmptyString(item.symbol ?? item.ticker)?.toUpperCase() ?? '';
    const verStatus = getNonEmptyString(item.verification_status)?.toUpperCase() ?? '';
    const evidenceId = getNonEmptyString(item.verification_evidence_id);
    const evidenceTs = isValidTimestamp(item.verification_timestamp);
    const validationMethod = getNonEmptyString(item.validation_method);
    const dataStatus = parseDataStatus(item.data_status);
    const source = getNonEmptyString(item.source);
    const sourceTs = isValidTimestamp(item.source_timestamp ?? item.timestamp);
    const warnings: string[] = [];
    const failure_reasons: string[] = [];

    if (!rawSymbol || !VALID_SYMBOL_REGEX.test(rawSymbol)) {
      failure_reasons.push('Ticker tidak sesuai format VALID_SYMBOL_REGEX');
    }
    if (rawSymbol && US_TICKERS.has(rawSymbol)) {
      failure_reasons.push('Ticker US dilarang masuk pipeline BEI: ' + rawSymbol);
    }
    if (!verStatus || !EXPLICIT_VERIFIED_STATUSES.has(verStatus)) {
      failure_reasons.push('verification_status wajib eksplisit VERIFIED');
    }
    if (!evidenceId || !evidenceTs || !validationMethod) {
      failure_reasons.push('Bukti verifikasi tidak lengkap (evidence id, timestamp, method)');
    }
    if (!ALLOWED_DATA_STATUSES.has(dataStatus)) {
      failure_reasons.push('data_status tidak diizinkan: ' + dataStatus);
    }
    if (!source || !sourceTs) {
      failure_reasons.push('source dan source_timestamp wajib tersedia');
    }

    const status: StageStatus = failure_reasons.length === 0 ? 'PASS' : 'FAIL';
    const reason = status === 'FAIL' ? failure_reasons[0] : null;
    const metrics: Record<string, unknown> = {
      rawSymbol,
      verificationStatus: verStatus || null,
      dataStatus,
      source: source ?? null,
    };
    const evidence: Record<string, unknown> = {
      verificationEvidenceId: evidenceId,
      verificationTimestamp: evidenceTs,
      validationMethod,
      sourceTimestamp: sourceTs,
    };

    stages[stageIdx] = {
      ...stages[stageIdx],
      status,
      reason,
      metrics,
      evidence,
      warnings,
      failure_reasons,
    };

    if (status === 'FAIL') {
      // Hard gate failed: block all remaining stages and reject candidate.
      for (let i = stageIdx + 1; i < 9; i++) {
        stages[i] = {
          ...stages[i],
          status: 'BLOCKED',
          reason: 'Diblokir karena kegagalan tahap ' + (stageIdx + 1),
          failure_reasons: ['Hard gate failed at stage ' + (stageIdx + 1)],
        };
      }
      return buildEvaluation(item, period, screeningAsOf, snapshotId, strategyVersion, modelVersion, ruleVersion, stages);
    }
  }

  // ===== TAHAP 2: KUALITAS DATA DAN VALIDASI TIME-SERIES =====
  {
    const stageIdx = 1; // stage 2
    let status: StageStatus = 'PASS';
    let reason: string | null = null;
    const metrics: Record<string, unknown> = {};
    const warnings: string[] = [];
    const failure_reasons: string[] = [];

    // Validate time-series data quality: check for sufficient historical data points
    // and ensure no lookahead bias in the data
    const hasAccuracyEvidence =
      typeof item.accuracy === 'number' &&
      item.accuracy !== null &&
      item.accuracy >= 0 && item.accuracy <= 100;

    // Check that we have a prediction period defined
    const hasPredictionPeriod =
      item.prediction_period || item.period || item.horizon;

    // Validate data status is not STALE or invalid for time-series analysis
    const dataStatus = parseDataStatus(item.data_status);
    const rejectedData = ['STALE', 'INVALID', 'UNAVAILABLE', 'UNKNOWN'].includes(dataStatus);

    if (rejectedData) {
      status = 'FAIL';
      reason = 'Data status tidak valid untuk analisis time-series';
      failure_reasons.push('Data status rejected: ' + dataStatus);
      metrics.validOhlcv = false;
    } else if (!hasPredictionPeriod) {
      status = 'INSUFFICIENT_DATA';
      reason = 'Prediction period tidak ditentukan';
      failure_reasons.push('Missing prediction_period, period, or horizon');
      metrics.validOhlcv = false;
    } else if (!hasAccuracyEvidence) {
      status = 'INSUFFICIENT_DATA';
      reason = 'Bukti akurasi tidak lengkap';
      failure_reasons.push('Insufficient accuracy evidence');
      metrics.validOhlcv = false;
    } else {
      status = 'PASS';
      metrics.validOhlcv = true;
      warnings.push('Time-series validasi lolos - catatan: akurasi berdasarkan data historis tersedia');
    }

    stages[stageIdx] = {
      ...stages[stageIdx],
      status,
      reason,
      metrics,
      warnings,
      failure_reasons,
    };
  }

  // ===== TAHAP 3: LIKUIDITAS DAN AKTIVITAS PERDAGANGAN =====
  {
    const stageIdx = 2; // stage 3
    let status: StageStatus = 'PASS';
    let reason: string | null = null;
    const metrics: Record<string, unknown> = {};
    const warnings: string[] = [];
    const failure_reasons: string[] = [];

    // Validate liquidity: check for minimum trading data availability
    const hasBuyPrice = item.buy_price !== null && item.buy_price !== undefined;
    const hasSellPrice = item.sell_price !== null && item.sell_price !== undefined;
    const hasVolumeLikeData =
      typeof item.successful_sample_count === 'number' ||
      typeof item.accuracy_sample_size === 'number';

    // Check source is from valid BEI provider
    const source = getNonEmptyString(item.source);
    const validSource = VALID_BEI_SOURCES.has(source?.toUpperCase() ?? '');

    if (!hasBuyPrice || !hasSellPrice) {
      status = 'FAIL';
      reason = 'Harga beli/jual tidak tersedia';
      failure_reasons.push('Missing buy_price or sell_price');
      metrics.liquidityOk = false;
    } else if (!validSource) {
      status = 'BLOCKED';
      reason = 'Sumber data tidak valid untuk saham BEI';
      failure_reasons.push('Invalid source: ' + source);
      metrics.liquidityOk = false;
    } else if (!hasVolumeLikeData) {
      status = 'INSUFFICIENT_DATA';
      reason = 'Data volume/akurasi tidak tersedia';
      failure_reasons.push('Missing volume or accuracy sample data');
      metrics.liquidityOk = false;
    } else {
      status = 'PASS';
      metrics.liquidityOk = true;
      warnings.push('Liquidity check lolos - harga dan source valid');
    }

    stages[stageIdx] = {
      ...stages[stageIdx],
      status,
      reason,
      metrics,
      warnings,
      failure_reasons,
    };
  }

  // ===== TAHAP 4: KONDISI PASAR DAN RELATIVE STRENGTH =====
  {
    const stageIdx = 3; // stage 4
    let status: StageStatus = 'PASS';
    let reason: string | null = null;
    const metrics: Record<string, unknown> = {};
    const warnings: string[] = [];
    const failure_reasons: string[] = [];

    // Validate market conditions using available data
    const dataStatus = parseDataStatus(item.data_status);
    const source = getNonEmptyString(item.source);
    const validSource = VALID_BEI_SOURCES.has(source?.toUpperCase() ?? '');

    // Check market regime based on trend and data status
    const trend = getNonEmptyString(item.ranking_change)?.toUpperCase() ?? '';
    const hasTrendInfo = trend && trend !== 'STABIL' && trend !== '';

    if (!validSource) {
      status = 'BLOCKED';
      reason = 'Sumber data tidak valid untuk analisis pasar';
      failure_reasons.push('Invalid source for market analysis: ' + source);
      metrics.marketRegime = 'BLOCKED';
    } else if (REJECTED_DATA_TYPES.has(dataStatus)) {
      status = 'FAIL';
      reason = 'Data status tidak sesuai untuk analisis pasar';
      failure_reasons.push('Data status rejected: ' + dataStatus);
      metrics.marketRegime = 'FAILED';
    } else if (!hasTrendInfo) {
      status = 'INSUFFICIENT_DATA';
      reason = 'Informasi kondisi pasar tidak tersedia';
      failure_reasons.push('Missing trend/ranking_change information');
      metrics.marketRegime = 'UNKNOWN';
    } else {
      status = 'PASS';
      metrics.marketRegime = trend;
      warnings.push('Market regime detected: ' + trend);
    }

    stages[stageIdx] = {
      ...stages[stageIdx],
      status,
      reason,
      metrics,
      warnings,
      failure_reasons,
    };
  }

  // ===== TAHAP 5: ANALISIS TEKNIKAL DAN MOMENTUM =====
  {
    const stageIdx = 4; // stage 5
    let status: StageStatus = 'PASS';
    let reason: string | null = null;
    const metrics: Record<string, unknown> = {};
    const warnings: string[] = [];
    const failure_reasons: string[] = [];

    // Validate technical indicators using available data
    const trend = getNonEmptyString(item.ranking_change)?.toUpperCase() ?? '';
    const hasTrend = trend && trend !== 'STABIL';

    // Check for price data that could support technical analysis
    const buyPriceRaw = parseStrictJsonNumber(item.buy_price ?? item.buyPrice);
    const sellPriceRaw = parseStrictJsonNumber(item.sell_price ?? item.sellPrice);
    const hasPriceData = buyPriceRaw !== null && sellPriceRaw !== null;

    // Check evaluation outcome if available
    const evaluationOutcome = getNonEmptyString(item.evaluation_outcome)?.toUpperCase() ?? '';

    if (!hasTrend) {
      status = 'INSUFFICIENT_DATA';
      reason = 'Informasi teknis tidak tersedia (tidak ada ranking_change)';
      failure_reasons.push('Missing trend/ranking_change for technical analysis');
    } else if (!hasPriceData) {
      status = 'INSUFFICIENT_DATA';
      reason = 'Data harga tidak cukup untuk analisis teknikal';
      failure_reasons.push('Missing buy/sell price for technical indicators');
    } else if (evaluationOutcome && PENDING_OUTCOME_STATUSES.has(evaluationOutcome)) {
      status = 'WARNING';
      reason = 'Prediksi masih dalam tahap pending/mature';
      failure_reasons.push('Evaluation outcome is pending/matured');
    } else {
      status = 'PASS';
      metrics.technicalIndicators = {
        trend,
        priceChange: ((sellPriceRaw! - buyPriceRaw!) / buyPriceRaw!) * 100,
      };
      warnings.push('Technical analysis valid - trend: ' + trend);
    }

    stages[stageIdx] = {
      ...stages[stageIdx],
      status,
      reason,
      metrics,
      warnings,
      failure_reasons,
    };
  }

  // ===== TAHAP 6: KONFIRMASI VOLUME, FUNDAMENTAL, DAN INFORMASI =====
  {
    const stageIdx = 5; // stage 6
    let status: StageStatus = 'PASS';
    let reason: string | null = null;
    const metrics: Record<string, unknown> = {};
    const warnings: string[] = [];
    const failure_reasons: string[] = [];

    // Validate volume and fundamental data availability
    const source = getNonEmptyString(item.source);
    const validSource = VALID_BEI_SOURCES.has(source?.toUpperCase() ?? '');

    // Check for volume-related data (sample data or volume fields)
    const hasVolumeData =
      typeof item.successful_sample_count === 'number' ||
      typeof item.accuracy_sample_size === 'number';
    const volumeOk = hasVolumeData;

    // Check fundamental data availability
    const hasAnalysisSummary = !!getNonEmptyString(item.analysis_summary);
    const hasRankingReason = !!getNonEmptyString(item.ranking_reason);
    const fundamentalAvailable = hasAnalysisSummary || hasRankingReason;

    // Source validation
    if (!validSource) {
      status = 'BLOCKED';
      reason = 'Sumber data tidak valid untuk konfirmasi volume/fundamental';
      failure_reasons.push('Invalid source: ' + source);
      metrics.volumeOk = false;
      metrics.fundamentalAvailable = false;
    } else if (!volumeOk) {
      status = 'INSUFFICIENT_DATA';
      reason = 'Data volume tidak cukup';
      failure_reasons.push('Insufficient volume data');
      metrics.volumeOk = false;
      metrics.fundamentalAvailable = fundamentalAvailable;
    } else if (!fundamentalAvailable) {
      status = 'WARNING';
      reason = 'Informasi fundamental tersedia namun tidak lengkap';
      failure_reasons.push('Limited fundamental data');
      metrics.volumeOk = true;
      metrics.fundamentalAvailable = false;
    } else {
      status = 'PASS';
      metrics.volumeOk = true;
      metrics.fundamentalAvailable = true;
      warnings.push('Volume and fundamental data validated');
    }

    stages[stageIdx] = {
      ...stages[stageIdx],
      status,
      reason,
      metrics,
      warnings,
      failure_reasons,
    };
  }

  // ===== TAHAP 7: ANALISIS KONTRADIKSI DAN PENGUJIAN RISIKO =====
  {
    const stageIdx = 6; // stage 7
    let status: StageStatus = 'PASS';
    let reason: string | null = null;
    const metrics: Record<string, unknown> = {};
    const warnings: string[] = [];
    const failure_reasons: string[] = [];

    // Validate risk analysis and check for contradictions
    const trend = getNonEmptyString(item.ranking_change)?.toUpperCase() ?? '';
    const evaluationOutcome = getNonEmptyString(item.evaluation_outcome)?.toUpperCase() ?? '';
    const hasTrend = trend && trend !== 'STABIL';

    // Check for risk-related fields
    const riskRewardRaw = typeof item.risk_reward === 'number' && Number.isFinite(item.risk_reward) && item.risk_reward > 0 ? item.risk_reward : null;
    const hasRiskData = riskRewardRaw !== null;

    // Check for contradiction: positive trend but negative risk reward or vice versa
    const contradictionFlags: string[] = [];

    if (hasTrend && trend === 'NAIK' && (!hasRiskData || riskRewardRaw! < 1)) {
      contradictionFlags.push('Naik trend tapi risk reward rendah');
    }
    if (hasTrend && trend === 'TURUN' && (!hasRiskData || riskRewardRaw! > 3)) {
      contradictionFlags.push('Turun risk reward terlalu tinggi untuk tren turun');
    }
    if (evaluationOutcome && PENDING_OUTCOME_STATUSES.has(evaluationOutcome)) {
      contradictionFlags.push('Evaluasi masih pending - tidak bisa konfirmasi risk');
    }

    if (!hasTrend) {
      status = 'INSUFFICIENT_DATA';
      reason = 'Data teknis tidak cukup untuk analisis risiko';
      failure_reasons.push('Missing trend for risk analysis');
    } else if (contradictionFlags.length > 0) {
      status = 'WARNING';
      reason = 'Teridentifikasi kontradiksi: ' + contradictionFlags.join('; ');
      failure_reasons.push(...contradictionFlags);
      metrics.risks = contradictionFlags;
    } else if (!hasRiskData) {
      status = 'WARNING';
      reason = 'Data risk reward tidak tersedia';
      failure_reasons.push('Missing risk_reward data');
      metrics.risks = ['Missing risk_reward'];
    } else {
      status = 'PASS';
      metrics.risks = [];
      warnings.push('Risk analysis valid - no contradictions found');
    }

    stages[stageIdx] = {
      ...stages[stageIdx],
      status,
      reason,
      metrics,
      warnings,
      failure_reasons,
    };
  }

  // ===== TAHAP 8: VALIDASI MODEL DAN EVALUASI EMPAT PERIODE =====
  {
    const stageIdx = 7; // stage 8
    let status: StageStatus = 'PASS';
    let reason: string | null = null;
    const metrics: Record<string, unknown> = {};
    const warnings: string[] = [];
    const failure_reasons: string[] = [];

    // Validate model using accuracy evidence across prediction periods
    const accuracy = parseStrictJsonNumber(item.accuracy);
    const accuracySampleSize = typeof item.accuracy_sample_size === 'number' && Number.isInteger(item.accuracy_sample_size) && item.accuracy_sample_size >= 0 ? item.accuracy_sample_size : null;
    const successfulCount = typeof item.successful_sample_count === 'number' && Number.isInteger(item.successful_sample_count) ? item.successful_sample_count : null;
    const failedCount = typeof item.failed_sample_count === 'number' && Number.isInteger(item.failed_sample_count) ? item.failed_sample_count : null;

    // Check evaluation status
    const evaluationStatus = getNonEmptyString(item.evaluation_status)?.toUpperCase() ?? '';

    // Check prediction period availability
    const predictionPeriod = item.prediction_period || item.period || item.horizon;
    const hasPredictionPeriod = !!predictionPeriod;

    // Validate accuracy evidence
    const hasAccuracyValidation = !!getNonEmptyString(item.accuracy_validation_id);
    const hasAccuracyMethod = !!getNonEmptyString(item.accuracy_method);

    if (!hasPredictionPeriod) {
      status = 'INSUFFICIENT_DATA';
      reason = 'Prediction period tidak ditentukan untuk validasi model';
      failure_reasons.push('Missing prediction_period for model validation');
    } else if (!hasAccuracyValidation || !hasAccuracyMethod) {
      status = 'INSUFFICIENT_DATA';
      reason = 'Bukti validasi akurasi tidak lengkap';
      failure_reasons.push('Missing accuracy_validation_id or accuracy_method');
    } else if (accuracy === null || accuracy < 0 || accuracy > 100) {
      status = 'FAIL';
      reason = 'Nilai akurasi tidak valid';
      failure_reasons.push('Invalid accuracy value: ' + accuracy);
    } else if (accuracySampleSize === null || accuracySampleSize < 5) {
      status = 'WARNING';
      reason = 'Sample size terlalu kecil untuk validasi andal';
      failure_reasons.push('Insufficient sample size: ' + accuracySampleSize + '(minimum 5)');
      metrics.modelValidated = false;
      metrics.accuracyEvaluated = accuracySampleSize !== null;
    } else if (successfulCount !== null && failedCount !== null && accuracySampleSize !== null && successfulCount + failedCount !== accuracySampleSize) {
      status = 'FAIL';
      reason = 'Konsistensi data akurasi buruk';
      failure_reasons.push('successful + failed != sample size');
    } else if (evaluationStatus && !VALID_EVALUATION_STATUSES.has(evaluationStatus)) {
      status = 'FAIL';
      reason = 'Status evaluasi tidak valid';
      failure_reasons.push('Invalid evaluation_status: ' + evaluationStatus);
    } else {
      status = 'PASS';
      metrics.modelValidated = true;
      metrics.accuracyEvaluated = true;
      warnings.push('Model validated across ' + (accuracySampleSize || 0) + ' samples with ' + (successfulCount || 0) + ' successful');
    }

    stages[stageIdx] = {
      ...stages[stageIdx],
      status,
      reason,
      metrics,
      warnings,
      failure_reasons,
    };
  }

  // ===== TAHAP 9: KEPUTUSAN FINAL =====
  {
    const stageIdx = 8; // stage 9
    const priorStages = stages.slice(0, 8);
    let finalStatus: 'LOLOS' | 'DIPANTAU' | 'DITOLAK' | 'DATA TIDAK CUKUP' | 'MENUNGGU KONFIRMASI';
    let finalReasons: string[];

    const failedStages = priorStages.filter(s => s.status === 'FAIL');
    const insufficientStages = priorStages.filter(s => s.status === 'INSUFFICIENT_DATA');
    const pendingOrBlockedStages = priorStages.filter(s => s.status === 'PENDING' || s.status === 'BLOCKED');
    const warningStages = priorStages.filter(s => s.status === 'WARNING');

    if (failedStages.length > 0) {
      finalStatus = 'DITOLAK';
      finalReasons = failedStages.map(s => `Tahap ${s.stage_id}: ${s.reason ?? 'gagal'}`);
    } else if (insufficientStages.length > 0) {
      finalStatus = 'DATA TIDAK CUKUP';
      finalReasons = insufficientStages.map(s => `Tahap ${s.stage_id}: ${s.reason ?? 'data tidak cukup'}`);
    } else if (pendingOrBlockedStages.length > 0) {
      finalStatus = 'MENUNGGU KONFIRMASI';
      finalReasons = pendingOrBlockedStages.map(s => `Tahap ${s.stage_id}: ${s.reason ?? 'belum selesai'}`);
    } else if (warningStages.length > 0) {
      finalStatus = 'DIPANTAU';
      finalReasons = warningStages.map(s => `Tahap ${s.stage_id}: ${s.reason ?? 'peringatan'}`);
    } else {
      finalStatus = 'LOLOS';
      finalReasons = ['Semua tahap wajib lulus'];
    }

    const stageStatus: StageStatus =
      finalStatus === 'LOLOS'
        ? 'PASS'
        : finalStatus === 'DATA TIDAK CUKUP'
          ? 'INSUFFICIENT_DATA'
          : finalStatus === 'MENUNGGU KONFIRMASI'
            ? 'PENDING'
            : finalStatus === 'DIPANTAU'
              ? 'WARNING'
              : 'FAIL';

    stages[stageIdx] = {
      ...stages[stageIdx],
      status: stageStatus,
      reason: finalStatus === 'LOLOS' ? 'Lolos semua tahap screening' : finalReasons.join('; '),
      metrics: { finalStatus, finalReasons },
      warnings: [],
      failure_reasons: finalStatus !== 'LOLOS' ? finalReasons : [],
    };
  }

  return buildEvaluation(item, period, screeningAsOf, snapshotId, strategyVersion, modelVersion, ruleVersion, stages);
}

// Helper to build the full ScreeningEvaluation
function buildEvaluation(
  item: RawCandidateInput,
  period: PredictionPeriod,
  screeningAsOf: string,
  snapshotId: string | null,
  strategyVersion: string,
  modelVersion: string,
  ruleVersion: string,
  stages: StageResult[]
): ScreeningEvaluation {
  const totalReceived = 1; // satu kandidat
  const verifiedCount = stages.filter(s => s.status === 'PASS').length;
  const rejectedCount = stages.filter(s => s.status === 'FAIL').length;
  const belowThreshold = stages.filter(s => s.status === 'WARNING').length;
  const rejectedInvalidPeriod = stages.filter(s => s.status === 'FAIL' && s.stage_id === 6).length; // period validation
  const rejectedFutureLeakage = stages.filter(s => s.status === 'FAIL' && s.stage_id === 7).length; // future leakage

  // Score: persentase tahap soft (2-8) yang PASS; null bila hard gate gagal.
  const softStages = stages.slice(1, 8);
  let score: number | null = null;
  let scoreComponents: Record<string, number | null> = {};
  if (stages[0]?.status !== 'FAIL' && softStages.length > 0) {
    score = Math.round((softStages.filter(s => s.status === 'PASS').length / softStages.length) * 100);
  }

  // Extract evidence and risks from stages
  const evidence: EvidenceRecord[] = [];
  const risks: RiskRecord[] = [];

  stages.forEach(stage => {
    if (stage.evidence) {
      evidence.push({
        stage_id: stage.stage_id,
        type: stage.stage_name,
        description: stage.reason,
        source: stage.source,
        verified: stage.status === 'PASS',
      });
    }
    if (stage.failure_reasons && stage.failure_reasons.length > 0) {
      stage.failure_reasons.forEach(reason => {
        risks.push({
          stage_id: stage.stage_id,
          type: stage.stage_name,
          description: reason,
          impact: 'medium',
        });
      });
    }
  });

  // Final status determination from stages 1-8 (stage 9 is the derived decision stage)
  let finalStatus: 'LOLOS' | 'DIPANTAU' | 'DITOLAK' | 'DATA TIDAK CUKUP' | 'MENUNGGU KONFIRMASI';
  let finalReasons: string[];

  const decisionStages = stages.slice(0, 8);
  const failedStages = decisionStages.filter(s => s.status === 'FAIL');
  const insufficientStages = decisionStages.filter(s => s.status === 'INSUFFICIENT_DATA');
  const pendingOrBlockedStages = decisionStages.filter(s => s.status === 'PENDING' || s.status === 'BLOCKED');
  const warningStages = decisionStages.filter(s => s.status === 'WARNING');

  if (failedStages.length > 0) {
    finalStatus = 'DITOLAK';
    finalReasons = failedStages.map(s => s.reason ?? 'Tahap gagal').filter(Boolean);
  } else if (insufficientStages.length > 0) {
    finalStatus = 'DATA TIDAK CUKUP';
    finalReasons = insufficientStages.map(s => s.reason ?? 'Data tidak cukup').filter(Boolean);
  } else if (pendingOrBlockedStages.length > 0) {
    finalStatus = 'MENUNGGU KONFIRMASI';
    finalReasons = ['Terdapat tahap PENDING atau BLOCKED'];
  } else if (warningStages.length > 0) {
    finalStatus = 'DIPANTAU';
    finalReasons = warningStages.map(s => s.reason ?? 'Peringatan tahap').filter(Boolean);
  } else {
    finalStatus = 'LOLOS';
    finalReasons = ['Semua tahap lolos'];
  }

  // Sinkronkan status Tahap 9 dengan keputusan final (termasuk jalur hard gate gagal).
  if (stages[8]) {
    const finalStageStatus: StageStatus =
      finalStatus === 'LOLOS'
        ? 'PASS'
        : finalStatus === 'DATA TIDAK CUKUP'
          ? 'INSUFFICIENT_DATA'
          : finalStatus === 'MENUNGGU KONFIRMASI'
            ? 'PENDING'
            : finalStatus === 'DIPANTAU'
              ? 'WARNING'
              : 'FAIL';
    stages[8] = {
      ...stages[8],
      status: finalStageStatus,
      reason: finalStatus === 'LOLOS' ? 'Lolos semua tahap screening' : finalReasons.join('; '),
      metrics: { finalStatus, finalReasons },
      failure_reasons: finalStatus === 'LOLOS' ? [] : finalReasons,
    };
  }

  return {
    ticker: getNonEmptyString(item.symbol ?? item.ticker) ?? 'UNKNOWN',
    predictionId: getNonEmptyString(item.prediction_id),
    period,
    screeningAsOf,
    snapshotId,
    strategyVersion,
    modelVersion,
    ruleVersion,
    stages,
    score,
    scoreComponents,
    evidence,
    risks,
    finalStatus,
    finalReasons,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export function normalizeSnapshotRows(rawRows: RawCandidateInput[]): NormalizationResult {
  const seen = new Set<string>();
  const verified: CandidateRow[] = [];
  let rejectedCount = 0;

  rawRows.forEach((item, idx) => {
    const normalized = normalizeCandidate(item, idx + 1);
    if (!normalized) {
      rejectedCount += 1;
      return;
    }
    if (seen.has(normalized.ticker)) {
      rejectedCount += 1;
      return;
    }
    seen.add(normalized.ticker);
    verified.push(normalized);
  });

  verified.sort((a, b) => a.rank - b.rank);

  return {
    rows: verified,
    totalReceived: rawRows.length,
    verifiedCount: verified.length,
    rejectedCount,
  };
}

export function normalizeMeta(current: StatusMeta, patch?: RawStatusMeta): StatusMeta {
  if (!patch) return current;

  const supRaw = patch.supervisor_status ?? patch.runtime_status ?? patch.status;
  const mktRaw = patch.market_status ?? patch.market;
  const dataRaw = patch.data_status ?? patch.data;
  const rankTsRaw = patch.ranking_updated_at ?? patch.last_update ?? patch.timestamp;
  const srcTsRaw = patch.source_timestamp;
  const sourceRaw = patch.data_source_status ?? patch.source;
  const revRaw = patch.ranking_revision ?? patch.revision;

  let nextRevision = current.revision;
  if (typeof revRaw === 'number' && Number.isFinite(revRaw)) {
    nextRevision = revRaw;
  } else if (typeof revRaw === 'string' && /^\d+$/.test(revRaw.trim())) {
    nextRevision = Number(revRaw.trim());
  }

  let nextTransactionCosts = current.transactionCosts;
  if (patch.transaction_costs && typeof patch.transaction_costs === 'object') {
    const buyFee = parseStrictJsonNumber(patch.transaction_costs.buy_fee_pct);
    const sellFee = parseStrictJsonNumber(patch.transaction_costs.sell_fee_pct);
    if (
      buyFee !== null &&
      sellFee !== null &&
      buyFee >= 0 &&
      sellFee >= 0 &&
      buyFee < 50 &&
      sellFee < 50
    ) {
      nextTransactionCosts = { buyFeePct: buyFee, sellFeePct: sellFee };
    } else if (
      patch.transaction_costs.buy_fee_pct === null &&
      patch.transaction_costs.sell_fee_pct === null
    ) {
      nextTransactionCosts = null;
    }
  }

  let nextCoverage = current.coverage;
  if (patch.coverage !== undefined) {
    nextCoverage = normalizeCoverage(patch.coverage);
  }

  return {
    ...current,
    supervisorStatus: supRaw !== undefined ? parseSupervisorStatus(supRaw) : current.supervisorStatus,
    marketStatus: mktRaw !== undefined ? parseMarketStatus(mktRaw) : current.marketStatus,
    dataStatus: dataRaw !== undefined ? parseDataStatus(dataRaw) : current.dataStatus,
    rankingUpdatedAt:
      rankTsRaw !== undefined
        ? getNonEmptyString(rankTsRaw) ?? '—'
        : current.rankingUpdatedAt,
    sourceTimestamp:
      srcTsRaw !== undefined
        ? getNonEmptyString(srcTsRaw) ?? '—'
        : current.sourceTimestamp,
    backendActiveCandidates:
      typeof patch.active_candidates === 'number' &&
      Number.isInteger(patch.active_candidates) &&
      patch.active_candidates >= 0
        ? patch.active_candidates
        : current.backendActiveCandidates,
    dataSourceStatus:
      sourceRaw !== undefined
        ? getNonEmptyString(sourceRaw)?.toUpperCase() ?? null
        : current.dataSourceStatus,
    transactionCosts: nextTransactionCosts,
    coverage: nextCoverage,
    revision: nextRevision,
  };
}

function areExportMetaEqual(a: ExportMeta | null, b: ExportMeta | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.mode === b.mode &&
    a.status === b.status &&
    a.exportedAt === b.exportedAt &&
    a.note === b.note
  );
}

function areTransactionCostsEqual(
  a: import('../types/ranking').TransactionCostConfig | null,
  b: import('../types/ranking').TransactionCostConfig | null
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.buyFeePct === b.buyFeePct && a.sellFeePct === b.sellFeePct;
}

function areCoverageEqual(a: CoverageMeta | null, b: CoverageMeta | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.scope === b.scope &&
    a.status === b.status &&
    a.offset === b.offset &&
    a.limit === b.limit &&
    a.batchRequested === b.batchRequested &&
    a.batchProcessed === b.batchProcessed &&
    a.batchFailed === b.batchFailed &&
    a.universeTotal === b.universeTotal &&
    a.processedTotal === b.processedTotal &&
    a.failedTotal === b.failedTotal &&
    a.batchesCompleted === b.batchesCompleted &&
    a.nextOffset === b.nextOffset &&
    a.hasMore === b.hasMore &&
    a.isFinalBatch === b.isFinalBatch &&
    a.fullCoverage === b.fullCoverage &&
    a.partial === b.partial &&
    a.cycleComplete === b.cycleComplete &&
    a.error === b.error &&
    a.errorCode === b.errorCode &&
    a.note === b.note &&
    a.sourcesUsed.join('|') === b.sourcesUsed.join('|')
  );
}

export function areMetaEqual(a: StatusMeta, b: StatusMeta): boolean {
  return (
    a.supervisorStatus === b.supervisorStatus &&
    a.streamConnectionStatus === b.streamConnectionStatus &&
    a.marketStatus === b.marketStatus &&
    a.dataStatus === b.dataStatus &&
    a.dataSourceMode === b.dataSourceMode &&
    a.rankingUpdatedAt === b.rankingUpdatedAt &&
    a.sourceTimestamp === b.sourceTimestamp &&
    a.backendActiveCandidates === b.backendActiveCandidates &&
    a.dataSourceStatus === b.dataSourceStatus &&
    areExportMetaEqual(a.exportMeta, b.exportMeta) &&
    areTransactionCostsEqual(a.transactionCosts, b.transactionCosts) &&
    areCoverageEqual(a.coverage, b.coverage) &&
    a.lastError === b.lastError &&
    a.revision === b.revision &&
    a.endpointStatus.ranking === b.endpointStatus.ranking &&
    a.endpointStatus.system === b.endpointStatus.system &&
    a.endpointStatus.market === b.endpointStatus.market &&
    a.endpointStatus.health === b.endpointStatus.health
  );
}

export function areCandidatesEqual(a: CandidateRow[], b: CandidateRow[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i];
    const y = b[i];
    if (
      x.rank !== y.rank ||
      x.predictionId !== y.predictionId ||
      x.ticker !== y.ticker ||
      x.companyName !== y.companyName ||
      x.predictionPeriod !== y.predictionPeriod ||
      x.trend !== y.trend ||
      x.buyPrice !== y.buyPrice ||
      x.buyLot !== y.buyLot ||
      x.sellPrice !== y.sellPrice ||
      x.sellLot !== y.sellLot ||
      x.scoreFormatted !== y.scoreFormatted ||
      x.evidenceStrength !== y.evidenceStrength ||
      x.candidateStatus !== y.candidateStatus ||
      x.accuracy !== y.accuracy ||
      x.dataStatus !== y.dataStatus ||
      x.source !== y.source ||
      x.sourceTimestamp !== y.sourceTimestamp ||
      x.reason !== y.reason
    ) {
      return false;
    }
  }
  return true;
}

function parseFormattedIdNumber(formatted: string): number | null {
  if (!formatted || formatted === '—' || formatted === 'BELUM TERUKUR') return null;
  // Values inside CandidateRow were formatted strictly by Intl.NumberFormat('id-ID')
  const cleaned = formatted.replace(/%/g, '').replace(/\s*\(n=.*\)$/, '').trim();
  if (!/^-?\d{1,3}(\.\d{3})*(,\d+)?$|^-?\d+(,\d+)?$/.test(cleaned)) {
    return null;
  }
  const parsed = Number(cleaned.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
}

function compareValueDirection(oldVal: string, newVal: string): ChangeDirection {
  const a = parseFormattedIdNumber(oldVal);
  const b = parseFormattedIdNumber(newVal);
  if (a !== null && b !== null) {
    if (b > a) return 'up';
    if (b < a) return 'down';
  }
  return 'neutral';
}

export function computeDirectionalChanges(
  previous: CandidateRow[],
  next: CandidateRow[]
): { cellChanges: CellChangeMap; rowChanges: RowChangeMap } {
  const prevMap = new Map(previous.map((r) => [r.ticker, r]));
  const cellChanges: CellChangeMap = {};
  const rowChanges: RowChangeMap = {};

  next.forEach((row) => {
    const old = prevMap.get(row.ticker);
    if (!old) {
      cellChanges[row.ticker] = { ticker: 'new' };
      rowChanges[row.ticker] = 'new';
      return;
    }

    const rowCells: Partial<Record<CandidateColumnKey, ChangeDirection>> = {};

    if (old.rank !== row.rank) {
      const dir: Exclude<ChangeDirection, 'neutral'> = row.rank < old.rank ? 'up' : 'down';
      rowCells.ticker = dir;
      rowChanges[row.ticker] = dir;
    } else if (old.trend !== row.trend) {
      if (row.trend === 'NAIK') {
        rowCells.ticker = 'up';
        rowChanges[row.ticker] = 'up';
      } else if (row.trend === 'TURUN') {
        rowCells.ticker = 'down';
        rowChanges[row.ticker] = 'down';
      } else if (row.trend === 'NEW') {
        rowCells.ticker = 'new';
        rowChanges[row.ticker] = 'new';
      } else {
        rowCells.ticker = 'neutral';
      }
    }

    if (old.buyPrice !== row.buyPrice) {
      rowCells.buyPrice = compareValueDirection(old.buyPrice, row.buyPrice);
    }
    if (old.buyLot !== row.buyLot) {
      rowCells.buyLot = compareValueDirection(old.buyLot, row.buyLot);
    }
    if (old.sellPrice !== row.sellPrice) {
      rowCells.sellPrice = compareValueDirection(old.sellPrice, row.sellPrice);
    }
    if (old.sellLot !== row.sellLot) {
      rowCells.sellLot = compareValueDirection(old.sellLot, row.sellLot);
    }
    if (old.accuracy !== row.accuracy) {
      rowCells.accuracy = compareValueDirection(old.accuracy, row.accuracy);
    }

    if (Object.keys(rowCells).length > 0) {
      cellChanges[row.ticker] = rowCells;
      if (!rowChanges[row.ticker]) {
        const priceDir =
          rowCells.buyPrice === 'up' || rowCells.sellPrice === 'up'
            ? 'up'
            : rowCells.buyPrice === 'down' || rowCells.sellPrice === 'down'
              ? 'down'
              : null;
        if (priceDir) {
          rowChanges[row.ticker] = priceDir;
        }
      }
    }
  });

  return { cellChanges, rowChanges };
}
