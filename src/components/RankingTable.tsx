import type {
  CandidateRow,
  CellChangeMap,
  ChangeDirection,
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

export function RankingTable({
  rows,
  cellChanges,
  rowChanges,
}: RankingTableProps) {
  return (
    <main className="flex-1 w-full bg-surface">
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
                <td className="sticky left-0 z-10 bg-surface py-md px-sm sm:px-md font-mono text-mono-md text-on-surface-variant whitespace-nowrap border-r border-outline-variant sm:border-r-0">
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

                const changes = cellChanges[item.ticker];
                const buyPairDir = pickPairDirection(changes?.buyPrice, changes?.buyLot);
                const sellPairDir = pickPairDirection(changes?.sellPrice, changes?.sellLot);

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
