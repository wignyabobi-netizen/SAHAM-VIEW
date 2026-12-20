import type { FundamentalsData, NewsData, OhlcvBar, UniverseEntry } from './types.js';

export interface ProviderCallOptions {
  timeoutMs: number;
  deadlineAt: number;
}

export interface ProviderBarsResult {
  symbol: string;
  companyName: string | null;
  bars: OhlcvBar[];
  badBars: number;
}

/**
 * Kontrak adapter sumber data pasar. 9 tahap screening hanya bergantung pada
 * antarmuka ini; penggantian provider tidak merombak screening/collector.
 */
export interface MarketDataProvider {
  id: string;
  label: string;
  dataTypes: string[];
  termsUrl: string;
  fetchUniverse(options: ProviderCallOptions): Promise<UniverseEntry[]>;
  fetchDailyBars(symbol: string, options: ProviderCallOptions): Promise<ProviderBarsResult>;
  fetchIndexBars(options: ProviderCallOptions): Promise<OhlcvBar[]>;
  fetchFundamentals(symbol: string, options: ProviderCallOptions): Promise<FundamentalsData | null>;
  fetchNews(symbol: string, options: ProviderCallOptions): Promise<NewsData | null>;
}

export type ProviderAuditStatus = 'ACTIVE' | 'DISABLED';

export interface ProviderAuditEntry {
  id: string;
  label: string;
  operator: string;
  status: ProviderAuditStatus;
  dataTypes: string[];
  termsUrl: string | null;
  reason: string;
}

/**
 * Audit sumber publik (20 Desember 2026). Tidak ada sumber yang lolos syarat
 * izin otomatis + akses tanpa bypass/API key + data OHLCV 5 tahun yang cukup.
 */
const AUDITED_PROVIDERS: readonly ProviderAuditEntry[] = [
  {
    id: 'idx_official',
    label: 'IDX Official (idx.co.id)',
    operator: 'Bursa Efek Indonesia',
    status: 'DISABLED',
    dataTypes: ['universe', 'ohlcv', 'indeks'],
    termsUrl: 'https://www.idx.co.id/',
    reason:
      'Akses otomatis terblokir Cloudflare challenge (HTTP 403); bypass dilarang dan robots/ToS tidak dapat diverifikasi.',
  },
  {
    id: 'yahoo_finance',
    label: 'Yahoo Finance Chart API',
    operator: 'Yahoo',
    status: 'DISABLED',
    dataTypes: ['ohlcv', 'indeks'],
    termsUrl: 'https://finance.yahoo.com/',
    reason:
      'Dilarang instruksi proyek; ToS Yahoo melarang pengumpulan data otomatis tanpa izin. Dikeluarkan dari collector.',
  },
  {
    id: 'stockanalysis',
    label: 'StockAnalysis.com',
    operator: 'StockAnalysis',
    status: 'DISABLED',
    dataTypes: ['universe', 'fundamental', 'ohlcv-6-bulan'],
    termsUrl: 'https://stockanalysis.com/terms-of-use/',
    reason:
      'ToS mengizinkan crawler yang mengikuti robots.txt, tetapi halaman publik hanya memuat ~6 bulan OHLCV (131 bar teramati) sehingga tidak cukup untuk horizon 1Y (min 312 bar) dan backtest 5 tahun; daftar 500 baris bukan seluruh BEI.',
  },
  {
    id: 'stooq',
    label: 'Stooq',
    operator: 'Stooq',
    status: 'DISABLED',
    dataTypes: ['ohlcv'],
    termsUrl: 'https://stooq.com/',
    reason:
      'Mengembalikan halaman verifikasi JavaScript anti-bot (bukan data); tidak dapat dipakai otomatis tanpa bypass.',
  },
  {
    id: 'invezgo',
    label: 'Invezgo IDX API',
    operator: 'Invezgo',
    status: 'DISABLED',
    dataTypes: ['ohlcv', 'indeks'],
    termsUrl: 'https://invezgo.com/data-api-saham-indonesia',
    reason: 'API berbayar dan mewajibkan API key; instruksi melarang API key/langganan.',
  },
  {
    id: 'github_datasets',
    label: 'Dataset statis GitHub (IDX/IHSG)',
    operator: 'Berbagai repositori',
    status: 'DISABLED',
    dataTypes: ['ohlcv-historis', 'indeks'],
    termsUrl: null,
    reason:
      'Dataset tidak diperbarui EOD/current, lisensi bervariasi dan tidak ada yang mencakup seluruh universe aktif; data lama tidak boleh ditampilkan sebagai terbaru.',
  },
  {
    id: 'google_news_rss',
    label: 'Google News RSS',
    operator: 'Google',
    status: 'DISABLED',
    dataTypes: ['berita'],
    termsUrl: 'https://news.google.com/',
    reason:
      'Hanya berita, bukan data harga/OHLCV; tidak dapat menghasilkan kandidat tanpa sumber harga yang sah.',
  },
  {
    id: 'tradingview',
    label: 'TradingView',
    operator: 'TradingView',
    status: 'DISABLED',
    dataTypes: [],
    termsUrl: 'https://www.tradingview.com/',
    reason: 'Dilarang instruksi proyek; tidak diakses.',
  },
];

export function getProviderAudit(): ProviderAuditEntry[] {
  return AUDITED_PROVIDERS.map((entry) => ({ ...entry, dataTypes: [...entry.dataTypes] }));
}

/** Production sengaja kosong sampai ada provider yang lolos audit izin otomatis. */
export function getProductionProviders(): MarketDataProvider[] {
  return [];
}

export interface ResolvedProviders {
  active: MarketDataProvider[];
  audit: ProviderAuditEntry[];
}

export function resolveProviders(override?: MarketDataProvider[]): ResolvedProviders {
  const audit = getProviderAudit();
  if (override && override.length > 0) {
    for (const provider of override) {
      audit.push({
        id: provider.id,
        label: provider.label,
        operator: provider.label,
        status: 'ACTIVE',
        dataTypes: [...provider.dataTypes],
        termsUrl: provider.termsUrl,
        reason: 'Provider uji/terkonfigurasi aktif.',
      });
    }
    return { active: [...override], audit };
  }
  return { active: getProductionProviders(), audit };
}
