import type {
  CandidateColumnKey,
  CandidateRow,
  CellChangeMap,
  ChangeDirection,
  HighlightMap,
  RawCandidateInput,
  RawStatusInput,
  RowChangeMap,
  StatusMeta,
  TrendStatus,
} from '../types/ranking';

export const EMPTY_META: StatusMeta = {
  status: 'STOPPED',
  market: '—',
  data: '—',
  timestamp: '—',
  activeCandidates: 0,
  dataSourceStatus: null,
};

function isBlank(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === 'number' && !Number.isFinite(value)) return true;
  const str = String(value).trim();
  if (str === '') return true;
  const lower = str.toLowerCase();
  return lower === 'null' || lower === 'undefined' || lower === 'nan' || lower === 'infinity';
}

function formatNumberId(value: number, maxFractionDigits = 2): string {
  return new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: maxFractionDigits,
  }).format(value);
}

function formatPriceCell(value: unknown): string {
  if (isBlank(value)) return '—';
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return '—';
    return formatNumberId(value, 2);
  }
  const str = String(value).trim();
  if (str === '-' || str === '—') return '—';
  const maybeNum = Number(str.replace(/,/g, ''));
  if (Number.isFinite(maybeNum) && str.match(/^-?\d+(\.\d+)?$/)) {
    return maybeNum > 0 ? formatNumberId(maybeNum, 2) : '—';
  }
  return str;
}

function formatLotCell(value: unknown): string {
  if (isBlank(value)) return '—';
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) return '—';
    return formatNumberId(Math.trunc(value), 0);
  }
  const str = String(value).trim();
  if (str === '-' || str === '—') return '—';
  const maybeNum = Number(str.replace(/,/g, ''));
  if (Number.isFinite(maybeNum) && str.match(/^-?\d+(\.\d+)?$/)) {
    return maybeNum >= 0 ? formatNumberId(Math.trunc(maybeNum), 0) : '—';
  }
  return str;
}

function formatAccuracyCell(
  value: unknown,
  sampleSize?: number | null,
  hasSampleField = false,
  horizon?: string | null
): string {
  // Never display accuracy when sample size is explicitly zero, negative, or missing on a backend payload
  if (sampleSize !== undefined && sampleSize !== null && (!Number.isFinite(sampleSize) || sampleSize <= 0)) {
    return 'BELUM TERUKUR';
  }
  if (hasSampleField && (sampleSize === null || sampleSize === undefined)) {
    return 'BELUM TERUKUR';
  }
  if (isBlank(value)) return 'BELUM TERUKUR';

  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) return 'BELUM TERUKUR';
    const pct = value > 0 && value <= 1 ? value * 100 : value;
    if (pct > 100) return 'BELUM TERUKUR';
    // Refuse unverified 100% claim without both positive sample size and horizon
    if (pct >= 100 && (!sampleSize || sampleSize <= 0 || isBlank(horizon))) {
      return 'BELUM TERUKUR';
    }
    const formatted = `${pct.toFixed(1).replace(/\.0$/, '')}%`;
    return sampleSize && sampleSize > 0 ? `${formatted} (n=${sampleSize})` : formatted;
  }

  const str = String(value).trim();
  if (str === '—' || str === '-' || str.toUpperCase() === 'BELUM TERUKUR') {
    return 'BELUM TERUKUR';
  }
  // Refuse string "100%" claim lacking sample size & horizon metadata
  if (/^100(\.0+)?\s*%$/.test(str) && (!sampleSize || sampleSize <= 0 || isBlank(horizon))) {
    return 'BELUM TERUKUR';
  }
  return str.toUpperCase();
}

export function normalizeTrend(value: unknown): TrendStatus {
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (value > 0) return 'NAIK';
    if (value < 0) return 'TURUN';
    return 'STABIL';
  }

  const upper = String(value ?? '').trim().toUpperCase();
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

const VERIFIED_STATUSES = new Set([
  'VERIFIED',
  'TERVERIFIKASI',
  'APPROVED',
  'ACTIVE',
  'PASS',
  'PASSED',
  'LOLOS',
  'VALID',
  'OK',
]);

function isVerifiedCandidate(item: RawCandidateInput): boolean {
  // Allow Stitch camelCase snapshots that omit verification_status
  if (item.verification_status === undefined || item.verification_status === null) {
    return true;
  }
  const status = String(item.verification_status).trim().toUpperCase();
  if (!status) return false;
  return VERIFIED_STATUSES.has(status);
}

export function normalizeCandidate(
  item: RawCandidateInput,
  fallbackRank: number
): CandidateRow {
  const rawTicker = item.symbol ?? item.ticker ?? '—';
  const ticker = isBlank(rawTicker) ? '—' : String(rawTicker).trim().toUpperCase();

  const rawRank = Number(item.rank);
  const rank = Number.isFinite(rawRank) && rawRank > 0 ? Math.trunc(rawRank) : fallbackRank;

  const hasSampleField = Object.prototype.hasOwnProperty.call(item, 'accuracy_sample_size');
  const sampleSize =
    typeof item.accuracy_sample_size === 'number' && Number.isFinite(item.accuracy_sample_size)
      ? Math.trunc(item.accuracy_sample_size)
      : null;
  const horizon = !isBlank(item.accuracy_horizon) ? String(item.accuracy_horizon).trim() : null;

  return {
    rank,
    ticker,
    companyName: !isBlank(item.company_name) ? String(item.company_name).trim() : undefined,
    trend: normalizeTrend(item.ranking_change ?? item.trend),
    marketPrice: item.market_price != null ? formatPriceCell(item.market_price) : undefined,
    buyPrice: formatPriceCell(item.buy_price ?? item.buyPrice),
    buyLot: formatLotCell(item.lot_buy ?? item.buyLot),
    sellPrice: formatPriceCell(item.sell_price ?? item.sellPrice),
    sellLot: formatLotCell(item.lot_sell ?? item.sellLot),
    netReturn: !isBlank(item.net_return) ? String(item.net_return).trim() : undefined,
    accuracy: formatAccuracyCell(item.accuracy, sampleSize, hasSampleField, horizon),
    accuracySampleSize: sampleSize,
    accuracyHorizon: horizon,
    riskReward: !isBlank(item.risk_reward) ? String(item.risk_reward).trim() : null,
    dataStatus: !isBlank(item.data_status) ? String(item.data_status).trim().toUpperCase() : null,
    verificationStatus: !isBlank(item.verification_status)
      ? String(item.verification_status).trim().toUpperCase()
      : null,
    source: !isBlank(item.source) ? String(item.source).trim() : null,
    timestamp: !isBlank(item.timestamp) ? String(item.timestamp).trim() : null,
  };
}

