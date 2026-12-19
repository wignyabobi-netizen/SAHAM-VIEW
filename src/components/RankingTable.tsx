import type { CandidateColumnKey, CandidateRow, HighlightMap, TrendStatus } from '../types/ranking';

interface RankingTableProps {
  rows: CandidateRow[];
  flashedCells: HighlightMap;
}

function renderTrendIndicator(trend: TrendStatus) {
  switch (trend) {
    case 'NAIK':
      return (
        <span className="text-status-up" aria-label="NAIK">
          ↑
        </span>
      );
    case 'NEW':
      return (
        <span className="text-primary" aria-label="NEW">
          ↑
        </span>
      );
    case 'TURUN':
      return (
        <span className="text-status-down" aria-label="TURUN">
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

export function RankingTable({ rows, flashedCells }: RankingTableProps) {
  const isFlashed = (ticker: string, col: CandidateColumnKey): boolean => {
    const cols = flashedCells[ticker];
    return Boolean(cols && cols.includes(col));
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
                    className={
                      isRemoved
                        ? 'bg-background text-on-surface-variant'
                        : isTop
                          ? 'bg-surface-container-low'
                          : 'bg-surface'
                    }
                  >
                    <td
                      data-col="ticker"
                      className={`sticky left-0 z-10 ${rowBg} py-sm px-sm sm:px-md font-mono text-mono-md whitespace-nowrap border-r border-outline-variant sm:border-r-0 transition-colors duration-100 ease-out ${
                        isFlashed(item.ticker, 'ticker') ? 'cell-updated' : ''
                      }`}
                    >
                      <div className="inline-flex items-center gap-xs">
                        <span className={tickerClass}>{item.ticker}</span>
                        {renderTrendIndicator(item.trend)}
                      </div>
                    </td>

                    <td
                      data-col="buyPrice"
                      className={`py-sm px-sm sm:px-md font-mono text-mono-md text-on-surface text-right tabular-nums whitespace-nowrap transition-colors duration-100 ease-out ${
                        isFlashed(item.ticker, 'buyPrice') ? 'cell-updated' : ''
                      }`}
                    >
                      {item.buyPrice || '—'}
                    </td>

                    <td
                      data-col="buyLot"
                      className={`py-sm px-sm sm:px-md font-mono text-mono-md text-on-surface-variant text-right tabular-nums whitespace-nowrap transition-colors duration-100 ease-out ${
                        isFlashed(item.ticker, 'buyLot') ? 'cell-updated' : ''
                      }`}
                    >
                      {item.buyLot || '—'}
                    </td>

                    <td
                      data-col="sellPrice"
                      className={`py-sm px-sm sm:px-md font-mono text-mono-md text-on-surface text-right tabular-nums whitespace-nowrap transition-colors duration-100 ease-out ${
                        isFlashed(item.ticker, 'sellPrice') ? 'cell-updated' : ''
                      }`}
                    >
                      {item.sellPrice || '—'}
                    </td>

                    <td
                      data-col="sellLot"
                      className={`py-sm px-sm sm:px-md font-mono text-mono-md text-on-surface-variant text-right tabular-nums whitespace-nowrap transition-colors duration-100 ease-out ${
                        isFlashed(item.ticker, 'sellLot') ? 'cell-updated' : ''
                      }`}
                    >
                      {item.sellLot || '—'}
                    </td>

                    <td
                      data-col="accuracy"
                      className={`py-sm px-sm sm:px-md font-mono text-mono-sm text-on-surface-variant text-right tabular-nums whitespace-nowrap transition-colors duration-100 ease-out ${
                        isFlashed(item.ticker, 'accuracy') ? 'cell-updated' : ''
                      }`}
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
