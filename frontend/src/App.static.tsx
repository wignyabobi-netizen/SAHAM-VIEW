import { RankingTable } from './components/RankingTable';
import { TerminalFooter } from './components/TerminalFooter';
import { TerminalHeader } from './components/TerminalHeader';
import { useStaticRankings } from './hooks/useStaticRankings';

export default function AppStatic() {
  const { meta, candidates, stats, error } = useStaticRankings();

  if (error) {
    return (
      <div className="min-h-dvh flex flex-col bg-background text-on-background p-sm sm:p-xl items-center justify-center">
        <div className="text-center">
          <h1 className="text-xl font-bold mb-4">Gagal Membaca Data Ranking</h1>
          <p className="text-muted">{error}</p>
          <p className="text-sm mt-2">File rankings.json tidak tersedia atau tidak valid.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh flex flex-col bg-background text-on-background p-sm sm:p-xl">
      <div className="w-full min-w-0 flex-1 border border-outline bg-surface flex flex-col">
        <TerminalHeader meta={meta} />
        <RankingTable
          rows={candidates}
          meta={meta}
          stats={stats}
          cellChanges={{}}
          rowChanges={{}}
          onExpandSymbol={() => {}}
        />
        <TerminalFooter meta={meta} stats={stats} />
      </div>
    </div>
  );
}