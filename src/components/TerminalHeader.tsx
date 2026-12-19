import type { StatusMeta } from '../types/ranking';

interface TerminalHeaderProps {
  meta: StatusMeta;
}

function getStatusTextClass(status: string): string {
  const upper = status.toUpperCase();
  if (upper === 'RUNNING' || upper === 'ACTIVE' || upper === 'ONLINE') return 'text-primary';
  if (upper === 'STOPPED' || upper === 'OFFLINE' || upper === 'ERROR') return 'text-status-down';
  return 'text-on-surface-variant';
}

function getDataTextClass(data: string): string {
  const upper = data.toUpperCase();
  if (upper === 'LIVE') return 'text-status-up';
  if (upper === 'STALE' || upper === 'EXPIRED' || upper === 'ERROR') return 'text-status-down';
  return 'text-on-surface';
}

export function TerminalHeader({ meta }: TerminalHeaderProps) {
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
              className={`${getStatusTextClass(meta.status)} uppercase truncate`}
            >
              {meta.status}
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
              {meta.market}
            </span>
          </div>

          <span className="hidden sm:inline text-outline" aria-hidden="true">
            |
          </span>

          <div className="flex items-center gap-xs whitespace-nowrap min-w-0">
            <span className="font-label text-label-sm text-on-surface-variant uppercase shrink-0">
              DATA:
            </span>
            <span id="hdr-data" className={`${getDataTextClass(meta.data)} uppercase truncate`}>
              {meta.data}
            </span>
          </div>

          <span className="hidden sm:inline text-outline" aria-hidden="true">
            |
          </span>

          <div className="flex items-center gap-xs whitespace-nowrap min-w-0">
            <span className="font-label text-label-sm text-on-surface-variant uppercase shrink-0">
              LAST UPDATE:
            </span>
            <span id="hdr-timestamp" className="text-on-surface-variant uppercase truncate">
              {meta.timestamp}
            </span>
          </div>
        </div>
      </div>
    </header>
  );
}
