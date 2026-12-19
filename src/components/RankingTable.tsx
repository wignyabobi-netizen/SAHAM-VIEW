import { Fragment, useState } from 'react';
import type { SnapshotStats } from '../hooks/useSahamData';
import type {
  CandidateRow,
  CellChangeMap,
  ChangeDirection,
  RowChangeMap,
  StatusMeta,
  TrendStatus,
} from '../types/ranking';

interface RankingTableProps {
  rows: CandidateRow[];
  meta: StatusMeta;
  stats: SnapshotStats;
  cellChanges: CellChangeMap;
  rowChanges: RowChangeMap;
  onExpandSymbol: (symbol: string) => void;
}

function renderTrendIndicator(trend: TrendStatus) {
  switch (trend) {
    case 'NAIK':
      return (
        <span className="text-status-up trend-arrow-up" aria-label="NAIK">
          ↑
        </span>
      );
    case 'NEW':
      return (
        <span className="text-primary trend-arrow-up" aria-label="NEW">
          ↑
        </span>
      );
    case 'TURUN':
      return (
        <span className="text-status-down trend-arrow-down" aria-label="TURUN">
          ↓
        </span>
      );
    case 'REMOVED':
      return (
        <span className="text-on-surface-variant line-through" aria-label="REMOVED">
          -
        </span>
      );
    default:
      return (
        <span className="text-on-surface-variant" aria-label="STABIL">
          -
        </span>
      );
  }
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

function pickPairDirection(
  priceDir?: ChangeDirection,
  lotDir?: ChangeDirection
): ChangeDirection | undefined {
  if (priceDir === 'up' || priceDir === 'down' || priceDir === 'new') return priceDir;
  if (lotDir === 'up' || lotDir === 'down' || lotDir === 'new') return lotDir;
  return priceDir ?? lotDir;
}

function renderPriceLotPair(
  price: string,
  lot: string,
  priceAttr: 'buyPrice' | 'sellPrice',
  lotAttr: 'buyLot' | 'sellLot',
  priceDir?: ChangeDirection,
  lotDir?: ChangeDirection
) {
  const safePrice = price || '—';
  const safeLot = lot || '—';

  if (safePrice === '—' && safeLot === '—') {
    return <span className="text-on-surface-variant">—</span>;
  }

  return (
    <span className="inline-flex items-baseline justify-end gap-xs">
      <span
        data-field={priceAttr}
        className={`text-on-surface ${getCellAnimClass(priceDir)}`}
      >
        {safePrice}
      </span>
      <span className="text-muted" aria-hidden="true">
        /
      </span>
      <span
        data-field={lotAttr}
        className={`text-on-surface-variant ${getCellAnimClass(lotDir)}`}
      >
        {safeLot}
      </span>
    </span>
  );
}

function getEmptyStateMessage(meta: StatusMeta, stats: SnapshotStats): string {
  if (meta.streamConnectionStatus === 'CONNECTING') {
    return 'MEMUAT DATA SAHAM-INTELLIGENCE...';
  }
  if (stats.totalReceived > 0 && stats.verifiedCount === 0) {
    return 'TIDAK ADA KANDIDAT LOLOS VERIFIKASI';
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
  return 'BELUM ADA KANDIDAT TERVERIFIKASI';
}

export function RankingTable({
  rows,
  meta,
  stats,
  cellChanges,
  rowChanges,
  onExpandSymbol,
}: RankingTableProps) {
  const [expandedTicker, setExpandedTicker] = useState<string | null>(null);

  const toggleRow = (ticker: string) => {
    setExpandedTicker((prev) => {
      const next = prev === ticker ? null : ticker;
      if (next) {
        onExpandSymbol(next);
      }
      return next;
    });
  };

  return (
    <main className="flex-1 w-full min-w-0 bg-surface">
      <div className="w-full table-scroll">
        <table className="w-full border-collapse text-left">
          <thead className="sticky top-0 z-10 bg-surface-container-low border-b border-outline">
            <tr>
              <th
                scope="col"
                className="sticky left-0 z-20 bg-surface-container-low py-sm px-sm sm:px-md font-label text-label-sm text-on-surface-variant uppercase whitespace-nowrap border-r border-outline-variant sm:border-r-0"
              >
                SAHAM
              </th>
              <th
                scope="col"
                className="py-sm px-sm sm:px-md font-label text-label-sm text-on-surface-variant uppercase text-right whitespace-nowrap"
              >
                HARGA BELI / LOT
              </th>
              <th
                scope="col"
                className="py-sm px-sm sm:px-md font-label text-label-sm text-on-surface-variant uppercase text-right whitespace-nowrap"
              >
                HARGA JUAL / LOT
              </th>
              <th
                scope="col"
                className="py-sm px-sm sm:px-md font-label text-label-sm text-on-surface-variant uppercase text-right whitespace-nowrap"
              >
                AKURAT
              </th>
            </tr>
          </thead>
          <tbody id="ranking-tbody" className="divide-y divide-outline-variant">
            {rows.length === 0 ? (
              <tr className="bg-surface">
                <td
                  colSpan={4}
                  data-empty-state="true"
                  className="py-xl px-md text-center font-mono text-mono-sm text-on-surface-variant uppercase"
                >
                  {getEmptyStateMessage(meta, stats)}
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
                const buyPairDir = pickPairDirection(changes?.buyPrice, changes?.buyLot);
                const sellPairDir = pickPairDirection(changes?.sellPrice, changes?.sellLot);

                return (
                  <Fragment key={item.ticker}>
                    <tr
                      data-ticker={item.ticker}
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
                      } cursor-pointer select-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary hover:bg-surface-container ${rowAnim}`}
                    >
                      <td
                        data-col="ticker"
                        className={`sticky left-0 z-10 ${rowBg} py-sm px-sm sm:px-md font-mono text-mono-md whitespace-nowrap border-r border-outline-variant sm:border-r-0 ${getCellAnimClass(
                          changes?.ticker
                        )}`}
                      >
                        <div className="inline-flex items-center gap-xs">
                          <span className={tickerClass}>{item.ticker}</span>
                          {renderTrendIndicator(item.trend)}
                        </div>
                      </td>

                      <td
                        data-col="buyPriceLot"
                        className={`py-sm px-sm sm:px-md font-mono text-mono-md text-right tabular-nums whitespace-nowrap ${getCellAnimClass(
                          buyPairDir
                        )}`}
                      >
                        {renderPriceLotPair(
                          item.buyPrice,
                          item.buyLot,
                          'buyPrice',
                          'buyLot',
                          changes?.buyPrice,
                          changes?.buyLot
                        )}
                      </td>

                      <td
                        data-col="sellPriceLot"
                        className={`py-sm px-sm sm:px-md font-mono text-mono-md text-right tabular-nums whitespace-nowrap ${getCellAnimClass(
                          sellPairDir
                        )}`}
                      >
                        {renderPriceLotPair(
                          item.sellPrice,
                          item.sellLot,
                          'sellPrice',
                          'sellLot',
                          changes?.sellPrice,
                          changes?.sellLot
                        )}
                      </td>

                      <td
                        data-col="accuracy"
                        className={`py-sm px-sm sm:px-md font-mono text-mono-sm text-on-surface-variant text-right tabular-nums whitespace-nowrap ${getCellAnimClass(
                          changes?.accuracy
                        )}`}
                      >
                        {item.accuracy}
                      </td>
                    </tr>

                    {isExpanded && (
                      <tr
                        data-detail-for={item.ticker}
                        className="bg-surface-container-low"
                      >
                        <td
                          colSpan={4}
                          data-col="reason"
                          className="py-md px-sm sm:px-md"
                        >
                          <div className="detail-panel-enter space-y-sm">
                            <div className="font-mono text-mono-sm text-on-surface leading-relaxed whitespace-pre-wrap break-words">
                              {item.reason || '—'}
                            </div>
                            <div className="font-mono text-mono-sm text-on-surface-variant tabular-nums">
                              SUMBER: {item.source} · DATA: {item.dataStatus} · WAKTU:{' '}
                              {item.sourceTimestamp}
                              {item.accuracyMeasured && item.accuracyEvidence.accuracyValidationId
                                ? ` · VAL: ${item.accuracyEvidence.accuracyValidationId}`
                                : ''}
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
