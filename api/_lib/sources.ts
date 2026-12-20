import { SourceError } from './http.js';
import type { OhlcvBar, UniverseEntry } from './types.js';

export const BEI_SYMBOL_RE = /^[A-Z0-9]{2,6}$/;

export const US_TICKERS = new Set([
  'AAPL', 'GOOGL', 'MSFT', 'TSLA', 'AMZN', 'META', 'NVDA', 'GOOG', 'CL', 'DIS',
  'PYPL', 'ADP', 'CRM', 'INTC', 'PEP', 'CSCO', 'XOM', 'BRK.B', 'JNJ', 'V', 'WMT', 'MA',
]);

export function assertSourceSymbol(symbol: string): string {
  const upper = symbol.trim().toUpperCase();
  if (!/^[A-Z0-9]{1,10}$/.test(upper)) {
    throw new SourceError('Simbol tidak valid untuk permintaan sumber', 'validation');
  }
  return upper;
}

export function isValidBeiSymbol(symbol: unknown): symbol is string {
  if (typeof symbol !== 'string') return false;
  const upper = symbol.trim().toUpperCase();
  return BEI_SYMBOL_RE.test(upper) && !US_TICKERS.has(upper);
}

function finitePositive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function normalizeTimestamp(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value < 1e12 ? Math.round(value * 1000) : Math.round(value);
  }
  if (typeof value === 'string' && value.trim()) {
    const raw = value.trim();
    const iso = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T00:00:00Z` : raw;
    const ms = Date.parse(iso);
    return Number.isFinite(ms) && ms > 0 ? ms : null;
  }
  return null;
}

export interface ParsedOhlcvSeries {
  bars: OhlcvBar[];
  badBars: number;
  duplicates: number;
}

/**
 * Normalizer seri OHLCV mentah dari provider mana pun. Bar rusak dihitung (badBars),
 * bukan dikarang; duplikat/urutan tidak naik ditolak.
 */
export function parseOhlcvSeries(raw: unknown, options: { maxBars?: number } = {}): ParsedOhlcvSeries {
  if (!Array.isArray(raw)) {
    throw new SourceError('Data OHLCV bukan array', 'parse');
  }
  const maxBars = options.maxBars ?? 3000;
  const candidates: Array<{ ts: number; bar: OhlcvBar }> = [];
  let badBars = 0;

  for (const item of raw.slice(0, maxBars * 3)) {
    let tsRaw: unknown;
    let o: unknown;
    let h: unknown;
    let l: unknown;
    let c: unknown;
    let v: unknown;
    if (Array.isArray(item)) {
      [tsRaw, o, h, l, c, v] = item;
    } else if (item && typeof item === 'object') {
      const r = item as Record<string, unknown>;
      tsRaw = r.timestamp ?? r.ts ?? r.date ?? r.time ?? r.t;
      o = r.open ?? r.o;
      h = r.high ?? r.h;
      l = r.low ?? r.l;
      c = r.close ?? r.c;
      v = r.volume ?? r.v;
    } else {
      badBars += 1;
      continue;
    }
    const ts = normalizeTimestamp(tsRaw);
    if (
      ts === null ||
      !finitePositive(o) ||
      !finitePositive(h) ||
      !finitePositive(l) ||
      !finitePositive(c) ||
      typeof v !== 'number' ||
      !Number.isFinite(v) ||
      v < 0 ||
      h < l ||
      h < Math.max(o, c) ||
      l > Math.min(o, c)
    ) {
      badBars += 1;
      continue;
    }
    candidates.push({
      ts,
      bar: { timestamp: ts, open: o, high: h, low: l, close: c, volume: v },
    });
  }

  candidates.sort((a, b) => a.ts - b.ts);
  const bars: OhlcvBar[] = [];
  let duplicates = 0;
  for (const item of candidates) {
    const prev = bars.length > 0 ? bars[bars.length - 1] : null;
    if (prev && prev.timestamp === item.ts) {
      duplicates += 1;
      badBars += 1;
      continue;
    }
    bars.push(item.bar);
  }
  if (bars.length === 0) {
    throw new SourceError('Tidak ada bar OHLCV valid dari provider', 'parse');
  }
  return { bars, badBars, duplicates };
}

export interface ParsedUniverse {
  entries: UniverseEntry[];
  rejected: Array<{ symbol: string; reason: string }>;
}

/** Validasi daftar universe: hanya simbol BEI valid, tanpa duplikat/ticker AS. */
export function parseUniverseEntries(raw: unknown): ParsedUniverse {
  if (!Array.isArray(raw)) {
    throw new SourceError('Daftar universe bukan array', 'parse');
  }
  const entries: UniverseEntry[] = [];
  const rejected: Array<{ symbol: string; reason: string }> = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      rejected.push({ symbol: '?', reason: 'Baris universe tidak valid' });
      continue;
    }
    const r = item as Record<string, unknown>;
    const symbolRaw = typeof r.symbol === 'string' ? r.symbol.trim().toUpperCase() : '';
    if (!symbolRaw) {
      rejected.push({ symbol: '?', reason: 'Simbol kosong' });
      continue;
    }
    if (!BEI_SYMBOL_RE.test(symbolRaw) || US_TICKERS.has(symbolRaw)) {
      rejected.push({ symbol: symbolRaw, reason: 'Bukan simbol saham BEI yang valid' });
      continue;
    }
    if (seen.has(symbolRaw)) {
      rejected.push({ symbol: symbolRaw, reason: 'Simbol duplikat' });
      continue;
    }
    seen.add(symbolRaw);
    const num = (value: unknown): number | null =>
      typeof value === 'number' && Number.isFinite(value) ? value : null;
    entries.push({
      symbol: symbolRaw,
      name: typeof r.name === 'string' ? r.name.trim() : '',
      marketCap: num(r.marketCap),
      price: num(r.price),
      changePct: num(r.changePct),
      revenue: num(r.revenue),
    });
  }
  return { entries, rejected };
}
