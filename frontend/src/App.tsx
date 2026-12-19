import { RankingTable } from './components/RankingTable';
import { TerminalFooter } from './components/TerminalFooter';
import { TerminalHeader } from './components/TerminalHeader';
import { useStaticRankings } from './hooks/useStaticRankings';
import type { StatusMeta } from './types/ranking';

interface AppProps {
  apiBaseUrl?: string;
}

const EMPTY_META: StatusMeta = {
  supervisorStatus: 'IDLE',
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

export default function App({ apiBaseUrl = '' }: AppProps) {
  // Static mode for Vercel - fetches rankings.json directly
  const { meta, candidates, stats, error } = useStaticRankings();

  if (error) {
    return (
      <div className="min-h-dvh flex flex-col bg-background text-on-background p-sm sm:p-xl items-center justify-center">
        <div className="text-center max-w-md">
          <h1 className="text-xl font-bold mb-4">Gagal Membaca Data Ranking</h1>
          <p className="text-muted">{error}</p>
          <p className="text-sm mt-2">File rankings.json tidak tersedia atau tidak valid.</p>
        </div>
      </div>
    );
  }

  const displayMeta = meta ?? EMPTY_META;
  const displayCandidates = candidates ?? [];
  const displayStats = stats ?? { totalReceived: 0, verifiedCount: 0, rejectedCount: 0 };

  return (
    <div className="min-h-dvh flex flex-col bg-background text-on-background p-sm sm:p-xl">
      <div className="w-full min-w-0 flex-1 border border-outline bg-surface flex flex-col">
        <TerminalHeader meta={displayMeta} />
        <RankingTable
          rows={displayCandidates}
          meta={displayMeta}
          stats={displayStats}
          cellChanges={{}}
          rowChanges={{}}
          onExpandSymbol={() => {}}
        />
        <TerminalFooter meta={displayMeta} stats={displayStats} />
      </div>
    </div>
  );
}