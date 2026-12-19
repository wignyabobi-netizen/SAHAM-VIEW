import {
  normalizeCandidate,
  parsePredictionPeriod,
  parseStrictJsonNumber,
  sanitizeStaticRows,
} from './normalizers';
import {
  applyAnalysesToPeriodMap,
  doesAnalysisMatchCandidate,
  extractPayloadAnalyses,
  normalizeOpenCodeAnalysis,
} from './opencodeAnalysis';
import type {
  CandidateRow,
  PeriodRankingStats,
  PeriodRankingsMap,
  PeriodStatsMap,
  PredictionPeriod,
  RawCandidateInput,
  RawRankingByPeriod,
  SnapshotPayload,
  TransactionCostConfig,
} from '../types/ranking';

export const PERIOD_ORDER: readonly PredictionPeriod[] = ['1D', '1W', '1M', '1Y'] as const;

export const PERIOD_LABELS: Record<PredictionPeriod, string> = {
  '1D': '1 hari',
  '1W': '1 minggu',
  '1M': '1 bulan',
  '1Y': '1 tahun',
};

/**
 * Internal selection rules ONLY. Never display these thresholds in the public table UI.
 */
export const INTERNAL_MIN_TARGET_PCT: Record<PredictionPeriod, number> = {
  '1D': 2,
  '1W': 5,
  '1M': 10,
  '1Y': 20,
};

const FLOAT_EPSILON = 1e-9;

export function createEmptyPeriodStats(): PeriodRankingStats {
  return {
    totalReceived: 0,
    verifiedCount: 0,
    eligibleCount: 0,
    rejectedCount: 0,
    rejectedBelowThreshold: 0,
    rejectedInvalidPeriod: 0,
    rejectedInvalidPrice: 0,
    rejectedFutureLeakage: 0,
  };
}

export function createEmptyPeriodRankings(): PeriodRankingsMap {
  return {
    '1D': [],
    '1W': [],
    '1M': [],
    '1Y': [],
  };
}

export function createEmptyPeriodStatsMap(): PeriodStatsMap {
  return {
    '1D': createEmptyPeriodStats(),
    '1W': createEmptyPeriodStats(),
    '1M': createEmptyPeriodStats(),
    '1Y': createEmptyPeriodStats(),
  };
}

export function normalizeTransactionCosts(raw: unknown): TransactionCostConfig | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const buyFee = parseStrictJsonNumber(record.buy_fee_pct);
  const sellFee = parseStrictJsonNumber(record.sell_fee_pct);
  if (
    buyFee === null ||
    sellFee === null ||
    buyFee < 0 ||
    sellFee < 0 ||
    buyFee >= 50 ||
    sellFee >= 50
  ) {
    return null;
  }
  return { buyFeePct: buyFee, sellFeePct: sellFee };
}

/**
 * Base target price change formula:
 * ((sellPrice - buyPrice) / buyPrice) * 100
 */
export function calculateTargetChangePct(buyPrice: unknown, sellPrice: unknown): number | null {
  const buy = parseStrictJsonNumber(buyPrice);
  const sell = parseStrictJsonNumber(sellPrice);
  if (buy === null || sell === null || buy <= 0 || sell <= 0) {
    return null;
  }
  const pct = ((sell - buy) / buy) * 100;
  return Number.isFinite(pct) ? pct : null;
}

/**
 * Net target price change after applying configured buy/sell transaction costs.
 * Does not invent broker fees when config is absent.
 */
export function calculateNetTargetChangePct(
  buyPrice: unknown,
  sellPrice: unknown,
  fees?: TransactionCostConfig | null
): number | null {
  const buy = parseStrictJsonNumber(buyPrice);
  const sell = parseStrictJsonNumber(sellPrice);
  if (buy === null || sell === null || buy <= 0 || sell <= 0) {
    return null;
  }
  const buyFee = fees && fees.buyFeePct >= 0 && fees.buyFeePct < 50 ? fees.buyFeePct : 0;
  const sellFee = fees && fees.sellFeePct >= 0 && fees.sellFeePct < 50 ? fees.sellFeePct : 0;

  const effectiveBuy = buy * (1 + buyFee / 100);
  const effectiveSell = sell * (1 - sellFee / 100);
  const pct = ((effectiveSell - effectiveBuy) / effectiveBuy) * 100;
  return Number.isFinite(pct) ? pct : null;
}

