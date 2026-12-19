import type { StatusMeta } from '../types/ranking';

interface TerminalFooterProps {
  meta: StatusMeta;
  candidateCount: number;
}

export function TerminalFooter({ meta, candidateCount }: TerminalFooterProps) {
  const activeCount =
    typeof meta.activeCandidates === 'number' && Number.isFinite(meta.activeCandidates)
      ? meta.activeCandidates
      : candidateCount;

  return (
    <footer className="sticky bottom-0 z-10 bg-background border-t border-outline px-md sm:px-lg pt-sm pb-[max(8px,env(safe-area-inset-bottom))]">
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-x-md gap-y-xs font-mono text-mono-sm text-on-surface-variant">
        <span className="uppercase leading-snug">
          URUTAN: PELUANG KEUNTUNGAN BERSIH TERTINGGI • DATA BELUM TERSEDIA: —
          {meta.dataSourceStatus ? ` • SUMBER: ${meta.dataSourceStatus}` : ''}
        </span>
        <span id="ftr-count" className="tabular-nums uppercase whitespace-nowrap shrink-0">
          KANDIDAT: {activeCount}
        </span>
      </div>
    </footer>
  );
}
