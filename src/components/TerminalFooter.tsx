import { getDataSourceLabel } from '../data/normalizers';
import type { SnapshotStats } from '../hooks/useSahamData';
import type { StatusMeta } from '../types/ranking';

interface TerminalFooterProps {
  meta: StatusMeta;
  stats: SnapshotStats;
}

export function TerminalFooter({ meta, stats }: TerminalFooterProps) {
  const showMismatch = stats.rejectedCount > 0;
  const showBackendTotal =
    meta.backendActiveCandidates !== null && meta.backendActiveCandidates !== stats.verifiedCount;
  const originLabel = getDataSourceLabel(meta);
  const exportedAt = meta.exportMeta?.exportedAt ?? null;
  const exportNote = meta.exportMeta?.note ?? null;

  return (
    <footer className="sticky bottom-0 z-10 bg-background border-t border-outline px-md sm:px-lg pt-sm pb-[max(8px,env(safe-area-inset-bottom))]">
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-x-md gap-y-xs font-mono text-mono-sm text-on-surface-variant min-w-0">
        <span className="uppercase leading-snug break-words min-w-0">
          {originLabel}
          {exportedAt ? ` • EKSPOR: ${exportedAt}` : ''}
          {meta.dataSourceStatus ? ` • SUMBER: ${meta.dataSourceStatus}` : ''}
          {exportNote && !meta.lastError ? ` • ${exportNote}` : ''}
          {meta.lastError ? ` • CATATAN: ${meta.lastError}` : ''}
        </span>
        <span id="ftr-count" className="tabular-nums uppercase whitespace-nowrap shrink-0">
          TERVERIFIKASI: {stats.verifiedCount}
          {showMismatch ? ` • DITOLAK: ${stats.rejectedCount}` : ''}
          {showBackendTotal ? ` • BACKEND: ${meta.backendActiveCandidates}` : ''}
        </span>
      </div>
    </footer>
  );
}
