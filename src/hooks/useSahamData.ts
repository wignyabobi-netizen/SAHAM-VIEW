import { useCallback, useEffect, useRef, useState } from 'react';
import {
  areCandidatesEqual,
  areMetaEqual,
  computeDirectionalChanges,
  EMPTY_META,
  normalizeMeta,
  normalizeSnapshotRows,
} from '../data/normalizers';
import type {
  CandidateRow,
  CellChangeMap,
  RawCandidateInput,
  RawStatusInput,
  RowChangeMap,
  SnapshotPayload,
  StatusMeta,
} from '../types/ranking';

async function fetchJsonIfAvailable<T>(url: string): Promise<T | null> {
  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (!response.ok) return null;
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.toLowerCase().includes('application/json')) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

function extractCandidates(payload: unknown): RawCandidateInput[] | null {
  if (Array.isArray(payload)) {
    return payload as RawCandidateInput[];
  }
  if (payload && typeof payload === 'object') {
    const record = payload as Record<string, unknown>;
    if (Array.isArray(record.candidates)) return record.candidates as RawCandidateInput[];
    if (Array.isArray(record.ranking)) return record.ranking as RawCandidateInput[];
    if (Array.isArray(record.items)) return record.items as RawCandidateInput[];
    if (Array.isArray(record.data)) return record.data as RawCandidateInput[];
  }
  return null;
}

function extractMeta(payload: unknown): RawStatusInput | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const record = payload as Record<string, unknown>;
  if (record.meta && typeof record.meta === 'object' && !Array.isArray(record.meta)) {
    return record.meta as RawStatusInput;
  }
  if (record.data && typeof record.data === 'object' && !Array.isArray(record.data)) {
    return record.data as RawStatusInput;
  }
  const hasStatusKey =
    'status' in record ||
    'runtime_status' in record ||
    'supervisor_status' in record ||
    'market' in record ||
    'market_status' in record ||
    'data_status' in record ||
    'last_update' in record ||
    'timestamp' in record ||
    'active_candidates' in record ||
    'data_source_status' in record ||
    'source' in record;
  return hasStatusKey ? (record as RawStatusInput) : null;
}

const ANIMATION_CLEAR_MS = 720;

