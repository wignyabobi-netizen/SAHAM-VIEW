import { getDataSourceLabel } from '../data/normalizers';
import { PERIOD_LABELS } from '../data/periods';
import type { PeriodRankingStats, PredictionPeriod, StatusMeta } from '../types/ranking';

interface TerminalFooterProps {
  meta: StatusMeta;
  selectedPeriod: PredictionPeriod;
  periodStats: PeriodRankingStats;
  unassignedRejected: number;
}

export function TerminalFooter({
  meta,
  selectedPeriod,
  periodStats,
  unassignedRejected,
}: TerminalFooterProps) {
  const showRejected = periodStats.rejectedCount > 0;
  const originLabel = getDataSourceLabel(meta);
  const exportedAt = meta.exportMeta?.exportedAt ?? null;
  const exportNote = meta.exportMeta?.note ?? null;
  const periodLabel = PERIOD_LABELS[selectedPeriod].toUpperCase();
  const coverage = meta.coverage;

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
        {coverage ? (
          <span
            id="ftr-progress"
            className="uppercase leading-snug break-words min-w-0 tabular-nums"
          >
            PROGRES: {coverage.processedTotal}
            {coverage.universeTotal !== null ? `/${coverage.universeTotal}` : ''} SAHAM
            {coverage.batchesCompleted > 0 ? ` • BATCH: ${coverage.batchesCompleted}` : ''}
            {` • CAKUPAN: ${coverage.status}`}
            {coverage.partial ? ' (PARSIAL)' : ''}
            {coverage.processedTotal > 0 || coverage.status !== 'UNAVAILABLE'
              ? ''
              : ' • DATA BELUM TERSEDIA'}
            {coverage.error ? ` • ALASAN: ${coverage.error}` : ''}
          {meta.dataSourceStatus === 'UNAVAILABLE' && <span title="Data sedang tidak tersedia dari provider" className="text-[--text-on-surface-variant/opacity_60 text-xs]">• DATA TIDAK TERSEDIA</span>}
          </span>
        ) : null}
        <span id="ftr-count" className="tabular-nums uppercase whitespace-nowrap shrink-0">
          {periodLabel}: {periodStats.eligibleCount}
          {showRejected ? ` • DITOLAK: ${periodStats.rejectedCount}` : ''}
          {unassignedRejected > 0 ? ` • TANPA PERIODE: ${unassignedRejected}` : ''}
        </span>
      </div>
    </footer>
  );
}
