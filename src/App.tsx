import { RankingTable } from './components/RankingTable';
import { TerminalFooter } from './components/TerminalFooter';
import { TerminalHeader } from './components/TerminalHeader';
import { useSahamData } from './hooks/useSahamData';

export default function App() {
  const {
    meta,
    activeRows,
    activePeriodStats,
    periodCounts,
    selectedPeriod,
    setSelectedPeriod,
    unassignedRejected,
    cellChanges,
    rowChanges,
    loadSymbolDetail,
  } = useSahamData();

  return (
    <div className="min-h-dvh flex flex-col bg-background text-on-background p-sm sm:p-xl">
      <div className="w-full min-w-0 flex-1 border border-outline bg-surface flex flex-col">
        <TerminalHeader meta={meta} />
        <RankingTable
          rows={activeRows}
          selectedPeriod={selectedPeriod}
          onSelectPeriod={setSelectedPeriod}
          periodCounts={periodCounts}
          meta={meta}
          periodStats={activePeriodStats}
          cellChanges={cellChanges}
          rowChanges={rowChanges}
          onExpandSymbol={(symbol) => {
            void loadSymbolDetail(symbol);
          }}
        />
        <TerminalFooter
          meta={meta}
          selectedPeriod={selectedPeriod}
          periodStats={activePeriodStats}
          unassignedRejected={unassignedRejected}
        />
      </div>
    </div>
  );
}