export function useSahamData() {
  const [meta, setMeta] = useState<StatusMeta>({ ...EMPTY_META });
  const [candidates, setCandidates] = useState<CandidateRow[]>([]);
  const [cellChanges, setCellChanges] = useState<CellChangeMap>({});
  const [rowChanges, setRowChanges] = useState<RowChangeMap>({});

  const metaRef = useRef<StatusMeta>(meta);
  const candidatesRef = useRef<CandidateRow[]>(candidates);
  const flashTimerRef = useRef<number | null>(null);
  const eventSourceRef = useRef<EventSource | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const baseUrlRef = useRef<string>('');
  const manuallyDisconnectedRef = useRef<boolean>(false);
  const lastEventIdRef = useRef<string>('');
  const hasConnectedOnceRef = useRef<boolean>(false);

  useEffect(() => {
    metaRef.current = meta;
  }, [meta]);

  useEffect(() => {
    candidatesRef.current = candidates;
  }, [candidates]);

  const clearFlashTimer = () => {
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = null;
    }
  };

  const triggerDirectionalAnimation = useCallback(
    (nextCellChanges: CellChangeMap, nextRowChanges: RowChangeMap) => {
      if (Object.keys(nextCellChanges).length === 0 && Object.keys(nextRowChanges).length === 0) {
        return;
      }
      clearFlashTimer();
      setCellChanges(nextCellChanges);
      setRowChanges(nextRowChanges);
      flashTimerRef.current = window.setTimeout(() => {
        setCellChanges({});
        setRowChanges({});
        flashTimerRef.current = null;
      }, ANIMATION_CLEAR_MS);
    },
    []
  );

  const setStatus = useCallback((patch: RawStatusInput) => {
    if (!patch || typeof patch !== 'object') return;
    const nextMeta = normalizeMeta(metaRef.current, patch);
    if (areMetaEqual(metaRef.current, nextMeta)) return;
    metaRef.current = nextMeta;
    setMeta(nextMeta);
  }, []);

  const applySnapshot = useCallback(
    (rows: RawCandidateInput[]) => {
      if (!Array.isArray(rows)) return;
      const normalized = normalizeSnapshotRows(rows);
      const changed = !areCandidatesEqual(candidatesRef.current, normalized);

      if (changed) {
        const { cellChanges: nextCells, rowChanges: nextRows } = computeDirectionalChanges(
          candidatesRef.current,
          normalized
        );
        candidatesRef.current = normalized;
        setCandidates(normalized);
        triggerDirectionalAnimation(nextCells, nextRows);
      }

      if (metaRef.current.activeCandidates !== normalized.length) {
        const updatedMeta = { ...metaRef.current, activeCandidates: normalized.length };
        metaRef.current = updatedMeta;
        setMeta(updatedMeta);
      }
    },
    [triggerDirectionalAnimation]
  );

  const applyPayload = useCallback(
    (payload: SnapshotPayload) => {
      if (!payload || typeof payload !== 'object') return;
      const rows = extractCandidates(payload);
      if (rows) {
        applySnapshot(rows);
      }
      if (payload.meta) {
        setStatus(payload.meta);
      }
    },
    [applySnapshot, setStatus]
  );

  const reset = useCallback(() => {
    clearFlashTimer();
    lastEventIdRef.current = '';
    setCellChanges({});
    setRowChanges({});
    metaRef.current = { ...EMPTY_META };
    candidatesRef.current = [];
    setMeta({ ...EMPTY_META });
    setCandidates([]);
  }, []);

  const disconnect = useCallback(() => {
    manuallyDisconnectedRef.current = true;
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
  }, []);

  const fetchSnapshot = useCallback(
    async (baseUrl: string): Promise<boolean> => {
      const [rankingRes, systemRes, marketRes] = await Promise.all([
        fetchJsonIfAvailable<unknown>(`${baseUrl}/api/ranking`),
        fetchJsonIfAvailable<unknown>(`${baseUrl}/api/system/status`),
        fetchJsonIfAvailable<unknown>(`${baseUrl}/api/market/status`),
      ]);

      const backendDetected = rankingRes !== null || systemRes !== null || marketRes !== null;
      if (!backendDetected) return false;

      const sysMeta = extractMeta(systemRes);
      const mktMeta = extractMeta(marketRes);
      if (sysMeta) setStatus(sysMeta);
      if (mktMeta) setStatus(mktMeta);

      if (rankingRes !== null) {
        const rows = extractCandidates(rankingRes);
        if (rows) applySnapshot(rows);
        const embeddedMeta = extractMeta(rankingRes);
        if (embeddedMeta) {
          setStatus(embeddedMeta);
        }
      }

      return true;
    },
    [applySnapshot, setStatus]
  );

  const openStream = useCallback(
    (baseUrl: string) => {
      if (typeof EventSource === 'undefined' || manuallyDisconnectedRef.current) return;
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }

      const streamUrl = `${baseUrl}/api/ranking/stream`;
      const es = new EventSource(streamUrl);
      eventSourceRef.current = es;

      es.onopen = () => {
        if (hasConnectedOnceRef.current) {
          void fetchSnapshot(baseUrl);
        }
        hasConnectedOnceRef.current = true;
      };

      const handleMessage = (event: MessageEvent<string>) => {
        if (event.lastEventId) {
          if (event.lastEventId === lastEventIdRef.current) return;
          lastEventIdRef.current = event.lastEventId;
        }
        try {
          const parsed = JSON.parse(event.data) as unknown;
          if (Array.isArray(parsed)) {
            applySnapshot(parsed as RawCandidateInput[]);
          } else if (parsed && typeof parsed === 'object') {
            applyPayload(parsed as SnapshotPayload);
          }
        } catch {
          // Ignore malformed stream frames safely
        }
      };

      es.addEventListener('message', handleMessage);
      es.addEventListener('ranking', handleMessage);
      es.addEventListener('update', handleMessage);
      es.addEventListener('status', (event: MessageEvent<string>) => {
        if (event.lastEventId) {
          if (event.lastEventId === lastEventIdRef.current) return;
          lastEventIdRef.current = event.lastEventId;
        }
        try {
          const parsed = JSON.parse(event.data) as unknown;
          const statusPatch = extractMeta(parsed);
          if (statusPatch) setStatus(statusPatch);
        } catch {
          // Ignore malformed status frames safely
        }
      });

      es.onerror = () => {
        es.close();
        if (eventSourceRef.current === es) {
          eventSourceRef.current = null;
        }
        if (manuallyDisconnectedRef.current) return;

        setStatus({
          status: 'STOPPED',
          ...(metaRef.current.data === 'LIVE' ? { data: 'STALE' } : {}),
        });

        if (reconnectTimerRef.current === null) {
          reconnectTimerRef.current = window.setTimeout(() => {
            reconnectTimerRef.current = null;
            openStream(baseUrl);
          }, 5000);
        }
      };
    },
    [applyPayload, applySnapshot, fetchSnapshot, setStatus]
  );

  const connect = useCallback(
    async (customBaseUrl = '') => {
      const normalizedBase = customBaseUrl.replace(/\/+$/, '');
      baseUrlRef.current = normalizedBase;
      manuallyDisconnectedRef.current = false;

      const ok = await fetchSnapshot(normalizedBase);
      if (!ok) return;

      openStream(normalizedBase);
    },
    [fetchSnapshot, openStream]
  );

  useEffect(() => {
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
      }),
      reset,
    };

    void connect(baseUrlRef.current);

    return () => {
      disconnect();
      clearFlashTimer();
      delete window.SahamIntelligence;
    };
  }, [applyPayload, applySnapshot, connect, disconnect, reset, setStatus]);

  return {
    meta,
    candidates,
    cellChanges,
    rowChanges,
  };
}