export function meetsPeriodThreshold(
  period: PredictionPeriod,
  buyPrice: unknown,
  sellPrice: unknown,
  fees?: TransactionCostConfig | null
): boolean {
  const netPct = calculateNetTargetChangePct(buyPrice, sellPrice, fees);
  if (netPct === null) return false;
  return netPct >= INTERNAL_MIN_TARGET_PCT[period] - FLOAT_EPSILON;
}

function hasFuturePriceLeakage(item: RawCandidateInput): boolean {
  const refRaw = item.reference_price_timestamp;
  const predRaw = item.prediction_timestamp ?? item.predicted_at ?? item.source_timestamp ?? item.timestamp;
  if (typeof refRaw !== 'string' || typeof predRaw !== 'string') return false;
  const refMs = Date.parse(refRaw);
  const predMs = Date.parse(predRaw);
  if (!Number.isFinite(refMs) || !Number.isFinite(predMs)) return false;
  return refMs > predMs;
}

/**
 * Ranks candidates strictly within a single period bucket.
 * NEVER ranks solely by target price change percentage.
 *
 * Priority:
 * 1. If every candidate has a distinct positive integer backendRank, preserve backend engine order.
 * 2. Otherwise sort by backend quality indicators: score desc -> evidenced accuracy desc ->
 *    risk/reward desc -> backendRank asc -> ticker asc.
 */
export function sortAndAssignPeriodRanks(rows: CandidateRow[]): CandidateRow[] {
  if (rows.length === 0) return [];

  const backendRanks = rows.map((r) => r.backendRank);
  const allHaveUniqueBackendRanks =
    backendRanks.every((rank): rank is number => typeof rank === 'number' && rank > 0 && Number.isInteger(rank)) &&
    new Set(backendRanks).size === rows.length;

  const sorted = [...rows].sort((a, b) => {
    if (allHaveUniqueBackendRanks) {
      return a.backendRank! - b.backendRank!;
    }

    // 1. Model quality score (descending)
    if (a.score !== null && b.score !== null && a.score !== b.score) {
      return b.score - a.score;
    }
    if (a.score !== null && b.score === null) return -1;
    if (a.score === null && b.score !== null) return 1;

    // 2. Measured historical accuracy (same-horizon, descending)
    if (a.accuracyMeasured !== b.accuracyMeasured) {
      return a.accuracyMeasured ? -1 : 1;
    }
    if (
      a.accuracyMeasured &&
      b.accuracyMeasured &&
      a.accuracyNumericPct !== null &&
      b.accuracyNumericPct !== null &&
      a.accuracyNumericPct !== b.accuracyNumericPct
    ) {
      return b.accuracyNumericPct - a.accuracyNumericPct;
    }

    // 3. Risk/reward ratio (descending)
    if (a.riskRewardRaw !== null && b.riskRewardRaw !== null && a.riskRewardRaw !== b.riskRewardRaw) {
      return b.riskRewardRaw - a.riskRewardRaw;
    }
    if (a.riskRewardRaw !== null && b.riskRewardRaw === null) return -1;
    if (a.riskRewardRaw === null && b.riskRewardRaw !== null) return 1;

    // 4. Backend rank if present (ascending)
    if (a.backendRank !== null && b.backendRank !== null && a.backendRank !== b.backendRank) {
      return a.backendRank - b.backendRank;
    }
    if (a.backendRank !== null && b.backendRank === null) return -1;
    if (a.backendRank === null && b.backendRank !== null) return 1;

    // 5. Deterministic tie-breaker
    return a.ticker.localeCompare(b.ticker);
  });

  return sorted.map((row, idx) => ({
    ...row,
    rank: idx + 1,
  }));
}

