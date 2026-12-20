import { Fragment, useState } from 'react';
import { PERIOD_LABELS, PERIOD_ORDER } from '../data/periods';
import type {
  CandidateRow,
  CellChangeMap,
  ChangeDirection,
  PeriodRankingStats,
  PredictionPeriod,
  RowChangeMap,
  StatusMeta,
} from '../types/ranking';

const COLUMN_COUNT = 8;

interface RankingTableProps {
  rows: CandidateRow[];
  selectedPeriod: PredictionPeriod;
  onSelectPeriod: (period: PredictionPeriod) => void;
  periodCounts: Record<PredictionPeriod, number>;
  meta: StatusMeta;
  periodStats: PeriodRankingStats;
  cellChanges: CellChangeMap;
  rowChanges: RowChangeMap;
  onExpandSymbol: (symbol: string) => void;
}

function getRowAnimClass(dir?: 'up' | 'down' | 'new'): string {
  if (dir === 'up') return 'row-anim-up';
  if (dir === 'down') return 'row-anim-down';
  if (dir === 'new') return 'row-anim-new';
  return '';
}

function getCellAnimClass(dir?: ChangeDirection): string {
  if (dir === 'up') return 'cell-anim-up';
  if (dir === 'down') return 'cell-anim-down';
  if (dir === 'new') return 'cell-anim-new';
  if (dir === 'neutral') return 'cell-anim-neutral';
  return '';
}

export function getEmptyStateMessage(
  meta: StatusMeta,
  period: PredictionPeriod,
  periodStats: PeriodRankingStats
): string {
  const periodLabel = PERIOD_LABELS[period].toUpperCase();
  if (meta.streamConnectionStatus === 'CONNECTING') {
    return 'MEMUAT DATA SAHAM-INTELLIGENCE...';
  }
  const coverage = meta.coverage;
  if (coverage) {
    const reason = coverage.error ?? meta.lastError ?? (coverage.partial ? coverage.note : null);
    if (coverage.status === 'UNAVAILABLE') {
      return reason
        ? `DATA TIDAK TERSEDIA (UNAVAILABLE): ${reason.toUpperCase()}`
        : 'DATA TIDAK TERSEDIA (UNAVAILABLE)';
    }
    if (coverage.status === 'PARTIAL' && reason) {
      return `CAKUPAN PARSIAL (PARTIAL): ${reason.toUpperCase()}`;
    }
    if (coverage.status === 'EMPTY') {
      return reason ? `DATA KOSONG (EMPTY): ${reason.toUpperCase()}` : `TIDAK ADA KANDIDAT UNTUK PERIODE ${periodLabel}`;
    }
    if (coverage.status === 'ERROR') {
      return reason ? `ERROR DATA: ${reason.toUpperCase()}` : 'ERROR DATA SAHAM-INTELLIGENCE';
    }
  }
  if (periodStats.totalReceived > 0 && periodStats.eligibleCount === 0) {
    return `TIDAK ADA KANDIDAT MEMENUHI SYARAT UNTUK PERIODE ${periodLabel}`;
  }
  if (meta.exportMeta?.note && meta.exportMeta.status === 'EMPTY') {
    return meta.exportMeta.note.toUpperCase();
  }
  if (meta.lastError) {
    return meta.lastError.toUpperCase();
  }
  if (meta.streamConnectionStatus === 'OFFLINE') {
    return 'DATA BELUM TERSEDIA';
  }
  return `BELUM ADA KANDIDAT UNTUK PERIODE ${periodLabel}`;
}

