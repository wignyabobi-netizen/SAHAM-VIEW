import { useCallback, useEffect, useRef, useState } from 'react';
import {
  areCandidatesEqual,
  areMetaEqual,
  computeDirectionalChanges,
  EMPTY_META,
  isIncomingSnapshotStale,
  normalizeCandidate,
  normalizeCoverage,
  normalizeExportMeta,
  normalizeMeta,
  normalizeSnapshotRows,
  sanitizeStaticDataStatus,
  sanitizeStaticRows,
} from '../data/normalizers';
import {
  createEmptyPeriodRankings,
  createEmptyPeriodStatsMap,
  extractRawRankingByPeriod,
  getPeriodCounts,
  normalizePeriodRankings,
  PERIOD_ORDER,
} from '../data/periods';
import type {
  CandidateRow,
  CellChangeMap,
  CoverageMeta,
  DataSourceMode,
  EndpointHealth,
  EndpointStatusMap,
  PeriodRankingsMap,
  PeriodStatsMap,
  PredictionPeriod,
  RawCandidateInput,
  RawStatusMeta,
  RowChangeMap,
  SnapshotPayload,
  StatusMeta,
} from '../types/ranking';

const ANIMATION_CLEAR_MS = 720;
export const POLL_INTERVAL_MS = 5_000;
export const REQUEST_TIMEOUT_MS = 20_000;
export const STATIC_EXPORT_PATH = '/rankings.json';

interface FetchResult {
  ok: boolean;
  status: number | null;
  health: EndpointHealth;
  data: unknown;
  error: string | null;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export function extractCanonicalCandidates(payload: unknown): RawCandidateInput[] | null {
  if (Array.isArray(payload)) {
    return payload as RawCandidateInput[];
  }
  if (!payload || typeof payload !== 'object') return null;
  const record = payload as Record<string, unknown>;
  // Prioritize canonical "ranking" key before legacy aliases
  if (Array.isArray(record.ranking)) return record.ranking as RawCandidateInput[];
  if (Array.isArray(record.rankings)) return record.rankings as RawCandidateInput[];
  if (Array.isArray(record.candidates)) return record.candidates as RawCandidateInput[];
  if (Array.isArray(record.items)) return record.items as RawCandidateInput[];
  if (Array.isArray(record.data)) return record.data as RawCandidateInput[];
  return null;
}

function extractSingleCandidate(payload: unknown): RawCandidateInput | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const record = payload as Record<string, unknown>;
  if (record.candidate && typeof record.candidate === 'object' && !Array.isArray(record.candidate)) {
    return record.candidate as RawCandidateInput;
  }
  if (record.data && typeof record.data === 'object' && !Array.isArray(record.data)) {
    return record.data as RawCandidateInput;
  }
  if ('symbol' in record || 'ticker' in record) {
    return record as RawCandidateInput;
  }
  return null;
}

function extractMeta(payload: unknown): RawStatusMeta | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const record = payload as Record<string, unknown>;
  if (record.meta && typeof record.meta === 'object' && !Array.isArray(record.meta)) {
    return record.meta as RawStatusMeta;
  }
  if (record.data && typeof record.data === 'object' && !Array.isArray(record.data)) {
    return record.data as RawStatusMeta;
  }
  const hasStatusKey =
    'supervisor_status' in record ||
    'runtime_status' in record ||
    'status' in record ||
    'market_status' in record ||
    'market' in record ||
    'data_status' in record ||
    'ranking_updated_at' in record ||
    'source_timestamp' in record ||
    'last_update' in record ||
    'timestamp' in record ||
    'active_candidates' in record ||
    'data_source_status' in record ||
    'source' in record ||
    'revision' in record ||
    'ranking_revision' in record;
  return hasStatusKey ? (record as RawStatusMeta) : null;
}

function parseRevision(value: unknown): number | null {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0) {
    return value;
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    return Number(value.trim());
  }
  return null;
}

async function fetchJsonEndpoint(
  url: string,
  signal?: AbortSignal,
  fetchFn: FetchLike = fetch
): Promise<FetchResult> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, REQUEST_TIMEOUT_MS);
  const onExternalAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onExternalAbort, { once: true });
  }
  try {
    const response = await fetchFn(url, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    });
    const contentType = response.headers?.get?.('content-type') || '';
    const isJsonContent = !contentType || contentType.toLowerCase().includes('json');
    if (!response.ok) {
      // Baca body JSON error (mis. 503 UNAVAILABLE) agar alasan jujur backend bisa ditampilkan.
      let errorData: unknown = null;
      if (isJsonContent) {
        try {
          errorData = (await response.json()) as unknown;
        } catch {
          errorData = null;
        }
      }
      return {
        ok: false,
        status: response.status,
        health: 'ERROR',
        data: errorData,
        error:
          response.status === 429
            ? `HTTP 429 (rate limit) pada ${url}`
            : `HTTP ${response.status} pada ${url}`,
      };
    }
    if (!isJsonContent) {
      return {
        ok: false,
        status: response.status,
        health: 'ERROR',
        data: null,
        error: `Respons bukan JSON pada ${url}`,
      };
    }
    let data: unknown;
    try {
      data = (await response.json()) as unknown;
    } catch {
      return {
        ok: false,
        status: response.status,
        health: 'ERROR',
        data: null,
        error: `JSON tidak valid pada ${url}`,
      };
    }
    return { ok: true, status: response.status, health: 'OK', data, error: null };
  } catch (err) {
    if (timedOut) {
      return {
        ok: false,
        status: null,
        health: 'UNREACHABLE',
        data: null,
        error: `Waktu permintaan habis pada ${url}`,
      };
    }
    if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
      return { ok: false, status: null, health: 'IDLE', data: null, error: null };
    }
    return {
      ok: false,
      status: null,
      health: 'UNREACHABLE',
      data: null,
      error: `Tidak dapat menjangkau ${url}`,
    };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}

export interface SnapshotStats {
  totalReceived: number;
  verifiedCount: number;
  rejectedCount: number;
}

export interface InitialSnapshotResolution {
  sourceMode: DataSourceMode;
  backendReachable: boolean;
  shouldOpenStream: boolean;
  aborted: boolean;
  skippedStale: boolean;
  endpointStatus: EndpointStatusMap;
  rows: CandidateRow[];
  rankingsByPeriod: PeriodRankingsMap;
  statsByPeriod: PeriodStatsMap;
  unassignedRejected: number;
  hasRows: boolean;
  stats: SnapshotStats;
  meta: StatusMeta;
}

function getIncomingTimestampFields(payload: unknown): {
  rankingUpdatedAt: string | null;
  sourceTimestamp: string | null;
  exportedAt: string | null;
} {
  const embeddedMeta = extractMeta(payload);
  const record =
    payload && typeof payload === 'object' && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : null;
  const exportMeta = normalizeExportMeta(record?.export);
  return {
    rankingUpdatedAt:
      embeddedMeta?.ranking_updated_at ?? embeddedMeta?.last_update ?? embeddedMeta?.timestamp ?? null,
    sourceTimestamp: embeddedMeta?.source_timestamp ?? null,
    exportedAt: exportMeta?.exportedAt ?? null,
  };
}

/**
 * Resolves ranking snapshot using strict priority order:
 * 1. Combined endpoint /data.json (PRIMARY) — fetch for live updates
 * 2. Live API (/api/ranking, /api/system/status, /api/market/status, /health)
 * 3. Static export file (/rankings.json) — never labeled LIVE, never opens SSE
 * 4. Honest empty/unavailable state with explicit error message
 */
