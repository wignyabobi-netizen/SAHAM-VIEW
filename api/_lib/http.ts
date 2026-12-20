export type SourceErrorKind = 'http' | 'network' | 'timeout' | 'parse' | 'validation' | 'aborted';

export class SourceError extends Error {
  readonly kind: SourceErrorKind;
  readonly status: number | null;
  readonly retryAfterMs: number | null;

  constructor(
    message: string,
    kind: SourceErrorKind,
    status: number | null = null,
    retryAfterMs: number | null = null
  ) {
    super(message);
    this.name = 'SourceError';
    this.kind = kind;
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

export interface FetchTextOptions {
  timeoutMs?: number;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export type TextFetcher = (url: string, options?: FetchTextOptions) => Promise<string>;
export type JsonFetcher = (url: string, options?: FetchTextOptions) => Promise<unknown>;

const DEFAULT_UA =
  'Mozilla/5.0 (compatible; SAHAM-Intelligence/1.0; +https://saham-intelligence-nine.vercel.app)';

function parseRetryAfterMs(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(5000, Math.round(seconds * 1000));
  const dateMs = Date.parse(value);
  if (Number.isFinite(dateMs)) return Math.min(5000, Math.max(0, dateMs - Date.now()));
  return null;
}

export async function fetchText(url: string, options: FetchTextOptions = {}): Promise<string> {
  const timeoutMs = options.timeoutMs ?? 7000;
  if (options.signal?.aborted) {
    throw new SourceError('Permintaan sumber dibatalkan', 'aborted');
  }
  const controller = new AbortController();
  let timedOut = false;
  const container = (controller as AbortController & { __timedOut?: boolean });
  const timer = setTimeout(() => {
    timedOut = true;
    container.__timedOut = true;
    controller.abort();
  }, Math.max(1, timeoutMs));
  const onExternalAbort = () => controller.abort();
  options.signal?.addEventListener('abort', onExternalAbort, { once: true });
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': DEFAULT_UA,
        'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8',
        ...options.headers,
      },
    });
    if (!res.ok) {
      const retryAfterMs = res.status === 429 ? parseRetryAfterMs(res.headers.get('retry-after')) : null;
      const message =
        res.status === 429
          ? 'HTTP 429 (rate limit) dari sumber'
          : `HTTP ${res.status} dari sumber`;
      throw new SourceError(message, 'http', res.status, retryAfterMs);
    }
    return await res.text();
  } catch (error) {
    if (error instanceof SourceError) throw error;
    if (options.signal?.aborted) {
      throw new SourceError('Permintaan sumber dibatalkan', 'aborted');
    }
    if (timedOut || (error instanceof Error && error.name === 'AbortError')) {
      throw new SourceError('Waktu permintaan sumber habis', 'timeout');
    }
    throw new SourceError('Sumber tidak dapat dijangkau', 'network');
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onExternalAbort);
  }
}

export async function fetchJson(url: string, options: FetchTextOptions = {}): Promise<unknown> {
  const text = await fetchText(url, {
    ...options,
    headers: { Accept: 'application/json', ...options.headers },
  });
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new SourceError('Respons sumber bukan JSON valid', 'parse');
  }
}

export function isRetryableSourceError(error: unknown): boolean {
  if (!(error instanceof SourceError)) return false;
  if (error.kind === 'network' || error.kind === 'timeout') return true;
  if (error.kind === 'http' && error.status !== null) {
    return error.status === 429 || error.status >= 500;
  }
  return false;
}

export interface RetryOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  deadlineAt?: number;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Retry terbatas untuk kegagalan sumber yang aman diulang (429/5xx/timeout/network).
 * Tidak pernah melewati deadline; tidak mengulang error validasi/4xx lain.
 */
export async function withSourceRetry<T>(
  operation: (attempt: number) => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const maxAttempts = Math.max(1, Math.min(4, Math.floor(options.maxAttempts ?? 2)));
  const baseDelayMs = Math.max(0, options.baseDelayMs ?? 150);
  const maxDelayMs = Math.max(baseDelayMs, options.maxDelayMs ?? 600);
  const sleep = options.sleep ?? defaultSleep;
  const deadlineAt = options.deadlineAt ?? Date.now() + 8000;

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await operation(attempt);
    } catch (error) {
      lastError = error;
      if (attempt >= maxAttempts || !isRetryableSourceError(error)) {
        throw error;
      }
      const retryAfter =
        error instanceof SourceError && error.retryAfterMs !== null ? error.retryAfterMs : 0;
      const backoff = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
      const delay = Math.min(maxDelayMs, Math.max(backoff, retryAfter));
      if (Date.now() + delay >= deadlineAt) {
        throw error;
      }
      if (delay > 0) await sleep(delay);
    }
  }
  throw lastError;
}

/** Runs async mapper with bounded concurrency (no background loop). */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  mapper: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workerCount = Math.max(1, Math.min(limit, items.length));
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIndex < items.length) {
        const index = nextIndex;
        nextIndex += 1;
        results[index] = await mapper(items[index], index);
      }
    })
  );
  return results;
}

export function errorMessage(error: unknown): string {
  if (error instanceof SourceError) return error.message;
  if (error instanceof Error) return error.message;
  return String(error);
}

/** Never cache screening responses in browsers or shared caches. */
export function setNoStore(res: { setHeader: (name: string, value: string) => unknown }): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
}