export function extractRawRankingByPeriod(payload: unknown): RawRankingByPeriod | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const record = payload as Record<string, unknown>;
  const source = record.ranking_by_period ?? record.rankings_by_period ?? record.periods;
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null;

  const result: RawRankingByPeriod = {};
  let foundValidKey = false;

  for (const [key, value] of Object.entries(source as Record<string, unknown>)) {
    const period = parsePredictionPeriod(key);
    if (!period) continue;
    if (Array.isArray(value)) {
      result[period] = value as RawCandidateInput[];
      foundValidKey = true;
    }
  }

  return foundValidKey ? result : null;
}

export interface PeriodNormalizationResult {
  rankingsByPeriod: PeriodRankingsMap;
  statsByPeriod: PeriodStatsMap;
  unassignedRejected: number;
  hasExplicitPeriodData: boolean;
}

function resolveEffectiveCosts(
  item: RawCandidateInput,
  globalCosts: TransactionCostConfig | null
): TransactionCostConfig | null {
  const itemBuy = parseStrictJsonNumber(item.buy_fee_pct);
  const itemSell = parseStrictJsonNumber(item.sell_fee_pct);
  if (
    itemBuy !== null &&
    itemBuy >= 0 &&
    itemBuy < 50 &&
    itemSell !== null &&
    itemSell >= 0 &&
    itemSell < 50
  ) {
    return { buyFeePct: itemBuy, sellFeePct: itemSell };
  }
  if (globalCosts) {
    return {
      buyFeePct: itemBuy !== null && itemBuy >= 0 && itemBuy < 50 ? itemBuy : globalCosts.buyFeePct,
      sellFeePct: itemSell !== null && itemSell >= 0 && itemSell < 50 ? itemSell : globalCosts.sellFeePct,
    };
  }
  if (itemBuy !== null && itemBuy >= 0 && itemBuy < 50) {
    return { buyFeePct: itemBuy, sellFeePct: 0 };
  }
  if (itemSell !== null && itemSell >= 0 && itemSell < 50) {
    return { buyFeePct: 0, sellFeePct: itemSell };
  }
  return null;
}

/**
 * Strictly validates, filters by internal minimum target threshold (after configured fees),
 * enforces anti-leakage and horizon-matched accuracy, deduplicates per period, and ranks
 * each of the four prediction periods independently.
 */
