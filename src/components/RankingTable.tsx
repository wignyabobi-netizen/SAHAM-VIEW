import type {
  CandidateColumnKey,
  CandidateRow,
  CellChangeMap,
  RowChangeMap,
  TrendStatus,
} from '../types/ranking';

interface RankingTableProps {
  rows: CandidateRow[];
  cellChanges: CellChangeMap;
  rowChanges: RowChangeMap;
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

function getCellAnimClass(dir?: 'up' | 'down' | 'new' | 'neutral'): string {
  if (dir === 'up') return 'cell-anim-up';
  if (dir === 'down') return 'cell-anim-down';
  if (dir === 'new') return 'cell-anim-new';
  if (dir === 'neutral') return 'cell-anim-neutral';
  return '';
}

export function RankingTable({
  rows,
  cellChanges,
  rowChanges,
}: RankingTableProps) {
  const getCellClass = (ticker: string, col: CandidateColumnKey): string => {
    const dir = cellChanges[ticker]?.[col];
    return getCellAnimClass(dir);
  };

  return (
    <main className="flex-1 w-full bg-surface">
      <div className="w-full table-scroll">
        <table className="w-full min-w-[460px] sm:min-w-full border-collapse text-left">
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
                HARGA BELI
              </th>
              <th
                scope="col"
                className="py-sm px-sm sm:px-md font-label text-label-sm text-on-surface-variant uppercase text-right whitespace-nowrap"
              >
                LOT BELI
              </th>
              <th
                scope="col"
                className="py-sm px-sm sm:px-md font-label text-label-sm text-on-surface-variant uppercase text-right whitespace-nowrap"
              >
                HARGA JUAL
              </th>
              <th
                scope="col"
                className="py-sm px-sm sm:px-md font-label text-label-sm text-on-surface-variant uppercase text-right whitespace-nowrap"
              >
                LOT JUAL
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
                <td className="sticky left-0 z-10 bg-surface py-md px-sm sm:px-md font-mono text-mono-md text-on-surface-variant whitespace-nowrap border-r border-outline-variant sm:border-r-0">
                  —
                </td>
                <td className="py-md px-sm sm:px-md font-mono text-mono-md text-on-surface-variant text-right tabular-nums whitespace-nowrap">
                  —
                </td>
                <td className="py-md px-sm sm:px-md font-mono text-mono-md text-on-surface-variant text-right tabular-nums whitespace-nowrap">
                  —
                </td>
                <td className="py-md px-sm sm:px-md font-mono text-mono-md text-on-surface-variant text-right tabular-nums whitespace-nowrap">
                  —
                </td>
                <td className="py-md px-sm sm:px-md font-mono text-mono-md text-on-surface-variant text-right tabular-nums whitespace-nowrap">
                  —
                </td>
                <td className="py-md px-sm sm:px-md font-mono text-mono-sm text-on-surface-variant text-right tabular-nums whitespace-nowrap">
                  BELUM TERUKUR
                </td>
              </tr>
            ) : (
              rows.map((item, idx) => {
                const isRemoved = item.trend === 'REMOVED';
                const isTop = idx === 0 && !isRemoved;
                const rowDir = rowChanges[item.ticker];
                const rowAnim = getRowAnimClass(rowDir);
                const rowBg = isRemoved
                  ? 'bg-background'
                  : isTop
                    ? 'bg-surface-container-low'
                    : 'bg-surface';
                const tickerClass = isRemoved
                  ? 'text-on-surface-variant line-through'
                  : isTop
                    ? 'text-primary'
                    : 'text-on-surface';

                return (
                  <tr
                    key={item.ticker}
                    data-ticker={item.ticker}
                    data-change={rowDir || undefined}
                    className={`${
                      isRemoved
                        ? 'bg-background text-on-surface-variant'
                        : isTop
                          ? 'bg-surface-container-low'
                          : 'bg-surface'
                    } ${rowAnim}`}
                  >
                    <td
                      data-col="ticker"
                      className={`sticky left-0 z-10 ${rowBg} py-sm px-sm sm:px-md font-mono text-mono-md whitespace-nowrap border-r border-outline-variant sm:border-r-0 ${getCellClass(
                        item.ticker,
                        'ticker'
                      )}`}
                    >
                      <div className="inline-flex items-center gap-xs">
                        <span className={tickerClass}>{item.ticker}</span>
                        {renderTrendIndicator(item.trend)}
                      </div>
                    </td>

                    <td
                      data-col="buyPrice"
                      className={`py-sm px-sm sm:px-md font-mono text-mono-md text-on-surface text-right tabular-nums whitespace-nowrap ${getCellClass(
                        item.ticker,
                        'buyPrice'
                      )}`}
                    >
                      {item.buyPrice || '—'}
                    </td>

                    <td
                      data-col="buyLot"
                      className={`py-sm px-sm sm:px-md font-mono text-mono-md text-on-surface-variant text-right tabular-nums whitespace-nowrap ${getCellClass(
                        item.ticker,
                        'buyLot'
                      )}`}
                    >
                      {item.buyLot || '—'}
                    </td>

                    <td
                      data-col="sellPrice"
                      className={`py-sm px-sm sm:px-md font-mono text-mono-md text-on-surface text-right tabular-nums whitespace-nowrap ${getCellClass(
                        item.ticker,
                        'sellPrice'
                      )}`}
                    >
                      {item.sellPrice || '—'}
                    </td>

                    <td
                      data-col="sellLot"
                      className={`py-sm px-sm sm:px-md font-mono text-mono-md text-on-surface-variant text-right tabular-nums whitespace-nowrap ${getCellClass(
                        item.ticker,
                        'sellLot'
                      )}`}
                    >
                      {item.sellLot || '—'}
                    </td>

                    <td
                      data-col="accuracy"
                      className={`py-sm px-sm sm:px-md font-mono text-mono-sm text-on-surface-variant text-right tabular-nums whitespace-nowrap ${getCellClass(
                        item.ticker,
                        'accuracy'
                      )}`}
                    >
                      {item.accuracy || 'BELUM TERUKUR'}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </main>
  );
}