export async function resolveInitialSnapshot(options: {
  baseUrl?: string;
  signal?: AbortSignal;
  fetchFn?: FetchLike;
  currentMeta?: StatusMeta;
  currentRowCount?: number;
}): Promise<InitialSnapshotResolution> {
  const baseUrl = (options.baseUrl ?? '').replace(/\/+$/, '');
  const fetchFn = options.fetchFn ?? fetch;
  const currentMeta = options.currentMeta ?? EMPTY_META;
  const currentRowCount = options.currentRowCount ?? 0;
  const emptyStats: SnapshotStats = { totalReceived: 0, verifiedCount: 0, rejectedCount: 0 };

  // Priority 1: Try /data.json first (primary source for live updates)
  // Use relative path for production, baseUrl for local dev
  const dataUrl = baseUrl ? `${baseUrl}/data.json` : '/data.json';
  const dataRes = await fetchJsonEndpoint(dataUrl, options.signal, fetchFn);

  const emptyPeriodRankings = createEmptyPeriodRankings();
  const emptyPeriodStats = createEmptyPeriodStatsMap();

  const endpointStatus: EndpointStatusMap = {
    ranking: 'IDLE',
    system: 'IDLE',
    market: 'IDLE',
    health: 'IDLE',
  };

  if (options.signal?.aborted) {
    return {
      sourceMode: currentMeta.dataSourceMode,
      backendReachable: false,
      shouldOpenStream: false,
      aborted: true,
      skippedStale: false,
      endpointStatus,
      rows: [],
      rankingsByPeriod: emptyPeriodRankings,
      statsByPeriod: emptyPeriodStats,
      unassignedRejected: 0,
      hasRows: false,
      stats: emptyStats,
      meta: currentMeta,
    };
  }

  // Priority 1: Use /data.json if available and valid
  if (dataRes.ok && dataRes.data) {
    const dataPayload = dataRes.data as Record<string, unknown>;
    const rowsRaw = extractCanonicalCandidates(dataPayload);
    const byPeriodRaw = extractRawRankingByPeriod(dataPayload);
    const embeddedMeta = extractMeta(dataPayload);

    if (rowsRaw !== null || byPeriodRaw !== null) {
      const incomingRev =
        parseRevision(dataPayload.revision) ??
        parseRevision(embeddedMeta?.ranking_revision) ??
        parseRevision(embeddedMeta?.revision);
      const incomingTs = getIncomingTimestampFields(dataPayload);

      if (
        isIncomingSnapshotStale(currentMeta, {
          revision: incomingRev,
          rankingUpdatedAt: incomingTs.rankingUpdatedAt,
          sourceTimestamp: incomingTs.sourceTimestamp,
        })
      ) {
        return {
          sourceMode: currentMeta.dataSourceMode,
          backendReachable: true,
          shouldOpenStream: true,
          aborted: false,
          skippedStale: true,
          endpointStatus,
          rows: [],
          rankingsByPeriod: emptyPeriodRankings,
          statsByPeriod: emptyPeriodStats,
          unassignedRejected: 0,
          hasRows: false,
          stats: emptyStats,
          meta: { ...currentMeta, endpointStatus },
        };
      }

      const normalized = normalizeSnapshotRows(rowsRaw ?? []);
      const apiPayload =
        dataPayload && typeof dataPayload === 'object' && !Array.isArray(dataPayload)
          ? (dataPayload as SnapshotPayload)
          : null;
      const periodResult = normalizePeriodRankings(
        apiPayload ?? { ranking: rowsRaw ?? [], meta: embeddedMeta ?? undefined },
        { isStaticExport: false, fallbackFlatRows: rowsRaw }
      );

      let nextMeta: StatusMeta = {
        ...currentMeta,
        endpointStatus,
        exportMeta: null,
        lastError: null,
        streamConnectionStatus: 'CONNECTING',
        dataSourceMode: 'LIVE_API',
        dataStatus: 'LIVE_VERIFIED',
      };

      if (embeddedMeta) {
        nextMeta = normalizeMeta(nextMeta, {
          ...embeddedMeta,
          ...(incomingRev !== null ? { ranking_revision: incomingRev } : {}),
        });
      } else if (incomingRev !== null) {
        nextMeta = { ...nextMeta, revision: incomingRev };
      }

      // Preserve market status from /data.json if available
      if (dataPayload.market && typeof dataPayload.market === 'object') {
        const marketRaw = dataPayload.market as Record<string, unknown>;
        const mktMeta = extractMeta(marketRaw);
        if (mktMeta) nextMeta = normalizeMeta(nextMeta, mktMeta);
      }

      return {
        sourceMode: 'LIVE_API',
        backendReachable: true,
        shouldOpenStream: true,
        aborted: false,
        skippedStale: false,
        endpointStatus,
        rows: normalized.rows,
        rankingsByPeriod: periodResult.rankingsByPeriod,
        statsByPeriod: periodResult.statsByPeriod,
        unassignedRejected: periodResult.unassignedRejected,
        hasRows: true,
        stats: {
          totalReceived: normalized.totalReceived,
          verifiedCount: normalized.verifiedCount,
          rejectedCount: normalized.rejectedCount,
        },
        meta: nextMeta,
      };
    }
  }

  // Priority 2: Parallel fetch individual APIs
  const [rankingRes, systemRes, marketRes, healthRes] = await Promise.all([
    fetchJsonEndpoint(`${baseUrl}/api/ranking`, options.signal, fetchFn),
    fetchJsonEndpoint(`${baseUrl}/api/system/status`, options.signal, fetchFn),
    fetchJsonEndpoint(`${baseUrl}/api/market/status`, options.signal, fetchFn),
    fetchJsonEndpoint(`${baseUrl}/health`, options.signal, fetchFn),
  ]);

  const apiEndpointStatus: EndpointStatusMap = {
    ranking: rankingRes.health,
    system: systemRes.health,
    market: marketRes.health,
    health: healthRes.health,
  };

  const anyApiReachable = rankingRes.ok || systemRes.ok || marketRes.ok || healthRes.ok;

  // Priority 2: Live API responded
  if (anyApiReachable) {
    let nextMeta: StatusMeta = {
      ...currentMeta,
      endpointStatus: apiEndpointStatus,
      exportMeta: null,
      lastError:
        (!rankingRes.ok ? rankingRes.error : null) ||
        (!systemRes.ok ? systemRes.error : null) ||
        (!marketRes.ok ? marketRes.error : null) ||
        (!healthRes.ok ? healthRes.error : null),
    };

    if (systemRes.ok) {
      const sysMeta = extractMeta(systemRes.data);
      if (sysMeta) nextMeta = normalizeMeta(nextMeta, sysMeta);
    }
    if (marketRes.ok) {
      const mktMeta = extractMeta(marketRes.data);
      if (mktMeta) nextMeta = normalizeMeta(nextMeta, mktMeta);
    }

    if (rankingRes.ok) {
      const apiPayload =
        rankingRes.data && typeof rankingRes.data === 'object' && !Array.isArray(rankingRes.data)
          ? (rankingRes.data as SnapshotPayload)
          : null;
      const byPeriodRaw = extractRawRankingByPeriod(rankingRes.data);
      const rowsRaw = extractCanonicalCandidates(rankingRes.data);
      const embeddedMeta = extractMeta(rankingRes.data);
      if (rowsRaw === null && byPeriodRaw === null) {
        const nextStatus = currentRowCount > 0 ? 'STALE' : 'UNAVAILABLE';
        nextMeta = {
          ...nextMeta,
          dataStatus: nextStatus,
          dataSourceMode: nextStatus,
          lastError: 'Respons /api/ranking tidak mengandung array ranking maupun ranking_by_period.',
        };
        return {
          sourceMode: nextMeta.dataSourceMode,
          backendReachable: true,
          shouldOpenStream: true,
          aborted: false,
          skippedStale: false,
          endpointStatus: apiEndpointStatus,
          rows: [],
          rankingsByPeriod: emptyPeriodRankings,
          statsByPeriod: emptyPeriodStats,
          unassignedRejected: 0,
          hasRows: false,
          stats: emptyStats,
          meta: nextMeta,
        };
      }

      const incomingRev =
        parseRevision((rankingRes.data as Record<string, unknown> | null)?.revision) ??
        parseRevision(embeddedMeta?.ranking_revision) ??
        parseRevision(embeddedMeta?.revision);
      const incomingTs = getIncomingTimestampFields(rankingRes.data);

      if (
        isIncomingSnapshotStale(currentMeta, {
          revision: incomingRev,
          rankingUpdatedAt: incomingTs.rankingUpdatedAt,
          sourceTimestamp: incomingTs.sourceTimestamp,
        })
      ) {
        return {
          sourceMode: nextMeta.dataSourceMode,
          backendReachable: true,
          shouldOpenStream: true,
          aborted: false,
          skippedStale: true,
          endpointStatus: apiEndpointStatus,
          rows: [],
          rankingsByPeriod: emptyPeriodRankings,
          statsByPeriod: emptyPeriodStats,
          unassignedRejected: 0,
          hasRows: false,
          stats: emptyStats,
          meta: { ...nextMeta, endpointStatus: apiEndpointStatus },
        };
      }

      const normalized = normalizeSnapshotRows(rowsRaw ?? []);
      const periodResult = normalizePeriodRankings(
        apiPayload ?? { ranking: rowsRaw ?? [], meta: embeddedMeta ?? undefined },
        { isStaticExport: false, fallbackFlatRows: rowsRaw }
      );
      if (embeddedMeta) {
        nextMeta = normalizeMeta(nextMeta, {
          ...embeddedMeta,
          ...(incomingRev !== null ? { ranking_revision: incomingRev } : {}),
        });
      } else if (incomingRev !== null) {
        nextMeta = { ...nextMeta, revision: incomingRev };
      }

      const resolvedMode: DataSourceMode = nextMeta.dataStatus === 'STALE' ? 'STALE' : 'LIVE_API';
      nextMeta = {
        ...nextMeta,
        dataSourceMode: resolvedMode,
      };

      return {
        sourceMode: resolvedMode,
        backendReachable: true,
        shouldOpenStream: true,
        aborted: false,
        skippedStale: false,
        endpointStatus: apiEndpointStatus,
        rows: normalized.rows,
        rankingsByPeriod: periodResult.rankingsByPeriod,
        statsByPeriod: periodResult.statsByPeriod,
        unassignedRejected: periodResult.unassignedRejected,
        hasRows: true,
        stats: {
          totalReceived: normalized.totalReceived,
          verifiedCount: normalized.verifiedCount,
          rejectedCount: normalized.rejectedCount,
        },
        meta: nextMeta,
      };
    }

    const partialStatus = currentRowCount > 0 ? 'STALE' : 'UNAVAILABLE';
    nextMeta = {
      ...nextMeta,
      dataStatus: partialStatus,
      dataSourceMode: partialStatus,
    };

    return {
      sourceMode: nextMeta.dataSourceMode,
      backendReachable: true,
      shouldOpenStream: true,
      aborted: false,
      skippedStale: false,
      endpointStatus: apiEndpointStatus,
      rows: [],
      rankingsByPeriod: emptyPeriodRankings,
      statsByPeriod: emptyPeriodStats,
      unassignedRejected: 0,
      hasRows: false,
      stats: emptyStats,
      meta: nextMeta,
    };
  }

  // Priority 3: Fallback to static export /rankings.json
  const staticRes = await fetchJsonEndpoint(STATIC_EXPORT_PATH, options.signal, fetchFn);
  if (options.signal?.aborted) {
    return {
      sourceMode: currentMeta.dataSourceMode,
      backendReachable: false,
      shouldOpenStream: false,
      aborted: true,
      skippedStale: false,
      endpointStatus: apiEndpointStatus,
      rows: [],
      rankingsByPeriod: emptyPeriodRankings,
      statsByPeriod: emptyPeriodStats,
      unassignedRejected: 0,
      hasRows: false,
      stats: emptyStats,
      meta: currentMeta,
    };
  }

  if (staticRes.ok) {
    if (!staticRes.data || typeof staticRes.data !== 'object' || Array.isArray(staticRes.data)) {
      const nextStatus = currentRowCount > 0 ? 'STALE' : 'UNAVAILABLE';
      return {
        sourceMode: nextStatus,
        backendReachable: false,
        shouldOpenStream: false,
        aborted: false,
        skippedStale: false,
        endpointStatus: apiEndpointStatus,
        rows: [],
        rankingsByPeriod: emptyPeriodRankings,
        statsByPeriod: emptyPeriodStats,
        unassignedRejected: 0,
        hasRows: false,
        stats: emptyStats,
        meta: {
          ...currentMeta,
          endpointStatus: apiEndpointStatus,
          streamConnectionStatus: 'OFFLINE',
          dataStatus: nextStatus,
          dataSourceMode: nextStatus,
          lastError: 'Format JSON pada /rankings.json tidak valid.',
        },
      };
    }

    const staticPayload = staticRes.data as SnapshotPayload;
    const byPeriodRaw = extractRawRankingByPeriod(staticPayload);
    const rawRows = extractCanonicalCandidates(staticPayload);
    if (rawRows === null && byPeriodRaw === null) {
      const nextStatus = currentRowCount > 0 ? 'STALE' : 'UNAVAILABLE';
      return {
        sourceMode: nextStatus,
        backendReachable: false,
        shouldOpenStream: false,
        aborted: false,
        skippedStale: false,
        endpointStatus: apiEndpointStatus,
        rows: [],
        rankingsByPeriod: emptyPeriodRankings,
        statsByPeriod: emptyPeriodStats,
        unassignedRejected: 0,
        hasRows: false,
        stats: emptyStats,
        meta: {
          ...currentMeta,
          endpointStatus: apiEndpointStatus,
          streamConnectionStatus: 'OFFLINE',
          dataStatus: nextStatus,
          dataSourceMode: nextStatus,
          lastError: 'File /rankings.json tidak memiliki array ranking maupun ranking_by_period.',
        },
      };
    }

    const exportMeta = normalizeExportMeta(staticPayload.export);
    const incomingRev =
      parseRevision(staticPayload.revision) ??
      parseRevision(staticPayload.meta?.ranking_revision) ??
      parseRevision(staticPayload.meta?.revision);
    const incomingTs = getIncomingTimestampFields(staticPayload);

    if (
      isIncomingSnapshotStale(currentMeta, {
        revision: incomingRev,
        rankingUpdatedAt: incomingTs.rankingUpdatedAt,
        sourceTimestamp: incomingTs.sourceTimestamp,
        exportedAt: exportMeta?.exportedAt ?? null,
      })
    ) {
      return {
        sourceMode: nextMeta.dataSourceMode,
        backendReachable: false,
        shouldOpenStream: false,
        aborted: false,
        skippedStale: true,
        endpointStatus: apiEndpointStatus,
        rows: [],
        rankingsByPeriod: emptyPeriodRankings,
        statsByPeriod: emptyPeriodStats,
        unassignedRejected: 0,
        hasRows: false,
        stats: emptyStats,
        meta: {
          ...currentMeta,
          endpointStatus: apiEndpointStatus,
          streamConnectionStatus: 'DISCONNECTED',
        },
      };
    }

    // Apply exact same strict validation & disallow LIVE_VERIFIED on static files
    const normalized = normalizeSnapshotRows(rawRows ?? []);
    const sanitizedRows = sanitizeStaticRows(normalized.rows);
    const periodResult = normalizePeriodRankings(staticPayload, {
      isStaticExport: true,
      fallbackFlatRows: rawRows,
    });
    const totalPeriodRaw = Object.values(periodResult.statsByPeriod).reduce(
      (sum, item) => sum + item.totalReceived,
      0
    );
    const effectiveRawCount = (rawRows?.length ?? 0) + totalPeriodRaw;

    let nextMeta: StatusMeta = {
      ...EMPTY_META,
      endpointStatus: apiEndpointStatus,
      streamConnectionStatus: 'OFFLINE',
      exportMeta,
      lastError: null,
    };

    if (staticPayload.meta) {
      nextMeta = normalizeMeta(nextMeta, {
        ...staticPayload.meta,
        ...(incomingRev !== null ? { ranking_revision: incomingRev } : {}),
      });
    } else if (incomingRev !== null) {
      nextMeta = { ...nextMeta, revision: incomingRev };
    }

    // Static snapshots must NEVER report LIVE_VERIFIED
    const sanitizedDataStatus = sanitizeStaticDataStatus(
      staticPayload.meta?.data_status !== undefined || staticPayload.meta?.data !== undefined
        ? nextMeta.dataStatus
        : effectiveRawCount > 0
          ? 'HISTORICAL'
          : 'UNAVAILABLE'
    );

    const isEmptyExport =
      effectiveRawCount === 0 &&
      (sanitizedDataStatus === 'UNAVAILABLE' || exportMeta?.status === 'EMPTY');

    const sourceMode: DataSourceMode =
      sanitizedDataStatus === 'STALE'
        ? 'STALE'
        : isEmptyExport
          ? 'UNAVAILABLE'
          : 'STATIC_EXPORT';

    nextMeta = {
      ...nextMeta,
      dataStatus: sanitizedDataStatus,
      dataSourceMode: sourceMode,
    };

    return {
      sourceMode,
      backendReachable: false,
      shouldOpenStream: false,
      aborted: false,
      skippedStale: false,
      endpointStatus: apiEndpointStatus,
      rows: sanitizedRows,
      rankingsByPeriod: periodResult.rankingsByPeriod,
      statsByPeriod: periodResult.statsByPeriod,
      unassignedRejected: periodResult.unassignedRejected,
      hasRows: true,
      stats: {
        totalReceived: normalized.totalReceived,
        verifiedCount: sanitizedRows.length,
        rejectedCount: normalized.rejectedCount,
      },
      meta: nextMeta,
    };
  }

  // Priority 3: Neither live API nor static /rankings.json is available
  const fallbackStatus = currentRowCount > 0 ? 'STALE' : 'UNAVAILABLE';
  const staticError =
    staticRes.status === 404
      ? 'File /rankings.json tidak ditemukan (HTTP 404).'
      : staticRes.error || 'Data ranking tidak tersedia.';

  const fallbackEndpointStatus: EndpointStatusMap = {
    ranking: 'ERROR',
    system: 'ERROR',
    market: 'ERROR',
    health: 'ERROR',
  };

  return {
    sourceMode: fallbackStatus,
    backendReachable: false,
    shouldOpenStream: false,
    aborted: false,
    skippedStale: false,
    endpointStatus: fallbackEndpointStatus,
    rows: [],
    rankingsByPeriod: emptyPeriodRankings,
    statsByPeriod: emptyPeriodStats,
    unassignedRejected: 0,
    hasRows: false,
    stats: emptyStats,
    meta: {
      ...currentMeta,
      endpointStatus: fallbackEndpointStatus,
      streamConnectionStatus: 'OFFLINE',
      dataStatus: fallbackStatus,
      dataSourceMode: fallbackStatus,
      lastError: staticError,
    },
  };
}