export function normalizePeriodRankings(
  payload: SnapshotPayload | null | undefined,
  options?: { isStaticExport?: boolean; fallbackFlatRows?: RawCandidateInput[] | null }
): PeriodNormalizationResult {
  const rankingsByPeriod = createEmptyPeriodRankings();
  const statsByPeriod = createEmptyPeriodStatsMap();
  const seenByPeriod: Record<PredictionPeriod, Set<string>> = {
    '1D': new Set(),
    '1W': new Set(),
    '1M': new Set(),
    '1Y': new Set(),
  };

  let unassignedRejected = 0;
  let hasExplicitPeriodData = false;

  const globalCosts = normalizeTransactionCosts(payload?.meta?.transaction_costs);
  const byPeriod = extractRawRankingByPeriod(payload);

  const processCandidate = (
    item: RawCandidateInput,
    idx: number,
    forcedPeriod: PredictionPeriod | null
  ) => {
    if (!item || typeof item !== 'object') {
      if (forcedPeriod) {
        statsByPeriod[forcedPeriod].totalReceived += 1;
        statsByPeriod[forcedPeriod].rejectedCount += 1;
      } else {
        unassignedRejected += 1;
      }
      return;
    }

    const declaredPeriod = parsePredictionPeriod(
      item.prediction_period ?? item.period ?? item.horizon
    );
    const period = forcedPeriod ?? declaredPeriod;

    // Never mix candidates without a valid period or mismatched explicit period
    if (!period || (forcedPeriod && declaredPeriod && declaredPeriod !== forcedPeriod)) {
      if (forcedPeriod) {
        statsByPeriod[forcedPeriod].totalReceived += 1;
        statsByPeriod[forcedPeriod].rejectedCount += 1;
        statsByPeriod[forcedPeriod].rejectedInvalidPeriod += 1;
      } else {
        unassignedRejected += 1;
      }
      return;
    }

    hasExplicitPeriodData = true;
    const stats = statsByPeriod[period];
    stats.totalReceived += 1;

    // Check future price leakage before accepting
    if (hasFuturePriceLeakage(item)) {
      stats.rejectedCount += 1;
      stats.rejectedFutureLeakage += 1;
      return;
    }

    const effectiveCosts = resolveEffectiveCosts(item, globalCosts);
    const normalized = normalizeCandidate(item, idx + 1, {
      overridePeriod: period,
      transactionCosts: effectiveCosts,
    });

    if (!normalized) {
      stats.rejectedCount += 1;
      return;
    }

    stats.verifiedCount += 1;

    // Require valid positive JSON numbers for buyPrice and sellPrice
    if (normalized.buyPriceRaw === null || normalized.sellPriceRaw === null) {
      stats.rejectedCount += 1;
      stats.rejectedInvalidPrice += 1;
      return;
    }

    // Internal minimum target change threshold gate (post transaction cost if configured)
    if (!meetsPeriodThreshold(period, normalized.buyPriceRaw, normalized.sellPriceRaw, effectiveCosts)) {
      stats.rejectedCount += 1;
      stats.rejectedBelowThreshold += 1;
      return;
    }

    // Deduplicate ticker within the SAME period only (a stock may appear in different periods)
    if (seenByPeriod[period].has(normalized.ticker)) {
      stats.rejectedCount += 1;
      return;
    }
    seenByPeriod[period].add(normalized.ticker);

    const baseRow = options?.isStaticExport
      ? sanitizeStaticRows([normalized])[0]
      : normalized;

    const inlineAnalysisRaw = item.opencode_analysis ?? item.analysis_opencode;
    const inlineAnalysis = normalizeOpenCodeAnalysis(inlineAnalysisRaw);
    const matchedInlineAnalysis =
      inlineAnalysis && doesAnalysisMatchCandidate(inlineAnalysis, baseRow, false)
        ? inlineAnalysis
        : null;

    const finalRow = matchedInlineAnalysis
      ? { ...baseRow, openCodeAnalysis: matchedInlineAnalysis }
      : baseRow;

    rankingsByPeriod[period].push(finalRow);
    stats.eligibleCount += 1;
  };

  if (byPeriod) {
    hasExplicitPeriodData = true;
    for (const period of PERIOD_ORDER) {
      const list = byPeriod[period];
      if (!Array.isArray(list)) continue;
      list.forEach((item, idx) => processCandidate(item, idx, period));
    }
  } else {
    const flatRows =
      options?.fallbackFlatRows ??
      (Array.isArray(payload?.ranking) ? payload.ranking : null);
    if (Array.isArray(flatRows)) {
      flatRows.forEach((item, idx) => processCandidate(item, idx, null));
    }
  }

  for (const period of PERIOD_ORDER) {
    rankingsByPeriod[period] = sortAndAssignPeriodRanks(rankingsByPeriod[period]);
  }

  const externalAnalyses = extractPayloadAnalyses(payload);
  const finalRankingsByPeriod =
    externalAnalyses.length > 0
      ? applyAnalysesToPeriodMap(rankingsByPeriod, externalAnalyses)
      : rankingsByPeriod;

  return {
    rankingsByPeriod: finalRankingsByPeriod,
    statsByPeriod,
    unassignedRejected,
    hasExplicitPeriodData,
  };
}

export function getPeriodCounts(rankingsByPeriod: PeriodRankingsMap): Record<PredictionPeriod, number> {
  return {
    '1D': rankingsByPeriod['1D'].length,
    '1W': rankingsByPeriod['1W'].length,
    '1M': rankingsByPeriod['1M'].length,
    '1Y': rankingsByPeriod['1Y'].length,
  };
}
