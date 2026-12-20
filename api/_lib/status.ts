export type MarketPhase = 'OPEN' | 'CLOSED' | 'PRE_OPEN' | 'PRE_CLOSE';

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

/**
 * Perkiraan status sesi reguler IDX berdasarkan jam WIB (Senin-Jumat).
 * Hari libur bursa tidak tercakup; karena itu status ini bukan kalender resmi.
 */
export function computeMarketStatus(date: Date): MarketPhase {
  const wib = new Date(date.getTime() + WIB_OFFSET_MS);
  const day = wib.getUTCDay();
  if (day === 0 || day === 6) return 'CLOSED';

  const minutes = wib.getUTCHours() * 60 + wib.getUTCMinutes();
  const isFriday = day === 5;

  const preOpenStart = 8 * 60 + 45;
  const openStart = 9 * 60;
  const morningEnd = isFriday ? 11 * 60 + 30 : 12 * 60;
  const afternoonStart = isFriday ? 14 * 60 : 13 * 60 + 30;
  const closeEnd = 15 * 60 + 50;
  const marketEnd = 16 * 60;

  if (minutes >= preOpenStart && minutes < openStart) return 'PRE_OPEN';
  if (minutes >= openStart && minutes < morningEnd) return 'OPEN';
  if (minutes >= morningEnd && minutes < afternoonStart) return 'CLOSED';
  if (minutes >= afternoonStart && minutes < closeEnd) return 'OPEN';
  if (minutes >= closeEnd && minutes < marketEnd) return 'PRE_CLOSE';
  return 'CLOSED';
}

export function buildSystemStatusBody(now: Date): Record<string, unknown> {
  return {
    status: 'OK',
    service: 'saham-intelligence',
    runtime_status: 'OK',
    supervisor_status: 'STANDBY',
    market_status: computeMarketStatus(now),
    data_status: 'UNAVAILABLE',
    data_source_status: 'ON_DEMAND_PUBLIC_SOURCE',
    mode: 'ON_DEMAND',
    note: 'Screening berjalan hanya saat /api/ranking diminta. Tidak ada worker atau loop latar belakang; data pasar terakhir diambil per permintaan.',
    checked_at: now.toISOString(),
  };
}

export function buildMarketStatusBody(now: Date): Record<string, unknown> {
  return {
    status: 'OK',
    market_status: computeMarketStatus(now),
    timezone: 'Asia/Jakarta',
    basis: 'WIB_CLOCK_APPROXIMATION',
    note: 'Perkiraan sesi reguler Senin-Jumat berdasarkan jam WIB; hari libur bursa tidak tercakup.',
    checked_at: now.toISOString(),
  };
}

export function buildHealthBody(now: Date): Record<string, unknown> {
  return {
    status: 'OK',
    service: 'saham-intelligence',
    mode: 'ON_DEMAND',
    data_policy: 'NO_STORE_EPHEMERAL',
    timestamp: now.toISOString(),
  };
}
