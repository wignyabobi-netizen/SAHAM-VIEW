import type {
  CanonicalDataStatus,
  StatusMeta,
  StreamConnectionStatus,
  SupervisorStatus,
} from '../types/ranking';

interface TerminalHeaderProps {
  meta: StatusMeta;
}

function getSupervisorClass(status: SupervisorStatus): string {
  if (status === 'RUNNING') return 'text-primary';
  if (status === 'STOPPED') return 'text-status-down';
  return 'text-on-surface-variant';
}

function getStreamClass(status: StreamConnectionStatus): string {
  if (status === 'CONNECTED') return 'text-status-up';
  if (status === 'OFFLINE' || status === 'DISCONNECTED') return 'text-status-down';
  return 'text-primary';
}

function getDataClass(status: CanonicalDataStatus): string {
  if (status === 'LIVE_VERIFIED') return 'text-status-up';
  if (status === 'STALE' || status === 'INVALID' || status === 'UNAVAILABLE') {
    return 'text-status-down';
  }
  return 'text-on-surface';
}

export function TerminalHeader({ meta }: TerminalHeaderProps) {
  const displayTimestamp =
    meta.rankingUpdatedAt !== '—' ? meta.rankingUpdatedAt : meta.sourceTimestamp;

  return (
    <header className="sticky top-0 z-20 bg-background border-b border-outline px-md sm:px-lg py-sm sm:py-md">
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-x-lg gap-y-sm">
        <div className="flex items-center gap-sm">
          <span className="inline-block w-xs h-md bg-primary shrink-0" aria-hidden="true" />
          <h1 className="font-headline text-headline-md text-on-surface uppercase tracking-wider whitespace-nowrap">
            SAHAM INTELLIGENCE
          </h1>
        </div>

        <div className="grid grid-cols-2 gap-x-md gap-y-xs sm:flex sm:flex-wrap sm:items-center font-mono text-mono-sm tabular-nums">
          <div className="flex items-center gap-xs whitespace-nowrap min-w-0">
            <span className="font-label text-label-sm text-on-surface-variant uppercase shrink-0">
              STATUS:
            </span>
            <span
              id="hdr-status"
              className={`${getSupervisorClass(meta.supervisorStatus)} uppercase truncate`}
            >
              {meta.supervisorStatus}
            </span>
          </div>

          <span className="hidden sm:inline text-outline" aria-hidden="true">
            |
          </span>

          <div className="flex items-center gap-xs whitespace-nowrap min-w-0">
            <span className="font-label text-label-sm text-on-surface-variant uppercase shrink-0">
              STREAM:
            </span>
            <span
              id="hdr-stream"
              className={`${getStreamClass(meta.streamConnectionStatus)} uppercase truncate`}
            >
              {meta.streamConnectionStatus}
            </span>
          </div>

          <span className="hidden sm:inline text-outline" aria-hidden="true">
            |
          </span>

          <div className="flex items-center gap-xs whitespace-nowrap min-w-0">
            <span className="font-label text-label-sm text-on-surface-variant uppercase shrink-0">
              MARKET:
            </span>
            <span id="hdr-market" className="text-on-surface uppercase truncate">
              {meta.marketStatus}
            </span>
          </div>

          <span className="hidden sm:inline text-outline" aria-hidden="true">
            |
          </span>

          <div className="flex items-center gap-xs whitespace-nowrap min-w-0">
            <span className="font-label text-label-sm text-on-surface-variant uppercase shrink-0">
              DATA:
            </span>
            <span id="hdr-data" className={`${getDataClass(meta.dataStatus)} uppercase truncate`}>
              {meta.dataStatus}
            </span>
          </div>

          <span className="hidden sm:inline text-outline" aria-hidden="true">
            |
          </span>

          <div className="col-span-2 sm:col-span-1 flex items-center gap-xs whitespace-nowrap min-w-0">
            <span className="font-label text-label-sm text-on-surface-variant uppercase shrink-0">
              LAST UPDATE:
            </span>
            <span id="hdr-timestamp" className="text-on-surface-variant uppercase truncate">
              {displayTimestamp}
            </span>
          </div>
        </div>
      </div>
    </header>
  );
}