export const BATCH_LIMIT = 24;
export const BATCH_MAX_ATTEMPTS = 3;
export const MAX_BATCHES_PER_CYCLE = 200;
const RETRY_BASE_DELAY_MS = 300;

export interface CycleProgress {
  coverage: CoverageMeta;
  meta: RawStatusMeta | null;
  batchesCompleted: number;
}

export interface CycleResult {
  backendReachable: boolean;
  httpStatus: number | null;
  ok: boolean;
  unavailable: boolean;
  aborted: boolean;
  batchesCompleted: number;
  processedTotal: number;
  failedTotal: number;
  rowsRaw: RawCandidateInput[];
  rawByPeriod: Record<PredictionPeriod, RawCandidateInput[]>;
  meta: RawStatusMeta | null;
  coverage: CoverageMeta | null;
  error: string | null;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

function isRetryableFetchResult(res: FetchResult): boolean {
  if (res.health === 'IDLE') return false;
  if (res.status === null) return true;
  return res.status === 429 || res.status >= 500;
}

function emptyRawByPeriod(): Record<PredictionPeriod, RawCandidateInput[]> {
  return { '1D': [], '1W': [], '1M': [], '1Y': [] };
}

function candidateSymbolKey(row: RawCandidateInput): string | null {
  const raw = row?.symbol ?? row?.ticker;
  if (typeof raw !== 'string') return null;
  const upper = raw.trim().toUpperCase();
  return upper || null;
}

function baseCoverage(offset: number): CoverageMeta {
  return {
    scope: 'PARTIAL_BATCH',
    status: 'PARTIAL',
    offset,
    limit: BATCH_LIMIT,
    batchRequested: 0,
    batchProcessed: 0,
    batchFailed: 0,
    universeTotal: null,
    processedTotal: 0,
    failedTotal: 0,
    batchesCompleted: 0,
    nextOffset: null,
    hasMore: false,
    isFinalBatch: false,
    fullCoverage: false,
    partial: true,
    cycleComplete: false,
    error: null,
    errorCode: null,
    note: null,
    sourcesUsed: [],
  };
}

/**
 * Menjalankan satu siklus screening on-demand penuh secara berurutan:
 * offset 0, 24, 48, ... sampai has_more=false. State hanya di memori
 * pemanggil (frontend), tidak ada penyimpanan permanen. Batch gagal di-retry
 * terbatas; kegagalan akhir dilaporkan PARTIAL/UNAVAILABLE apa adanya.
 */
export async function runRankingCycle(options: {
  baseUrl?: string;
  signal?: AbortSignal;
  fetchFn?: FetchLike;
  sleep?: (ms: number) => Promise<void>;
  onProgress?: (progress: CycleProgress) => void;
} = {}): Promise<CycleResult> {
  const baseUrl = (options.baseUrl ?? '').replace(/\/+$/, '');
  const fetchFn = options.fetchFn ?? fetch;
  const sleep = options.sleep ?? defaultSleep;
  const signal = options.signal;

  const rawByPeriod = emptyRawByPeriod();
  const flatRows: RawCandidateInput[] = [];
  const seenByPeriod: Record<PredictionPeriod, Set<string>> = {
    '1D': new Set(),
    '1W': new Set(),
    '1M': new Set(),
    '1Y': new Set(),
  };
  const seenFlat = new Set<string>();
  const seenOffsets = new Set<number>();
  const errors: string[] = [];

  let offset = 0;
  let batchesCompleted = 0;
  let processedTotal = 0;
  let failedTotal = 0;
  let lastMeta: RawStatusMeta | null = null;
  let lastCoverage: CoverageMeta | null = null;
  let lastHttpStatus: number | null = null;
  let backendReachable = false;
  let unavailable = false;
  let cycleComplete = false;
  let fatalError: string | null = null;
  let lastErrorCode: string | null = null;
  let batchFailureNote: string | null = null;
  let lastSources: string[] = [];

  const abortReturn = (): CycleResult => ({
    backendReachable,
    httpStatus: lastHttpStatus,
    ok: false,
    unavailable: false,
    aborted: true,
    batchesCompleted,
    processedTotal,
    failedTotal,
    rowsRaw: flatRows,
    rawByPeriod,
    meta: lastMeta,
    coverage: lastCoverage,
    error: null,
  });

  for (let batchIndex = 0; batchIndex < MAX_BATCHES_PER_CYCLE; batchIndex += 1) {
    if (signal?.aborted) return abortReturn();
    if (seenOffsets.has(offset)) {
      fatalError = `Offset batch berulang (${offset}); siklus dihentikan.`;
      lastErrorCode = 'REPEATED_OFFSET';
      errors.push(fatalError);
      batchFailureNote = fatalError;
      break;
    }
    seenOffsets.add(offset);

    const url = `${baseUrl}/api/ranking?limit=${BATCH_LIMIT}&offset=${offset}`;
    let res: FetchResult | null = null;
    let attempts = 0;
    while (attempts < BATCH_MAX_ATTEMPTS) {
      if (signal?.aborted) return abortReturn();
      attempts += 1;
      res = await fetchJsonEndpoint(url, signal, fetchFn);
      if (signal?.aborted || res.health === 'IDLE') return abortReturn();
      const bodyMeta =
        res.data && typeof res.data === 'object' && !Array.isArray(res.data)
          ? (res.data as { meta?: { data_status?: unknown; coverage?: { status?: unknown } } }).meta
          : undefined;
      const sourceUnavailableBody =
        res.status === 503 &&
        bodyMeta?.data_status === 'UNAVAILABLE' &&
        bodyMeta?.coverage?.status === 'UNAVAILABLE';
      if (
        res.ok ||
        sourceUnavailableBody ||
        !isRetryableFetchResult(res) ||
        attempts >= BATCH_MAX_ATTEMPTS
      ) {
        break;
      }
      await sleep(RETRY_BASE_DELAY_MS * 2 ** (attempts - 1));
    }
    if (!res || signal?.aborted) return abortReturn();
    lastHttpStatus = res.status;

    // Respons HTML SPA / 404 / jaringan gagal dianggap backend tidak terjangkau
    // (fallback ke /rankings.json), sedangkan JSON 4xx/5xx tetap dianggap terjangkau.
    const reachable =
      res.ok ||
      res.data !== null ||
      (res.status !== null && res.status !== 404 && !(res.status === 200 && !res.ok));
    if (reachable) backendReachable = true;

    if (!reachable) {
      if (batchesCompleted > 0) {
        fatalError = `Batch offset ${offset} gagal: ${res.error ?? 'sumber tidak dapat dijangkau'}`;
        lastErrorCode = 'BATCH_UNREACHABLE';
        errors.push(fatalError);
        batchFailureNote = fatalError;
        if (lastCoverage) {
          lastCoverage = {
            ...lastCoverage,
            status: 'PARTIAL',
            partial: true,
            fullCoverage: false,
            cycleComplete: false,
            hasMore: true,
            isFinalBatch: false,
            error: fatalError,
            errorCode: lastErrorCode,
            note: fatalError,
          };
        }
        break;
      }
      return {
        backendReachable: false,
        httpStatus: res.status,
        ok: false,
        unavailable: false,
        aborted: false,
        batchesCompleted,
        processedTotal,
        failedTotal,
        rowsRaw: flatRows,
        rawByPeriod,
        meta: lastMeta,
        coverage: null,
        error: res.error,
      };
    }

    const embeddedMeta = extractMeta(res.data);
    if (embeddedMeta) {
      lastMeta = { ...(lastMeta ?? {}), ...embeddedMeta };
      if (Array.isArray(embeddedMeta.sources_used)) {
        const list = embeddedMeta.sources_used.filter(
          (s): s is string => typeof s === 'string' && s.trim().length > 0
        );
        if (list.length > 0) lastSources = list;
      }
    }
    const batchCoverage = embeddedMeta ? normalizeCoverage(embeddedMeta.coverage) : null;

    if (!res.ok) {
      const reason =
        batchCoverage?.error ||
        batchCoverage?.note ||
        embeddedMeta?.last_error ||
        res.error ||
        `HTTP ${res.status ?? '?'} pada batch offset ${offset}`;

      if (
        res.status === 503 &&
        embeddedMeta?.data_status === 'UNAVAILABLE' &&
        (batchCoverage === null || batchCoverage.status === 'UNAVAILABLE')
      ) {
        unavailable = true;
        errors.push(reason);
        lastErrorCode = batchCoverage?.errorCode ?? 'SOURCE_UNAVAILABLE';
        lastCoverage = {
          ...(batchCoverage ?? baseCoverage(offset)),
          scope: 'UNAVAILABLE',
          status: 'UNAVAILABLE',
          offset,
          limit: BATCH_LIMIT,
          batchRequested: batchCoverage?.batchRequested ?? 0,
          batchProcessed: batchCoverage?.batchProcessed ?? 0,
          batchFailed: batchCoverage?.batchFailed ?? 0,
          processedTotal,
          failedTotal,
          batchesCompleted,
          hasMore: false,
          isFinalBatch: true,
          fullCoverage: false,
          partial: true,
          cycleComplete: false,
          error: reason,
          errorCode: lastErrorCode,
          note: batchCoverage?.note ?? reason,
        };
        break;
      }

      fatalError = `Batch offset ${offset} gagal: ${reason}`;
      lastErrorCode =
        batchCoverage?.errorCode ??
        (res.status === 429
          ? 'RATE_LIMITED'
          : res.status === null
            ? 'TIMEOUT_OR_NETWORK'
            : `HTTP_${res.status ?? 'UNKNOWN'}`);
      errors.push(fatalError);
      batchFailureNote = fatalError;
      lastCoverage = {
        ...(batchCoverage ?? baseCoverage(offset)),
        scope: 'PARTIAL_BATCH',
        status: 'PARTIAL',
        offset,
        limit: BATCH_LIMIT,
        batchRequested: batchCoverage?.batchRequested ?? 0,
        batchProcessed: batchCoverage?.batchProcessed ?? 0,
        batchFailed: batchCoverage?.batchFailed ?? 0,
        processedTotal,
        failedTotal,
        batchesCompleted,
        hasMore: batchCoverage?.hasMore ?? true,
        isFinalBatch: false,
        fullCoverage: false,
        partial: true,
        cycleComplete: false,
        error: fatalError,
        errorCode: lastErrorCode,
        note: fatalError,
      };
      break;
    }

    const byPeriodRaw = extractRawRankingByPeriod(res.data);
    const canonicalRows = extractCanonicalCandidates(res.data);
    if (canonicalRows === null && byPeriodRaw === null) {
      fatalError = `Respons batch offset ${offset} tidak memuat ranking maupun ranking_by_period.`;
      lastErrorCode = 'INVALID_BATCH_PAYLOAD';
      errors.push(fatalError);
      batchFailureNote = fatalError;
      lastCoverage = {
        ...(batchCoverage ?? baseCoverage(offset)),
        offset,
        limit: BATCH_LIMIT,
        processedTotal,
        failedTotal,
        batchesCompleted,
        status: 'PARTIAL',
        partial: true,
        fullCoverage: false,
        cycleComplete: false,
        hasMore: false,
        isFinalBatch: false,
        error: fatalError,
        errorCode: lastErrorCode,
        note: fatalError,
      };
      break;
    }

    if (byPeriodRaw) {
      for (const period of PERIOD_ORDER) {
        const list = byPeriodRaw[period];
        if (!Array.isArray(list)) continue;
        for (const row of list) {
          if (!row || typeof row !== 'object') continue;
          const key = candidateSymbolKey(row);
          if (!key || seenByPeriod[period].has(key)) continue;
          seenByPeriod[period].add(key);
          rawByPeriod[period].push(row);
        }
      }
    }
    if (canonicalRows) {
      for (const row of canonicalRows) {
        if (!row || typeof row !== 'object') continue;
        const key = candidateSymbolKey(row);
        if (!key || seenFlat.has(key)) continue;
        seenFlat.add(key);
        flatRows.push(row);
      }
    }

    const effectiveBatch: CoverageMeta = batchCoverage
      ? { ...batchCoverage, offset: batchCoverage.offset ?? offset, limit: batchCoverage.limit ?? BATCH_LIMIT }
      : {
          ...baseCoverage(offset),
          note: 'Backend tidak mengirim metadata coverage; siklus dihentikan setelah batch ini.',
        };
    processedTotal += effectiveBatch.batchProcessed;
    failedTotal += effectiveBatch.batchFailed;
    batchesCompleted += 1;
    if (effectiveBatch.error) {
      batchFailureNote = batchFailureNote ?? effectiveBatch.error;
    }

    const hasMore: boolean = effectiveBatch.hasMore === true;
    const nextOffset: number =
      typeof effectiveBatch.nextOffset === 'number' && effectiveBatch.nextOffset > offset
        ? effectiveBatch.nextOffset
        : offset + Math.max(1, effectiveBatch.batchRequested || effectiveBatch.batchProcessed || BATCH_LIMIT);

    const universeTotal: number | null = effectiveBatch.universeTotal;
    const sourcesUsed: string[] =
      effectiveBatch.sourcesUsed.length > 0 ? effectiveBatch.sourcesUsed : lastSources;
    const cycleError: string | null = batchFailureNote;
    const noFailures: boolean = failedTotal === 0 && errors.length === 0 && !cycleError;
    const full: boolean =
      !hasMore &&
      universeTotal !== null &&
      processedTotal >= universeTotal &&
      noFailures &&
      batchesCompleted > 0;
    const status: CoverageMeta['status'] = full ? 'FULL_COVERAGE' : 'PARTIAL';
    const note: string = full
      ? `Siklus selesai: ${processedTotal}/${universeTotal} saham diproses dalam ${batchesCompleted} batch tanpa kegagalan.`
      : !hasMore
        ? `Siklus selesai parsial: ${processedTotal}/${universeTotal ?? '?'} saham diproses dalam ${batchesCompleted} batch${cycleError ? `; ${cycleError}` : ''}. Bukan klaim seluruh BEI bila universe tidak lengkap.`
        : effectiveBatch.note ??
          `Batch ${batchesCompleted} selesai (${processedTotal}/${universeTotal ?? '?'} saham); siklus berlanjut.`;
    lastCoverage = {
      ...effectiveBatch,
      scope: full ? 'FULL_COVERAGE' : 'PARTIAL_BATCH',
      status,
      offset,
      limit: BATCH_LIMIT,
      batchRequested: effectiveBatch.batchRequested,
      batchProcessed: effectiveBatch.batchProcessed,
      batchFailed: effectiveBatch.batchFailed,
      universeTotal,
      processedTotal,
      failedTotal,
      batchesCompleted,
      nextOffset: hasMore ? nextOffset : offset + Math.max(effectiveBatch.batchProcessed, effectiveBatch.batchRequested),
      hasMore,
      isFinalBatch: !hasMore,
      fullCoverage: full,
      partial: !full,
      cycleComplete: !hasMore,
      error: cycleError,
      errorCode: cycleError ? effectiveBatch.errorCode ?? lastErrorCode ?? 'PARTIAL_BATCH' : null,
      note,
      sourcesUsed,
    };

    options.onProgress?.({ coverage: lastCoverage, meta: lastMeta, batchesCompleted });

    if (!hasMore) {
      cycleComplete = true;
      break;
    }
    offset = nextOffset;
  }

  if (!cycleComplete && !unavailable && !fatalError) {
    fatalError = `Batas maksimum ${MAX_BATCHES_PER_CYCLE} batch tercapai; siklus dihentikan.`;
    lastErrorCode = 'MAX_BATCHES';
    errors.push(fatalError);
    batchFailureNote = fatalError;
    if (lastCoverage) {
      lastCoverage = {
        ...lastCoverage,
        status: 'PARTIAL',
        partial: true,
        fullCoverage: false,
        cycleComplete: false,
        hasMore: true,
        isFinalBatch: false,
        error: fatalError,
        errorCode: lastErrorCode,
        note: fatalError,
      };
    }
  }

  return {
    backendReachable,
    httpStatus: lastHttpStatus,
    ok: cycleComplete && !unavailable && fatalError === null && errors.length === 0,
    unavailable,
    aborted: false,
    batchesCompleted,
    processedTotal,
    failedTotal,
    rowsRaw: flatRows,
    rawByPeriod,
    meta: lastMeta,
    coverage: lastCoverage,
    error: errors.length > 0 ? errors[0] : null,
  };
}

export function useSahamData() {
  // Get API base URL from environment or use same-origin
  const getApiBaseUrl = (): string => {
    // Try Vite environment variable first (injected at build time)
    const envUrl = (import.meta as any).env?.VITE_API_BASE_URL;
    if (envUrl) {
      return envUrl.trim();
    }
    // Production frontend (Vercel) talks to the deployed backend API
    if (typeof window !== 'undefined' && window.location.hostname.endsWith('.vercel.app')) {
      return 'https://saham-intelligence-nine.vercel.app';
    }
    // Local dev: same origin (vite proxy / local server)
    return '';
  };
  
  const [meta, setMeta] = useState<StatusMeta>({
    ...EMPTY_META,
    streamConnectionStatus: 'CONNECTING',
  });
  const [selectedPeriod, setSelectedPeriod] = useState<PredictionPeriod>('1D');
  const [candidates, setCandidates] = useState<CandidateRow[]>([]);
  const [rankingsByPeriod, setRankingsByPeriod] = useState<PeriodRankingsMap>(() =>
    createEmptyPeriodRankings()
  );
  const [statsByPeriod, setStatsByPeriod] = useState<PeriodStatsMap>(() =>
    createEmptyPeriodStatsMap()
  );
  const [unassignedRejected, setUnassignedRejected] = useState<number>(0);
  const [stats, setStats] = useState<SnapshotStats>({
    totalReceived: 0,
    verifiedCount: 0,
    rejectedCount: 0,
  });
  const [cellChanges, setCellChanges] = useState<CellChangeMap>({});
  const [rowChanges, setRowChanges] = useState<RowChangeMap>({});

  const metaRef = useRef<StatusMeta>(meta);
  const selectedPeriodRef = useRef<PredictionPeriod>(selectedPeriod);
  const candidatesRef = useRef<CandidateRow[]>(candidates);
  const rankingsByPeriodRef = useRef<PeriodRankingsMap>(rankingsByPeriod);
  const statsRef = useRef<SnapshotStats>(stats);
  const mountedRef = useRef<boolean>(true);
  const flashTimerRef = useRef<number | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const baseUrlRef = useRef<string>('');
  const pollingEnabledRef = useRef<boolean>(false);
  const sessionActiveRef = useRef<boolean>(false);
  const backendReachableRef = useRef<boolean>(false);
  const fetchedDetailsRef = useRef<Set<string>>(new Set());
  const cyclePromiseRef = useRef<Promise<boolean> | null>(null);

  useEffect(() => {
    selectedPeriodRef.current = selectedPeriod;
  }, [selectedPeriod]);

  const updateMeta = useCallback((updater: (prev: StatusMeta) => StatusMeta) => {
    const next = updater(metaRef.current);
    if (areMetaEqual(metaRef.current, next)) return;
    metaRef.current = next;
    if (mountedRef.current) setMeta(next);
  }, []);

  const clearFlashTimer = () => {
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = null;
    }
  };

