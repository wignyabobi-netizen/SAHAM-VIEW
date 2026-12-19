import { RankingTable } from './components/RankingTable';
import { TerminalFooter } from './components/TerminalFooter';
import { TerminalHeader } from './components/TerminalHeader';
import { useSahamData } from './hooks/useSahamData';

export default function App() {
  const { meta, candidates, stats, cellChanges, rowChanges, loadSymbolDetail } = useSahamData();

  return (
    <div className="min-h-dvh flex flex-col bg-background text-on-background p-sm sm:p-xl">
      <div className="w-full min-w-0 flex-1 border border-outline bg-surface flex flex-col">
        <TerminalHeader meta={meta} />
        <RankingTable
          rows={candidates}
          meta={meta}
          stats={stats}
          cellChanges={cellChanges}
          rowChanges={rowChanges}
          onExpandSymbol={(symbol) => {
            void loadSymbolDetail(symbol);
          }}
        />
        <TerminalFooter meta={meta} stats={stats} />
      </div>
    </div>
  );
}
