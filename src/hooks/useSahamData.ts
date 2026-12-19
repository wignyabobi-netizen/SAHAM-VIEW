import { useCallback, useEffect, useRef, useState } from 'react';
import {
  areCandidatesEqual,
  areMetaEqual,
  computeDirectionalChanges,
  EMPTY_META,
  isIncomingSnapshotStale,
  normalizeCandidate,
  normalizeExportMeta,
  normalizeMeta,
  normalizeSnapshotRows,
  sanitizeStaticDataStatus,
  sanitizeStaticRows,
} from '../data/normalizers';
import {
  applyAnalysesToPeriodMap,
  doesAnalysisMatchCandidate,
  mergeAnalysisSafe,
  normalizeOpenCodeAnalysis,
} from '../data/opencodeAnalysis';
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
  DataSourceMode,
  EndpointHealth,
  EndpointStatusMap,
  OpenCodeAnalysis,
  PeriodRankingsMap,
  PeriodStatsMap,
  PredictionPeriod,
  RawCandidateInput,
  RawOpenCodeAnalysis,
  RawStatusMeta,
  RowChangeMap,
  SnapshotPayload,
  StatusMeta,
} from '../types/ranking';

const ANIMATION_CLEAR_MS = 720;
const INITIAL_RETRY_MS = 2000;
const MAX_RETRY_MS = 30000;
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
  try {
    const response = await fetchFn(url, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal,
    });
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        health: 'ERROR',
        data: null,
        error: `HTTP ${response.status} pada ${url}`,
      };
    }
    const contentType = response.headers?.get?.('content-type') || '';
    if (contentType && !contentType.toLowerCase().includes('json')) {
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
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { ok: false, status: null, health: 'IDLE', data: null, error: null };
    }
    return {
      ok: false,
      status: null,
      health: 'UNREACHABLE',
      data: null,
      error: `Tidak dapat menjangkau ${url}`,
    };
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
 * 1. Live API (/api/ranking, /api/system/status, /api/market/status, /health)
 * 2. Static export file (/rankings.json) — never labeled LIVE, never opens SSE
 * 3. Honest empty/unavailable state with explicit error message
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

  const [rankingRes, systemRes, marketRes, healthRes] = await Promise.all([
    fetchJsonEndpoint(`${baseUrl}/api/ranking`, options.signal, fetchFn),
    fetchJsonEndpoint(`${baseUrl}/api/system/status`, options.signal, fetchFn),
    fetchJsonEndpoint(`${baseUrl}/api/market/status`, options.signal, fetchFn),
    fetchJsonEndpoint(`${baseUrl}/health`, options.signal, fetchFn),
  ]);

  const endpointStatus: EndpointStatusMap = {
    ranking: rankingRes.health,
    system: systemRes.health,
    market: marketRes.health,
    health: healthRes.health,
  };

  const emptyPeriodRankings = createEmptyPeriodRankings();
  const emptyPeriodStats = createEmptyPeriodStatsMap();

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

  const anyApiReachable = rankingRes.ok || systemRes.ok || marketRes.ok || healthRes.ok;

  // Priority 1: Live API responded
  if (anyApiReachable) {
    let nextMeta: StatusMeta = {
      ...currentMeta,
      endpointStatus,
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
          endpointStatus,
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
      endpointStatus,
      rows: [],
      rankingsByPeriod: emptyPeriodRankings,
      statsByPeriod: emptyPeriodStats,
      unassignedRejected: 0,
      hasRows: false,
      stats: emptyStats,
      meta: nextMeta,
    };
  }

  // Priority 2: Fallback to static export /rankings.json
  const staticRes = await fetchJsonEndpoint(STATIC_EXPORT_PATH, options.signal, fetchFn);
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

  if (staticRes.ok) {
    if (!staticRes.data || typeof staticRes.data !== 'object' || Array.isArray(staticRes.data)) {
      const nextStatus = currentRowCount > 0 ? 'STALE' : 'UNAVAILABLE';
      return {
        sourceMode: nextStatus,
        backendReachable: false,
        shouldOpenStream: false,
        aborted: false,
        skippedStale: false,
        endpointStatus,
        rows: [],
        rankingsByPeriod: emptyPeriodRankings,
        statsByPeriod: emptyPeriodStats,
        unassignedRejected: 0,
        hasRows: false,
        stats: emptyStats,
        meta: {
          ...currentMeta,
          endpointStatus,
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
        endpointStatus,
        rows: [],
        rankingsByPeriod: emptyPeriodRankings,
        statsByPeriod: emptyPeriodStats,
        unassignedRejected: 0,
        hasRows: false,
        stats: emptyStats,
        meta: {
          ...currentMeta,
          endpointStatus,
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
        sourceMode: currentMeta.dataSourceMode,
        backendReachable: false,
        shouldOpenStream: false,
        aborted: false,
        skippedStale: true,
        endpointStatus,
        rows: [],
        rankingsByPeriod: emptyPeriodRankings,
        statsByPeriod: emptyPeriodStats,
        unassignedRejected: 0,
        hasRows: false,
        stats: emptyStats,
        meta: {
          ...currentMeta,
          endpointStatus,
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
      endpointStatus,
      streamConnectionStatus: 'DISCONNECTED',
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
      endpointStatus,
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

  return {
    sourceMode: fallbackStatus,
    backendReachable: false,
    shouldOpenStream: false,
    aborted: false,
    skippedStale: false,
    endpointStatus,
    rows: [],
    rankingsByPeriod: emptyPeriodRankings,
    statsByPeriod: emptyPeriodStats,
    unassignedRejected: 0,
    hasRows: false,
    stats: emptyStats,
    meta: {
      ...currentMeta,
      endpointStatus,
      streamConnectionStatus: 'OFFLINE',
      dataStatus: fallbackStatus,
      dataSourceMode: fallbackStatus,
      lastError: staticError,
    },
  };
}

export function useSahamData() {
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
  const retryTimerRef = useRef<number | null>(null);
  const retryDelayRef = useRef<number>(INITIAL_RETRY_MS);
  const eventSourceRef = useRef<EventSource | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const baseUrlRef = useRef<string>('');
  const manuallyDisconnectedRef = useRef<boolean>(false);
  const lastEventIdRef = useRef<string>('');
  const hasStreamOpenedOnceRef = useRef<boolean>(false);
  const backendReachableRef = useRef<boolean>(false);
  const fetchedDetailsRef = useRef<Set<string>>(new Set());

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

  const clearRetryTimer = () => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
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

  const isOlderRevision = useCallback((incomingRev: number | null): boolean => {
    if (incomingRev === null) return false;
    const currentRev = metaRef.current.revision;
    if (currentRev === null) return false;
    return incomingRev < currentRev;
  }, []);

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

      const mergePreservingNewerAnalyses = (
        prevMap: PeriodRankingsMap,
        nextMap: PeriodRankingsMap
      ): PeriodRankingsMap => {
        const merged: PeriodRankingsMap = { ...nextMap };
        for (const period of PERIOD_ORDER) {
          const prevRows = prevMap[period];
          if (prevRows.length === 0) continue;
          merged[period] = nextMap[period].map((row) => {
            const existing = prevRows.find((prev) =>
              prev.ticker === row.ticker &&
              prev.predictionPeriod === row.predictionPeriod &&
              (prev.predictionId === row.predictionId || (!prev.predictionId && !row.predictionId))
            );
            if (!existing?.openCodeAnalysis) return row;
            if (!doesAnalysisMatchCandidate(existing.openCodeAnalysis, row, false)) return row;
            const safe = mergeAnalysisSafe(existing.openCodeAnalysis, row.openCodeAnalysis);
            return safe === row.openCodeAnalysis ? row : { ...row, openCodeAnalysis: safe };
          });
        }
        return merged;
      };

      const applyPeriodMap = (nextMap: PeriodRankingsMap, nextStatsMap: PeriodStatsMap, nextUnassigned: number) => {
        const activePeriod = selectedPeriodRef.current;
        const prevActive = rankingsByPeriodRef.current[activePeriod];
        const mergedMap = mergePreservingNewerAnalyses(rankingsByPeriodRef.current, nextMap);
        const nextActive = mergedMap[activePeriod];
        rankingsByPeriodRef.current = mergedMap;
        if (mountedRef.current) {
          setRankingsByPeriod(mergedMap);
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

  const applyAnalysis = useCallback((input: RawOpenCodeAnalysis | RawOpenCodeAnalysis[]) => {
    const rawList = Array.isArray(input) ? input : [input];
    const normalized: OpenCodeAnalysis[] = [];
    for (const entry of rawList) {
      const parsed = normalizeOpenCodeAnalysis(entry);
      if (parsed) normalized.push(parsed);
    }
    if (normalized.length === 0) return;

    const updatedMap = applyAnalysesToPeriodMap(rankingsByPeriodRef.current, normalized);
    if (updatedMap === rankingsByPeriodRef.current) return;

    rankingsByPeriodRef.current = updatedMap;
    if (mountedRef.current) {
      setRankingsByPeriod(updatedMap);
    }
  }, []);

  const loadSymbolDetail = useCallback(async (symbol: string) => {
    const upper = symbol.trim().toUpperCase();
    if (!upper || !backendReachableRef.current || fetchedDetailsRef.current.has(upper)) {
      return;
    }

    const existing = candidatesRef.current.find((r) => r.ticker === upper);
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

    const currentRows = candidatesRef.current;
    const idx = currentRows.findIndex((r) => r.ticker === upper);
    if (idx < 0) return;

    // Validate detail strictly before merging; never inject unverified data
    const normalizedDetail = normalizeCandidate(detail, currentRows[idx].rank);
    if (!normalizedDetail) return;

    const merged: CandidateRow = {
      ...currentRows[idx],
      reason: normalizedDetail.reason ?? currentRows[idx].reason,
      source: normalizedDetail.source ?? currentRows[idx].source,
      sourceTimestamp: normalizedDetail.sourceTimestamp ?? currentRows[idx].sourceTimestamp,
      fetchTimestamp: normalizedDetail.fetchTimestamp ?? currentRows[idx].fetchTimestamp,
    };

    const nextRows = currentRows.map((row, i) => (i === idx ? merged : row));
    candidatesRef.current = nextRows;
    if (mountedRef.current) setCandidates(nextRows);
  }, []);

  const reset = useCallback(() => {
    clearFlashTimer();
    lastEventIdRef.current = '';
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

  const closeEventSource = useCallback(() => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
  }, []);

  const disconnect = useCallback(() => {
    manuallyDisconnectedRef.current = true;
    clearRetryTimer();
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    closeEventSource();
    updateMeta((prev) => ({
      ...prev,
      streamConnectionStatus: 'DISCONNECTED',
    }));
  }, [closeEventSource, updateMeta]);

  const fetchSnapshot = useCallback(
    async (baseUrl: string): Promise<boolean> => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      const controller = new AbortController();
      abortControllerRef.current = controller;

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
      updateMeta(() => resolution.meta);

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
    },
    [triggerDirectionalAnimation, updateMeta]
  );

  const scheduleReconnectRef = useRef<(baseUrl: string) => void>(() => {});

  const openStream = useCallback(
    (baseUrl: string) => {
      if (typeof EventSource === 'undefined' || manuallyDisconnectedRef.current || !mountedRef.current) {
        return;
      }
      if (eventSourceRef.current) {
        return;
      }

      updateMeta((prev) => ({
        ...prev,
        streamConnectionStatus: hasStreamOpenedOnceRef.current ? 'RECONNECTING' : 'CONNECTING',
      }));

      const streamUrl = `${baseUrl}/api/ranking/stream`;
      const es = new EventSource(streamUrl);
      eventSourceRef.current = es;

      const handleOpen = () => {
        if (!mountedRef.current || eventSourceRef.current !== es) return;
        retryDelayRef.current = INITIAL_RETRY_MS;
        updateMeta((prev) => ({
          ...prev,
          streamConnectionStatus: 'CONNECTED',
        }));
        if (hasStreamOpenedOnceRef.current) {
          // Resync full snapshot after reconnect to avoid gaps or stale state
          void fetchSnapshot(baseUrl);
        }
        hasStreamOpenedOnceRef.current = true;
      };

      const handleRankingEvent = (event: Event) => {
        const msg = event as MessageEvent<string>;
        if (msg.lastEventId) {
          if (msg.lastEventId === lastEventIdRef.current) return;
          lastEventIdRef.current = msg.lastEventId;
        }
        try {
          const parsed = JSON.parse(msg.data) as unknown;
          if (Array.isArray(parsed)) {
            const incomingRev = parseRevision(msg.lastEventId);
            if (!isOlderRevision(incomingRev)) {
              applySnapshot(parsed as RawCandidateInput[]);
              if (incomingRev !== null) {
                updateMeta((prev) => ({ ...prev, revision: incomingRev }));
              }
            }
          } else if (parsed && typeof parsed === 'object') {
            applyPayload(parsed as SnapshotPayload, msg.lastEventId);
          } else {
            markInvalidPayload('Frame SSE tidak berbentuk objek atau array JSON.');
          }
        } catch {
          markInvalidPayload('Frame SSE gagal diparse sebagai JSON.');
        }
      };

      const handleStatusEvent = (event: Event) => {
        const msg = event as MessageEvent<string>;
        if (msg.lastEventId) {
          if (msg.lastEventId === lastEventIdRef.current) return;
          lastEventIdRef.current = msg.lastEventId;
        }
        try {
          const parsed = JSON.parse(msg.data) as unknown;
          const statusPatch = extractMeta(parsed);
          if (statusPatch) setStatus(statusPatch);
        } catch {
          markInvalidPayload('Frame status SSE gagal diparse sebagai JSON.');
        }
      };

      const handleError = () => {
        if (!mountedRef.current || eventSourceRef.current !== es) return;

        // Never alter supervisorStatus on SSE interruption!
        // Only downgrade LIVE_VERIFIED -> STALE when stream loses connection.
        updateMeta((prev) => ({
          ...prev,
          dataStatus: prev.dataStatus === 'LIVE_VERIFIED' ? 'STALE' : prev.dataStatus,
          dataSourceMode:
            prev.dataStatus === 'LIVE_VERIFIED' || prev.dataSourceMode === 'LIVE_API'
              ? 'STALE'
              : prev.dataSourceMode,
          streamConnectionStatus:
            es.readyState === EventSource.CLOSED ? 'DISCONNECTED' : 'RECONNECTING',
        }));

        // Let native EventSource auto-reconnect when readyState === CONNECTING.
        // Only intervene when the browser permanently closed the stream.
        if (es.readyState === EventSource.CLOSED) {
          es.removeEventListener('open', handleOpen);
          es.removeEventListener('message', handleRankingEvent);
          es.removeEventListener('ranking', handleRankingEvent);
          es.removeEventListener('update', handleRankingEvent);
          es.removeEventListener('status', handleStatusEvent);
          es.removeEventListener('error', handleError);
          eventSourceRef.current = null;
          scheduleReconnectRef.current(baseUrl);
        }
      };

      const handleAnalysisEvent = (event: Event) => {
        const msg = event as MessageEvent<string>;
        if (msg.lastEventId) {
          if (msg.lastEventId === lastEventIdRef.current) return;
          lastEventIdRef.current = msg.lastEventId;
        }
        try {
          const parsed = JSON.parse(msg.data) as unknown;
          if (Array.isArray(parsed)) {
            applyAnalysis(parsed as RawOpenCodeAnalysis[]);
          } else if (parsed && typeof parsed === 'object') {
            applyAnalysis(parsed as RawOpenCodeAnalysis);
          }
        } catch {
          markInvalidPayload('Frame analisis OpenCode SSE gagal diparse sebagai JSON.');
        }
      };

      es.addEventListener('open', handleOpen);
      es.addEventListener('message', handleRankingEvent);
      es.addEventListener('ranking', handleRankingEvent);
      es.addEventListener('update', handleRankingEvent);
      es.addEventListener('status', handleStatusEvent);
      es.addEventListener('analysis', handleAnalysisEvent);
      es.addEventListener('error', handleError);
    },
    [applyAnalysis, applyPayload, applySnapshot, fetchSnapshot, isOlderRevision, markInvalidPayload, setStatus, updateMeta]
  );

  const connect = useCallback(
    async (customBaseUrl = '') => {
      clearRetryTimer();
      const normalizedBase = customBaseUrl.replace(/\/+$/, '');
      baseUrlRef.current = normalizedBase;
      manuallyDisconnectedRef.current = false;

      const shouldOpenStream = await fetchSnapshot(normalizedBase);
      if (manuallyDisconnectedRef.current || !mountedRef.current) return;

      if (!shouldOpenStream) {
        // Static export or unavailable mode: never open SSE or spin retry loop
        closeEventSource();
        return;
      }

      retryDelayRef.current = INITIAL_RETRY_MS;
      openStream(normalizedBase);
    },
    [closeEventSource, fetchSnapshot, openStream]
  );

  useEffect(() => {
    scheduleReconnectRef.current = (baseUrl: string) => {
      if (manuallyDisconnectedRef.current || !mountedRef.current) return;
      clearRetryTimer();
      const delay = retryDelayRef.current;
      retryDelayRef.current = Math.min(delay * 2, MAX_RETRY_MS);
      retryTimerRef.current = window.setTimeout(() => {
        retryTimerRef.current = null;
        void connect(baseUrl);
      }, delay);
    };
  }, [connect]);

  useEffect(() => {
    mountedRef.current = true;
    window.SahamIntelligence = {
      setStatus,
      applySnapshot,
      applyAnalysis,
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

    void connect(baseUrlRef.current);

    return () => {
      mountedRef.current = false;
      manuallyDisconnectedRef.current = true;
      clearRetryTimer();
      clearFlashTimer();
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
      closeEventSource();
      delete window.SahamIntelligence;
    };
  }, [applyAnalysis, applyPayload, applySnapshot, closeEventSource, connect, disconnect, reset, setStatus]);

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
