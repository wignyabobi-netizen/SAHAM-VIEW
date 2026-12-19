import { RankingTable } from './components/RankingTable';
import { TerminalFooter } from './components/TerminalFooter';
import { TerminalHeader } from './components/TerminalHeader';
import { useSahamData } from './hooks/useSahamData';

export default function App() {
  const { meta, candidates, cellChanges, rowChanges } = useSahamData();

  return (
    <div className="min-h-dvh flex flex-col bg-background text-on-background p-sm sm:p-xl">
      <div className="w-full min-w-0 flex-1 border border-outline bg-surface flex flex-col">
        <TerminalHeader meta={meta} />
        <RankingTable
          rows={candidates}
          cellChanges={cellChanges}
          rowChanges={rowChanges}
        />
        <TerminalFooter meta={meta} candidateCount={candidates.length} />
      </div>
    </div>
  );
}