  const clearPollTimer = () => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  const triggerDirectionalAnimation = useCallback(
    (nextCellChanges: CellChangeMap, nextRowChanges: RowChangeMap) => {
      if (Object.keys(nextCellChanges).length === 0 && Object.keys(nextRowChanges).length === 0) {
        return;
      }
      clearFlashTimer();
      if (!mountedRef.current) return;
      setCellChanges(nextCellChanges);
      setRowChanges(nextRowChanges);
      flashTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) {
          setCellChanges({});
          setRowChanges({});
        }
        flashTimerRef.current = null;
      }, ANIMATION_CLEAR_MS);
    },
    []
  );

  const setStatus = useCallback(
    (patch: RawStatusMeta) => {
      if (!patch || typeof patch !== 'object') return;
      updateMeta((prev) => normalizeMeta(prev, patch));
    },
    [updateMeta]
  );

  const markInvalidPayload = useCallback(
    (reason: string) => {
      updateMeta((prev) => ({
        ...prev,
        dataStatus: candidatesRef.current.length > 0 ? 'STALE' : 'UNAVAILABLE',
        dataSourceMode: candidatesRef.current.length > 0 ? 'STALE' : prev.dataSourceMode,
        lastError: reason,
      }));
    },
    [updateMeta]
  );

  const applySnapshot = useCallback(
    (rows: RawCandidateInput[]) => {
      if (!Array.isArray(rows)) {
        markInvalidPayload('Format daftar ranking bukan array.');
        return;
      }

      const result = normalizeSnapshotRows(rows);
      const nextStats: SnapshotStats = {
        totalReceived: result.totalReceived,
        verifiedCount: result.verifiedCount,
        rejectedCount: result.rejectedCount,
      };
      statsRef.current = nextStats;
      if (mountedRef.current) setStats(nextStats);

      const changed = !areCandidatesEqual(candidatesRef.current, result.rows);
      if (changed) {
        const { cellChanges: nextCells, rowChanges: nextRows } = computeDirectionalChanges(
          candidatesRef.current,
          result.rows
        );
        candidatesRef.current = result.rows;
        if (mountedRef.current) setCandidates(result.rows);
        triggerDirectionalAnimation(nextCells, nextRows);
      }
    },
    [markInvalidPayload, triggerDirectionalAnimation]
  );

  const applyPayload = useCallback(
    (payload: SnapshotPayload, eventId?: string) => {
      if (!payload || typeof payload !== 'object') {
        markInvalidPayload('Payload snapshot tidak valid.');
        return;
      }

      const record = payload as Record<string, unknown>;
      const incomingRev =
        parseRevision(record.revision) ??
        parseRevision(payload.meta?.ranking_revision) ??
        parseRevision(payload.meta?.revision) ??
        parseRevision(eventId);
      const incomingTs = getIncomingTimestampFields(payload);

      if (
        isIncomingSnapshotStale(metaRef.current, {
          revision: incomingRev,
          rankingUpdatedAt: incomingTs.rankingUpdatedAt,
          sourceTimestamp: incomingTs.sourceTimestamp,
          exportedAt: incomingTs.exportedAt,
        })
      ) {
        return;
      }

      const applyPeriodMap = (nextMap: PeriodRankingsMap, nextStatsMap: PeriodStatsMap, nextUnassigned: number) => {
        const activePeriod = selectedPeriodRef.current;
        const prevActive = rankingsByPeriodRef.current[activePeriod];
        const nextActive = nextMap[activePeriod];
        rankingsByPeriodRef.current = nextMap;
        if (mountedRef.current) {
          setRankingsByPeriod(nextMap);
          setStatsByPeriod(nextStatsMap);
          setUnassignedRejected(nextUnassigned);
        }
        if (!areCandidatesEqual(prevActive, nextActive)) {
          const { cellChanges: nextCells, rowChanges: nextRows } = computeDirectionalChanges(
            prevActive,
            nextActive
          );
          triggerDirectionalAnimation(nextCells, nextRows);
        }
      };

      const rows = extractCanonicalCandidates(payload);
      const byPeriod = extractRawRankingByPeriod(payload);
      if (rows === null && byPeriod === null) {
        // Allow meta-only updates cleanly; flag invalid only if neither meta nor ranking exists
        if (!payload.meta) {
          markInvalidPayload('Payload tidak memiliki array ranking maupun metadata status.');
          return;
        }
      } else {
        if (rows !== null) {
          applySnapshot(rows);
        }
        const periodRes = normalizePeriodRankings(payload, { fallbackFlatRows: rows });
        applyPeriodMap(
          periodRes.rankingsByPeriod,
          periodRes.statsByPeriod,
          periodRes.unassignedRejected
        );
      }

      const nextExportMeta =
        payload.export !== undefined ? normalizeExportMeta(payload.export) : metaRef.current.exportMeta;

      if (payload.meta) {
        updateMeta((prev) => {
          const merged = normalizeMeta(prev, {
            ...payload.meta,
            ...(incomingRev !== null ? { ranking_revision: incomingRev } : {}),
          });
          return {
            ...merged,
            exportMeta: nextExportMeta,
            dataSourceMode: merged.dataStatus === 'STALE' ? 'STALE' : merged.dataSourceMode,
          };
        });
      } else if (incomingRev !== null || payload.export !== undefined) {
        updateMeta((prev) => ({
          ...prev,
          ...(incomingRev !== null ? { revision: incomingRev } : {}),
          exportMeta: nextExportMeta,
        }));
      }
    },
    [applySnapshot, markInvalidPayload, updateMeta]
  );

  const loadSymbolDetail = useCallback(async (symbol: string) => {
    const upper = symbol.trim().toUpperCase();
    if (!upper || !backendReachableRef.current || fetchedDetailsRef.current.has(upper)) {
      return;
    }

    const findRow = (): CandidateRow | undefined => {
      const flat = candidatesRef.current.find((r) => r.ticker === upper);
      if (flat) return flat;
      for (const period of PERIOD_ORDER) {
        const found = (rankingsByPeriodRef.current[period] ?? []).find((r) => r.ticker === upper);
        if (found) return found;
      }
      return undefined;
    };

    const existing = findRow();
    if (existing?.reason) {
      fetchedDetailsRef.current.add(upper);
      return;
    }

    fetchedDetailsRef.current.add(upper);
    const controller = new AbortController();
    const res = await fetchJsonEndpoint(
      `${baseUrlRef.current}/api/ranking/${encodeURIComponent(upper)}`,
      controller.signal
    );
    if (!res.ok) return;

    const detail = extractSingleCandidate(res.data);
    if (!detail) return;

    const existingRow = findRow();
    if (!existingRow) return;

    // Validate detail strictly before merging; never inject unverified data
    const normalizedDetail = normalizeCandidate(detail, existingRow.rank);
    if (!normalizedDetail) return;

    const mergeRow = (row: CandidateRow): CandidateRow => {
      if (row.ticker !== upper) return row;
      return {
        ...row,
        reason: normalizedDetail.reason ?? row.reason,
        source: normalizedDetail.source ?? row.source,
        sourceTimestamp: normalizedDetail.sourceTimestamp ?? row.sourceTimestamp,
        fetchTimestamp: normalizedDetail.fetchTimestamp ?? row.fetchTimestamp,
      };
    };

    const nextRows = candidatesRef.current.map(mergeRow);
    const nextMap: PeriodRankingsMap = {
      '1D': (rankingsByPeriodRef.current['1D'] ?? []).map(mergeRow),
      '1W': (rankingsByPeriodRef.current['1W'] ?? []).map(mergeRow),
      '1M': (rankingsByPeriodRef.current['1M'] ?? []).map(mergeRow),
      '1Y': (rankingsByPeriodRef.current['1Y'] ?? []).map(mergeRow),
    };
    candidatesRef.current = nextRows;
    rankingsByPeriodRef.current = nextMap;
    if (mountedRef.current) {
      setCandidates(nextRows);
      setRankingsByPeriod(nextMap);
    }
  }, []);

  const reset = useCallback(() => {
    clearFlashTimer();
    fetchedDetailsRef.current.clear();
    const emptyMap = createEmptyPeriodRankings();
    const emptyStatsMap = createEmptyPeriodStatsMap();
    statsRef.current = { totalReceived: 0, verifiedCount: 0, rejectedCount: 0 };
    metaRef.current = { ...EMPTY_META };
    candidatesRef.current = [];
    rankingsByPeriodRef.current = emptyMap;
    if (mountedRef.current) {
      setCellChanges({});
      setRowChanges({});
      setStats(statsRef.current);
      setMeta({ ...EMPTY_META });
      setCandidates([]);
      setRankingsByPeriod(emptyMap);
      setStatsByPeriod(emptyStatsMap);
      setUnassignedRejected(0);
    }
  }, []);

  const disconnect = useCallback(() => {
    sessionActiveRef.current = false;
    pollingEnabledRef.current = false;
    clearPollTimer();
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    updateMeta((prev) => ({
      ...prev,
      streamConnectionStatus: 'DISCONNECTED',
    }));
  }, [updateMeta]);

  const applyCycleProgress = useCallback(
    (progress: CycleProgress) => {
      if (!mountedRef.current) return;
      updateMeta((prev) => {
        const next = normalizeMeta(prev, progress.meta ?? {});
        const mode: DataSourceMode =
          next.dataStatus === 'STALE'
            ? 'STALE'
            : next.dataStatus === 'UNAVAILABLE'
              ? 'UNAVAILABLE'
              : 'LIVE_API';
        return {
          ...next,
          coverage: progress.coverage,
          dataSourceMode: mode,
          endpointStatus: { ...next.endpointStatus, ranking: 'OK' },
          lastError: progress.coverage.error ?? null,
          streamConnectionStatus: 'CONNECTED',
        };
      });
    },
    [updateMeta]
  );

  const applyCycleResult = useCallback(
    (result: CycleResult) => {
      if (!mountedRef.current || result.aborted) return;

      updateMeta((prev) => {
        const next = normalizeMeta(prev, result.meta ?? {});
        const mode: DataSourceMode =
          next.dataStatus === 'STALE'
            ? 'STALE'
            : next.dataStatus === 'UNAVAILABLE'
              ? 'UNAVAILABLE'
              : 'LIVE_API';
        const reason =
          result.error ??
          result.coverage?.error ??
          (result.unavailable ? result.coverage?.note ?? next.lastError : null);
        return {
          ...next,
          coverage: result.coverage ?? next.coverage,
          dataSourceMode: mode,
          endpointStatus: { ...next.endpointStatus, ranking: result.ok ? 'OK' : 'ERROR' },
          lastError: reason,
          streamConnectionStatus:
            result.unavailable || (result.error !== null && result.batchesCompleted === 0)
              ? 'RECONNECTING'
              : 'CONNECTED',
        };
      });

      const mergedPayload: SnapshotPayload = {
        ranking: result.rowsRaw,
        ranking_by_period: result.rawByPeriod,
        meta: result.meta ?? undefined,
      };
      const normalized = normalizeSnapshotRows(result.rowsRaw);
      const periodResult = normalizePeriodRankings(mergedPayload, {
        isStaticExport: false,
        fallbackFlatRows: result.rowsRaw,
      });

      statsRef.current = {
        totalReceived: normalized.totalReceived,
        verifiedCount: normalized.verifiedCount,
        rejectedCount: normalized.rejectedCount,
      };
      if (mountedRef.current) setStats(statsRef.current);

      const activePeriod = selectedPeriodRef.current;
      const prevActive = rankingsByPeriodRef.current[activePeriod];
      const nextActive = periodResult.rankingsByPeriod[activePeriod];

      candidatesRef.current = normalized.rows;
      rankingsByPeriodRef.current = periodResult.rankingsByPeriod;
      if (mountedRef.current) {
        setCandidates(normalized.rows);
        setRankingsByPeriod(periodResult.rankingsByPeriod);
        setStatsByPeriod(periodResult.statsByPeriod);
        setUnassignedRejected(periodResult.unassignedRejected);
      }

      if (!areCandidatesEqual(prevActive, nextActive)) {
        const { cellChanges: nextCells, rowChanges: nextRows } = computeDirectionalChanges(
          prevActive,
          nextActive
        );
        triggerDirectionalAnimation(nextCells, nextRows);
      }
    },
    [triggerDirectionalAnimation, updateMeta]
  );

  const fetchSnapshot = useCallback(
    async (baseUrl: string): Promise<boolean> => {
      if (cyclePromiseRef.current) return cyclePromiseRef.current;

      const run = (async (): Promise<boolean> => {
        const controller = new AbortController();
        abortControllerRef.current = controller;

        const cycle = await runRankingCycle({
          baseUrl,
          signal: controller.signal,
          onProgress: (progress) => {
            if (!controller.signal.aborted) applyCycleProgress(progress);
          },
        });

        if (cycle.aborted || controller.signal.aborted || !mountedRef.current) {
          return false;
        }

        if (cycle.backendReachable) {
          backendReachableRef.current = true;
          applyCycleResult(cycle);
          return true;
        }

        // Backend tidak terjangkau (jaringan/HTML/404): coba status + fallback statis.
        const resolution = await resolveInitialSnapshot({
          baseUrl,
          signal: controller.signal,
          currentMeta: metaRef.current,
          currentRowCount: candidatesRef.current.length,
        });

        if (resolution.aborted || controller.signal.aborted || !mountedRef.current) {
          return false;
        }

        backendReachableRef.current = resolution.backendReachable;
        const pollable = resolution.backendReachable && resolution.shouldOpenStream;
        const streamStatus: StatusMeta['streamConnectionStatus'] = pollable
          ? resolution.meta.lastError && !resolution.hasRows && candidatesRef.current.length === 0
            ? 'RECONNECTING'
            : 'CONNECTED'
          : resolution.meta.streamConnectionStatus;
        updateMeta(() => ({ ...resolution.meta, streamConnectionStatus: streamStatus }));

        if (!resolution.skippedStale && resolution.hasRows) {
          statsRef.current = resolution.stats;
          if (mountedRef.current) setStats(resolution.stats);

          const activePeriod = selectedPeriodRef.current;
          const prevActive = rankingsByPeriodRef.current[activePeriod];
          const nextActive = resolution.rankingsByPeriod[activePeriod];

          candidatesRef.current = resolution.rows;
          rankingsByPeriodRef.current = resolution.rankingsByPeriod;

          if (mountedRef.current) {
            setCandidates(resolution.rows);
            setRankingsByPeriod(resolution.rankingsByPeriod);
            setStatsByPeriod(resolution.statsByPeriod);
            setUnassignedRejected(resolution.unassignedRejected);
          }

          if (!areCandidatesEqual(prevActive, nextActive)) {
            const { cellChanges: nextCells, rowChanges: nextRows } = computeDirectionalChanges(
              prevActive,
              nextActive
            );
            triggerDirectionalAnimation(nextCells, nextRows);
          }
        }

        return resolution.shouldOpenStream;
      })();

      cyclePromiseRef.current = run;
      try {
        return await run;
      } finally {
        if (cyclePromiseRef.current === run) cyclePromiseRef.current = null;
      }
    },
    [applyCycleProgress, applyCycleResult, triggerDirectionalAnimation, updateMeta]
  );

  const schedulePollRef = useRef<(baseUrl: string) => void>(() => {});

  useEffect(() => {
    schedulePollRef.current = (baseUrl: string) => {
      clearPollTimer();
      if (!mountedRef.current || !pollingEnabledRef.current) return;
      pollTimerRef.current = window.setTimeout(() => {
        pollTimerRef.current = null;
        if (!mountedRef.current || !pollingEnabledRef.current) return;
        // Halaman tidak aktif: hentikan siklus; visibilitychange akan memulai ulang saat aktif.
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        void fetchSnapshot(baseUrl).then((shouldPoll) => {
          if (!mountedRef.current || !pollingEnabledRef.current) return;
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
          if (shouldPoll) schedulePollRef.current(baseUrl);
          else pollingEnabledRef.current = false;
        });
      }, POLL_INTERVAL_MS);
    };
  }, [fetchSnapshot]);

  const connect = useCallback(
    async (customBaseUrl = '') => {
      clearPollTimer();
      pollingEnabledRef.current = true;
      sessionActiveRef.current = true;
      const normalizedBase = customBaseUrl.replace(/\/+$/, '');
      baseUrlRef.current = normalizedBase;

      // Siklus sebelumnya (mis. dihentikan saat tab tersembunyi) ditunggu selesai
      // agar tidak ada dua siklus/request bertumpuk.
      const previous = cyclePromiseRef.current;
      if (previous) {
        abortControllerRef.current?.abort();
        try {
          await previous;
        } catch {
          // diabaikan; siklus baru dimulai di bawah
        }
      }
      if (!mountedRef.current || !pollingEnabledRef.current) return;

      const shouldPoll = await fetchSnapshot(normalizedBase);
      if (!mountedRef.current || !pollingEnabledRef.current) return;

      if (!shouldPoll) {
        // Mode ekspor statis atau tidak tersedia: tidak ada polling berulang.
        pollingEnabledRef.current = false;
        return;
      }

      schedulePollRef.current(normalizedBase);
    },
    [fetchSnapshot]
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        clearPollTimer();
        if (abortControllerRef.current) {
          abortControllerRef.current.abort();
          abortControllerRef.current = null;
        }
        return;
      }
      if (sessionActiveRef.current && mountedRef.current) {
        void connect(baseUrlRef.current);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [connect]);

  useEffect(() => {
    mountedRef.current = true;
    // Initialize with API base URL from environment or use same-origin
    const initialUrl = getApiBaseUrl();
    baseUrlRef.current = initialUrl;
    window.SahamIntelligence = {
      setStatus,
      applySnapshot,
      update: applyPayload,
      connect: (baseUrl?: string) => {
        void connect(baseUrl ?? '');
      },
      disconnect,
      getState: () => ({
        meta: { ...metaRef.current },
        candidates: candidatesRef.current.map((row) => ({ ...row })),
        stats: { ...statsRef.current },
      }),
      reset,
    };

    void connect(initialUrl);

    return () => {
      mountedRef.current = false;
      sessionActiveRef.current = false;
      pollingEnabledRef.current = false;
      clearPollTimer();
      clearFlashTimer();
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
      delete window.SahamIntelligence;
    };
  }, [applyPayload, applySnapshot, connect, disconnect, reset, setStatus]);

  const activeRows = rankingsByPeriod[selectedPeriod];
  const activePeriodStats = statsByPeriod[selectedPeriod];
  const periodCounts = getPeriodCounts(rankingsByPeriod);

  const handleSelectPeriod = useCallback((period: PredictionPeriod) => {
    clearFlashTimer();
    setCellChanges({});
    setRowChanges({});
    setSelectedPeriod(period);
  }, []);

  return {
    meta,
    candidates,
    activeRows,
    activePeriodStats,
    rankingsByPeriod,
    statsByPeriod,
    periodCounts,
    selectedPeriod,
    setSelectedPeriod: handleSelectPeriod,
    unassignedRejected,
    stats,
    cellChanges,
    rowChanges,
    loadSymbolDetail,
  };
}