export function RankingTable({
  rows,
  selectedPeriod,
  onSelectPeriod,
  periodCounts,
  meta,
  periodStats,
  cellChanges,
  rowChanges,
  onExpandSymbol,
}: RankingTableProps) {
  const [expandedTicker, setExpandedTicker] = useState<string | null>(null);

  const handlePeriodChange = (period: PredictionPeriod) => {
    if (period === selectedPeriod) return;
    setExpandedTicker(null);
    onSelectPeriod(period);
  };

  const toggleRow = (ticker: string) => {
    setExpandedTicker((prev) => {
      const next = prev === ticker ? null : ticker;
      if (next) {
        onExpandSymbol(next);
      }
      return next;
    });
  };

  const activePeriodLabel = PERIOD_LABELS[selectedPeriod];

  return (
    <main className="flex-1 w-full min-w-0 bg-surface flex flex-col">
      <nav
        aria-label="Pemilih periode prediksi"
        className="border-b border-outline bg-surface-container-low px-sm sm:px-lg overflow-x-auto"
      >
        <div role="tablist" className="flex items-stretch gap-xs sm:gap-sm min-w-max">
          {PERIOD_ORDER.map((period) => {
            const isActive = period === selectedPeriod;
            const count = periodCounts[period];
            return (
              <button
                key={period}
                type="button"
                role="tab"
                id={`tab-period-${period}`}
                aria-selected={isActive}
                aria-controls="ranking-tabpanel"
                onClick={() => handlePeriodChange(period)}
                className={`px-md py-sm font-label text-label-sm uppercase tracking-wider whitespace-nowrap border-b-2 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary cursor-pointer ${
                  isActive
                    ? 'border-primary text-primary bg-surface-container'
                    : 'border-transparent text-on-surface-variant hover:text-on-surface hover:bg-surface-container/50'
                }`}
              >
                <span>{PERIOD_LABELS[period]}</span>
                <span
                  className={`ml-xs font-mono text-mono-sm tabular-nums ${
                    isActive ? 'text-on-surface' : 'text-muted'
                  }`}
                >
                  ({count})
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      <div
        id="ranking-tabpanel"
        role="tabpanel"
        aria-labelledby={`tab-period-${selectedPeriod}`}
        className="w-full table-scroll flex-1"
      >
        <table className="w-full border-collapse text-left">
          <thead className="sticky top-0 z-10 bg-surface-container-low border-b border-outline">
            <tr>
              <th
                scope="col"
                className="sticky left-0 z-20 bg-surface-container-low py-sm px-sm sm:px-md font-label text-label-sm text-on-surface-variant uppercase whitespace-nowrap border-r border-outline-variant sm:border-r-0"
              >
                Nama saham
              </th>
              <th
                scope="col"
                className="py-sm px-sm sm:px-md font-label text-label-sm text-on-surface-variant uppercase whitespace-nowrap"
              >
                Prediksi
              </th>
              <th
                scope="col"
                className="py-sm px-sm sm:px-md font-label text-label-sm text-on-surface-variant uppercase text-right whitespace-nowrap"
              >
                Harga beli
              </th>
              <th
                scope="col"
                className="py-sm px-sm sm:px-md font-label text-label-sm text-on-surface-variant uppercase text-right whitespace-nowrap"
              >
                Harga jual
              </th>
              <th
                scope="col"
                className="py-sm px-sm sm:px-md font-label text-label-sm text-on-surface-variant uppercase text-right whitespace-nowrap"
              >
                Skor kandidat
              </th>
              <th
                scope="col"
                className="py-sm px-sm sm:px-md font-label text-label-sm text-on-surface-variant uppercase whitespace-nowrap"
              >
                Kekuatan bukti
              </th>
              <th
                scope="col"
                className="py-sm px-sm sm:px-md font-label text-label-sm text-on-surface-variant uppercase whitespace-nowrap"
              >
                Status kandidat
              </th>
              <th
                scope="col"
                className="py-sm px-sm sm:px-md font-label text-label-sm text-on-surface-variant uppercase text-right whitespace-nowrap"
              >
                Keakuratan
              </th>
            </tr>
          </thead>
          <tbody id="ranking-tbody" className="divide-y divide-outline-variant">
            {rows.length === 0 ? (
              <tr className="bg-surface">
                <td
                  colSpan={COLUMN_COUNT}
                  data-empty-state="true"
                  className="py-xl px-md text-center font-mono text-mono-sm text-on-surface-variant uppercase"
                >
                  {getEmptyStateMessage(meta, selectedPeriod, periodStats)}
                </td>
              </tr>
            ) : (
              rows.map((item, idx) => {
                const isRemoved = item.trend === 'REMOVED';
                const isTop = idx === 0 && !isRemoved;
                const isExpanded = expandedTicker === item.ticker;
                const rowDir = rowChanges[item.ticker];
                const rowAnim = getRowAnimClass(rowDir);
                const rowBg = isExpanded
                  ? 'bg-surface-container'
                  : isRemoved
                    ? 'bg-background'
                    : isTop
                      ? 'bg-surface-container-low'
                      : 'bg-surface';
                const tickerClass = isRemoved
                  ? 'text-on-surface-variant line-through'
                  : isTop
                    ? 'text-primary'
                    : 'text-on-surface';

                const changes = cellChanges[item.ticker];
                const periodLabel = item.predictionPeriod
                  ? PERIOD_LABELS[item.predictionPeriod]
                  : activePeriodLabel;
                const accuracyDisplay = item.accuracyMeasured
                  ? item.accuracy
                  : 'DATA BELUM MENCUKUPI';

                return (
                  <Fragment key={`${selectedPeriod}-${item.ticker}`}>
                    <tr
                      data-ticker={item.ticker}
                      data-period={item.predictionPeriod ?? selectedPeriod}
                      data-prediction-id={item.predictionId ?? undefined}
                      data-change={rowDir || undefined}
                      aria-expanded={isExpanded}
                      tabIndex={0}
                      onClick={() => toggleRow(item.ticker)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          toggleRow(item.ticker);
                        }
                      }}
                      className={`${rowBg} ${
                        isRemoved ? 'text-on-surface-variant' : ''
                      } cursor-pointer select-none align-top focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary hover:bg-surface-container ${rowAnim}`}
                    >
                      <td
                        data-col="ticker"
                        className={`sticky left-0 z-10 ${rowBg} py-sm px-sm sm:px-md font-mono text-mono-md whitespace-nowrap border-r border-outline-variant sm:border-r-0 ${getCellAnimClass(
                          changes?.ticker
                        )}`}
                      >
                        <div className="flex flex-col leading-tight">
                          <span className={tickerClass}>{item.ticker}</span>
                          {item.companyName ? (
                            <span className="font-body text-body-sm text-on-surface-variant max-w-44 truncate">
                              {item.companyName}
                            </span>
                          ) : null}
                        </div>
                      </td>

                      <td
                        data-col="prediction"
                        className="py-sm px-sm sm:px-md font-mono text-mono-sm text-on-surface uppercase whitespace-nowrap"
                      >
                        {periodLabel}
                      </td>

                      <td
                        data-col="buyPrice"
                        className={`py-sm px-sm sm:px-md font-mono text-mono-md text-right text-on-surface tabular-nums whitespace-nowrap ${getCellAnimClass(
                          changes?.buyPrice
                        )}`}
                      >
                        {item.buyPrice || '—'}
                      </td>

                      <td
                        data-col="sellPrice"
                        className={`py-sm px-sm sm:px-md font-mono text-mono-md text-right text-on-surface tabular-nums whitespace-nowrap ${getCellAnimClass(
                          changes?.sellPrice
                        )}`}
                      >
                        {item.sellPrice || '—'}
                      </td>

                      <td
                        data-col="score"
                        className="py-sm px-sm sm:px-md font-mono text-mono-md text-right text-on-surface tabular-nums whitespace-nowrap"
                      >
                        {item.scoreFormatted}
                      </td>

                      <td
                        data-col="evidenceStrength"
                        className="py-sm px-sm sm:px-md font-mono text-mono-sm text-on-surface-variant uppercase whitespace-nowrap"
                      >
                        {item.evidenceStrength || '—'}
                      </td>

                      <td
                        data-col="candidateStatus"
                        className="py-sm px-sm sm:px-md font-mono text-mono-sm text-on-surface-variant uppercase whitespace-nowrap"
                      >
                        {item.candidateStatus || '—'}
                      </td>

                      <td
                        data-col="accuracy"
                        className={`py-sm px-sm sm:px-md font-mono text-mono-sm text-right tabular-nums whitespace-nowrap ${
                          item.accuracyMeasured ? 'text-on-surface' : 'text-on-surface-variant'
                        } ${getCellAnimClass(changes?.accuracy)}`}
                      >
                        {accuracyDisplay}
                      </td>
                    </tr>

                    {isExpanded && (
                      <tr
                        data-detail-for={item.ticker}
                        className="bg-surface-container-low"
                      >
                        <td
                          colSpan={COLUMN_COUNT}
                          data-col="detail"
                          className="py-md px-sm sm:px-md"
                        >
                          <div className="detail-panel-enter space-y-sm max-w-4xl">
                            {item.reason ? (
                              <p className="font-body text-body-sm text-on-surface leading-relaxed whitespace-pre-wrap break-words">
                                {item.reason}
                              </p>
                            ) : null}

                            <div className={`font-mono text-mono-sm text-on-surface-variant tabular-nums ${item.reason ? 'border-t border-outline-variant pt-sm' : ''}`}>
                              SUMBER: {item.source} · DATA: {item.dataStatus} · WAKTU PREDIKSI:{' '}
                              {item.predictionTimestamp || item.sourceTimestamp}
                              {item.predictionId ? ` · ID: ${item.predictionId}` : ''}
                              {item.accuracyMeasured && item.accuracyEvidence.accuracyValidationId
                                ? ` · VAL: ${item.accuracyEvidence.accuracyValidationId}`
                                : ''}
                            </div>

                            <div className="font-body text-body-sm text-muted">
                              Target harga merupakan estimasi model untuk periode {periodLabel}; bukan hasil yang dijamin.
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </main>
  );
}
