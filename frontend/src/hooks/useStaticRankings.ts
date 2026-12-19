import { useEffect, useState } from 'react';
import { normalizeSnapshotRows } from '../data/normalizers';
import type { CandidateRow, StatusMeta, RawCandidateInput, SnapshotStats } from '../types/ranking';

interface StaticData {
  meta: StatusMeta;
  candidates: CandidateRow[];
  stats: SnapshotStats;
  error: string | null;
}

const EMPTY_META: StatusMeta = {
  supervisorStatus: 'UNKNOWN',
  streamConnectionStatus: 'DISCONNECTED',
  marketStatus: 'UNKNOWN',
  dataStatus: 'UNAVAILABLE',
  rankingUpdatedAt: '—',
  sourceTimestamp: '—',
  backendActiveCandidates: null,
  dataSourceStatus: null,
  lastError: null,
  endpointStatus: {
    ranking: 'IDLE',
    system: 'IDLE',
    market: 'IDLE',
    health: 'IDLE',
  },
  revision: null,
};

export function useStaticRankings() {
  const [data, setData] = useState<StaticData>({
    meta: EMPTY_META,
    candidates: [],
    stats: { totalReceived: 0, verifiedCount: 0, rejectedCount: 0 },
    error: null,
  });

  useEffect(() => {
    let mounted = true;

    async function loadRankings() {
      try {
        const response = await fetch('/rankings.json', {
          cache: 'no-store',
        });

        if (!response.ok) {
          if (mounted) {
            setData(prev => ({
              ...prev,
              error: `HTTP ${response.status} saat memuat rankings.json`,
            }));
          }
          return;
        }

        const payload = await response.json() as unknown;
        const record = payload as Record<string, unknown>;

        // Support array format directly
        let rows: RawCandidateInput[] = [];
        if (Array.isArray(payload)) {
          rows = payload;
        } else if (record.ranking && Array.isArray(record.ranking)) {
          rows = record.ranking;
        } else {
          setData(prev => ({
            ...prev,
            error: 'Format data ranking tidak valid.',
          }));
          return;
        }

        const result = normalizeSnapshotRows(rows);
        
        if (!mounted) return;

        const timestamp = new Date().toISOString();
        const revision = record.revision as number | undefined;

        setData({
          meta: {
            ...EMPTY_META,
            supervisorStatus: 'IDLE',
            dataStatus: result.verifiedCount > 0 ? 'HISTORICAL' : 'UNAVAILABLE',
            rankingUpdatedAt: timestamp,
            sourceTimestamp: timestamp,
            dataSourceStatus: 'STATIC_FILE',
            revision: revision ?? null,
          },
          candidates: result.rows,
          stats: {
            totalReceived: result.totalReceived,
            verifiedCount: result.verifiedCount,
            rejectedCount: result.rejectedCount,
          },
          error: null,
        });
      } catch (err) {
        if (mounted) {
          setData(prev => ({
            ...prev,
            error: 'Gagal memparse rankings.json.',
          }));
        }
      }
    }

    void loadRankings();

    return () => {
      mounted = false;
    };
  }, []);

  return {
    meta: data.meta,
    candidates: data.candidates,
    stats: data.stats,
    error: data.error,
  };
}