/**
 * Normalizes and de-duplicates incoming backend candidates while filtering out
 * any unverified candidates from the active list. Preserves backend rank order.
 */
export function normalizeSnapshotRows(rawRows: RawCandidateInput[]): CandidateRow[] {
  const seen = new Set<string>();
  const verified: CandidateRow[] = [];

  rawRows.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    if (!isVerifiedCandidate(item)) return;

    const normalized = normalizeCandidate(item, idx + 1);
    if (normalized.ticker === '—' || seen.has(normalized.ticker)) return;
    seen.add(normalized.ticker);
    verified.push(normalized);
  });

  verified.sort((a, b) => a.rank - b.rank);
  return verified;
}

export function normalizeMeta(
  current: StatusMeta,
  patch?: RawStatusInput
): StatusMeta {
  if (!patch) return current;

  const statusRaw = patch.runtime_status ?? patch.supervisor_status ?? patch.status;
  const marketRaw = patch.market_status ?? patch.market;
  const dataRaw = patch.data_status ?? patch.data;
  const timestampRaw = patch.last_update ?? patch.timestamp;
  const sourceRaw = patch.data_source_status ?? patch.source;

  return {
    status: !isBlank(statusRaw) ? String(statusRaw).trim().toUpperCase() : current.status,
    market: !isBlank(marketRaw) ? String(marketRaw).trim().toUpperCase() : current.market,
    data: !isBlank(dataRaw) ? String(dataRaw).trim().toUpperCase() : current.data,
    timestamp: !isBlank(timestampRaw)
      ? String(timestampRaw).trim().toUpperCase()
      : current.timestamp,
    activeCandidates:
      typeof patch.active_candidates === 'number' &&
      Number.isFinite(patch.active_candidates) &&
      patch.active_candidates >= 0
        ? Math.trunc(patch.active_candidates)
        : current.activeCandidates,
    dataSourceStatus: !isBlank(sourceRaw)
      ? String(sourceRaw).trim().toUpperCase()
      : current.dataSourceStatus,
  };
}

export function areMetaEqual(a: StatusMeta, b: StatusMeta): boolean {
  return (
    a.status === b.status &&
    a.market === b.market &&
    a.data === b.data &&
    a.timestamp === b.timestamp &&
    a.activeCandidates === b.activeCandidates &&
    a.dataSourceStatus === b.dataSourceStatus
  );
}

export function areCandidatesEqual(a: CandidateRow[], b: CandidateRow[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i];
    const y = b[i];
    if (
      x.rank !== y.rank ||
      x.ticker !== y.ticker ||
      x.trend !== y.trend ||
      x.buyPrice !== y.buyPrice ||
      x.buyLot !== y.buyLot ||
      x.sellPrice !== y.sellPrice ||
      x.sellLot !== y.sellLot ||
      x.accuracy !== y.accuracy
    ) {
      return false;
    }
  }
  return true;
}

function parseComparableNumber(raw: string): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '—' || trimmed === '-' || trimmed.toUpperCase() === 'BELUM TERUKUR') {
    return null;
  }
  // Support Indonesian formatted decimals (e.g. 9.800,5 -> 9800.5) and standard numbers
  let normalized = trimmed.replace(/rp/gi, '').replace(/%/g, '').replace(/\s+/g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(normalized)) {
    normalized = normalized.replace(/\./g, '').replace(',', '.');
  } else {
    normalized = normalized.replace(/,/g, '');
  }
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function compareValueDirection(oldVal: string, newVal: string): ChangeDirection {
  const a = parseComparableNumber(oldVal);
  const b = parseComparableNumber(newVal);
  if (a !== null && b !== null) {
    if (b > a) return 'up';
    if (b < a) return 'down';
  }
  return 'neutral';
}

export function computeDiffHighlights(
  previous: CandidateRow[],
  next: CandidateRow[]
): HighlightMap {
  const prevMap = new Map(previous.map((r) => [r.ticker, r]));
  const diff: HighlightMap = {};

  next.forEach((row) => {
    const old = prevMap.get(row.ticker);
    if (!old) {
      diff[row.ticker] = ['ticker'];
      return;
    }
    const changed: CandidateColumnKey[] = [];
    if (old.rank !== row.rank || old.trend !== row.trend) changed.push('ticker');
    if (old.buyPrice !== row.buyPrice) changed.push('buyPrice');
    if (old.buyLot !== row.buyLot) changed.push('buyLot');
    if (old.sellPrice !== row.sellPrice) changed.push('sellPrice');
    if (old.sellLot !== row.sellLot) changed.push('sellLot');
    if (old.accuracy !== row.accuracy) changed.push('accuracy');
    if (changed.length > 0) diff[row.ticker] = changed;
  });

  return diff;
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
