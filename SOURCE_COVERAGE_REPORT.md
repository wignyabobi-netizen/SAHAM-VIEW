# Laporan Cakupan Sumber Data Publik SAHAM-Intelligence

Tanggal audit: 20 Desember 2026. Audit dilakukan dari runtime pengembangan OpenCode dengan permintaan HTTP publik tanpa login, API key, langganan, CAPTCHA, atau bypass proteksi. Tidak ada data pasar yang disimpan permanen; backend produksi memproses setiap permintaan secara on-demand dan mengembalikan `Cache-Control: no-store`.

## Kesimpulan Audit

**Tidak ada sumber data pasar (OHLCV saham harian 5 tahun + IHSG + universe BEI terverifikasi) publik yang memenuhi seluruh syarat: boleh diakses otomatis menurut ToS/robots, tanpa API key/langganan, tanpa bypass proteksi, dan cakupan datanya cukup untuk 9 tahap screening serta 4 horizon.**

Karena itu:

- Production collector memakai **provider adapter** (`api/_lib/providers.ts`). Registry production `getProductionProviders()` sengaja **kosong** sampai ada provider yang lolos audit izin dan cakupan.
- Semua endpoint `/api/ranking` (termasuk `?limit=24&offset=...` dan `?cursor=...`) dan `/api/ranking/:symbol` mengembalikan **HTTP 503 `UNAVAILABLE`** dengan alasan jujur, `ranking: []`, `ranking_by_period` kosong untuk 4 horizon, dan `coverage.status: "UNAVAILABLE"`. Tidak ada data karangan/seed.
- Yahoo Finance, StockAnalysis, Google News RSS, Stooq, Investing.com, Invezgo, TradingView, dan dataset statis GitHub **tidak dipanggil** oleh production collector.
- Pipeline 9 tahap, 4 horizon, ambang (`1D` 2%, `1W` 5%, `1M` 10%, `1Y` 20%), hard gate, pagination, retry, dan frontend cycle tetap diuji memakai provider fixture in-memory khusus test.

## Ringkasan Status Akses

| Sumber | URL contoh | Status akses | Jenis data | Keputusan production |
| --- | --- | --- | --- | --- |
| IDX Official (`idx.co.id`) | `https://www.idx.co.id/` | 403 Cloudflare challenge | Universe resmi, ringkasan perdagangan, IHSG | **DISABLED** — bypass dilarang; daftar resmi tidak pernah terverifikasi |
| Yahoo Finance Chart API | `https://query1.finance.yahoo.com/v8/finance/chart/BBRI.JK?range=5y&interval=1d` | 200 tanpa login | OHLCV harian 5y + metadata | **DISABLED** — ToS melarang pengumpulan otomatis tanpa izin; dilarang instruksi proyek; kode Yahoo dihapus dari production |
| StockAnalysis.com | `https://stockanalysis.com/list/indonesia-stock-exchange/`, `https://stockanalysis.com/quote/idx/BBRI/history/` | 200 tanpa login | Daftar 500 baris, fundamental TTM, histori harga | **DISABLED** — histori publik yang diuji hanya ~6 bulan (131 bar), tidak cukup untuk horizon `1Y`/backtest 5 tahun; ToS automated access ambigu; 500 baris bukan bukti seluruh BEI |
| Stooq | `https://stooq.com/` | Halaman verifikasi JavaScript (proof-of-work) | OHLCV | **DISABLED** — `robots.txt` `User-agent: * Disallow: /`; akses otomatis butuh bypass |
| Investing.com | `https://www.investing.com/` | 403 | OHLCV | **DISABLED** — akses otomatis ditolak |
| Invezgo IDX API | `https://invezgo.com/data-api-saham-indonesia` | Berbayar, wajib API key | OHLCV, IHSG | **DISABLED** — melanggar larangan API key/langganan |
| data.go.id | `https://data.go.id/` | 200 | Dataset umum | **DISABLED** — tidak menyediakan OHLCV saham harian/IHSG |
| Google News RSS | `https://news.google.com/rss/search?q=BBRI+saham&hl=id&gl=ID&ceid=ID:id` | 200 tanpa login | Judul/tautan/tanggal berita | **DISABLED** — hanya berita, bukan harga; tanpa sumber harga sah tidak dapat menjalankan screening |
| TradingView | `https://www.tradingview.com/` | Tidak diakses | - | **DISABLED** — dilarang instruksi proyek, tidak pernah discraping |
| Dataset statis GitHub | Berbagai repositori | Bervariasi | OHLCV historis/IHSG | **DISABLED** — lisensi bervariasi, tidak terbarui EOD/current, tidak mencakup seluruh universe aktif; data lama tidak boleh ditampilkan sebagai terbaru |
| Wikipedia | `https://id.wikipedia.org/` | 200 | Daftar entitas/simbol | **DISABLED** — hanya daftar universe, tanpa OHLCV/harga IHSG |

## Detail per Sumber

### 1. IDX Official (`idx.co.id`)
- **Akses terverifikasi**: halaman publik dan endpoint ringkasan perdagangan (`/primary/...`) merespons **HTTP 403 Cloudflare challenge**. `robots.txt` tidak dapat dipakai untuk verifikasi izin karena halaman juga terblokir challenge.
- **Keputusan**: tidak ada bypass Cloudflare/CAPTCHA/login. Daftar saham resmi BEI dan IHSG resmi tidak dapat diverifikasi langsung dari sumber resmi.
- **Implikasi**: jumlah saham aktif BEI sebenarnya **belum terverifikasi**; universe 500 baris dari pihak ketiga tidak boleh diklaim sebagai seluruh BEI.

### 2. Yahoo Finance Chart API
- **Akses terverifikasi (riset sebelumnya)**: chart saham `BBRI.JK` dan indeks `^JKSE` merespons 200 tanpa login; data berupa timestamp UNIX + open/high/low/close/volume harian.
- **ToS**: ketentuan Yahoo Finance melarang pengumpulan data otomatis tanpa izin, dan instruksi proyek melarang pemakaian Yahoo Finance untuk production tanpa izin. `quoteSummary` juga gagal 401 `Invalid Crumb`.
- **Keputusan**: **dihapus total dari production collector**. Tidak ada fetch, parser, atau label `YAHOO_FINANCE_CHART` pada respons production; provider audit mencatat status `DISABLED`.

### 3. StockAnalysis.com
- **URL daftar**: `https://stockanalysis.com/list/indonesia-stock-exchange/` (200). Data tertanam memuat **500 baris unik** (mulai BBCA hingga PTMR) dengan kolom nama, market cap, harga, perubahan, revenue. Ini **bukan** bukti seluruh saham aktif BEI.
- **URL histori**: `https://stockanalysis.com/quote/idx/BBRI/history/` (200). Data harga tertanam dalam satu segmen tanggal hanya memuat **~131 bar hari perdagangan** (sekitar 6 bulan, berakhir 2026-12-18) — tidak cukup untuk horizon `1Y` (butuh minimal 252+ bar dan backtest walk-forward 5 tahun). Parameter `?p=2`, `?range=5Y` mengembalikan ukuran halaman yang sama.
- **Robots/ToS**: `robots.txt` melarang `/e/`, `/p/`, dan beberapa bot. Halaman Terms of Use menyatakan akses otomatis/bot/scraper dilarang, dengan pengecualian crawler yang mengikuti robots.txt; pengecualian ini tidak jelas mencakup pengambilan data untuk produk komersial dan datanya pun tidak cukup untuk 4 horizon.
- **Keputusan**: **DISABLED** untuk production. Provider adapter dapat menerima provider baru bila ada izin tertulis/ToS yang jelas dan data historis cukup.

### 4. Stooq
- **Akses terverifikasi**: merespons halaman verifikasi JavaScript proof-of-work (SHA-256 challenge) yang bukan data pasar. `robots.txt` berisi `User-agent: *` `Disallow: /`.
- **Keputusan**: **DISABLED**; tidak ada upaya bypass challenge.

### 5. Investing.com
- **Akses terverifikasi**: permintaan publik ditolak **HTTP 403**.
- **Keputusan**: **DISABLED**.

### 6. Invezgo IDX API
- **Keterangan**: API berbayar dan mewajibkan API key/langganan.
- **Keputusan**: **DISABLED** karena instruksi melarang API key, langganan, atau akun baru.

### 7. data.go.id
- **Akses terverifikasi**: portal publik dapat diakses, tetapi tidak menyediakan dataset OHLCV saham harian/IHSG yang cukup untuk screening.
- **Keputusan**: **DISABLED**.

### 8. Google News RSS
- **Akses terverifikasi**: RSS berita dapat diakses (judul, tautan, `pubDate`), tetapi bukan data harga.
- **Keputusan**: **DISABLED** di production karena tanpa sumber harga sah, tahap screening tidak dapat dijalankan; berita saja tidak boleh menjadi dasar kandidat.

### 9. TradingView
- **Keputusan**: tidak pernah diakses/discraping karena dilarang instruksi proyek.

### 10. Dataset statis GitHub dan Wikipedia
- **Keputusan**: dataset statis tidak terbarui EOD/current, lisensi tidak seragam, dan tidak mencakup seluruh universe aktif; Wikipedia hanya daftar simbol tanpa harga. Keduanya **DISABLED**.

## Arsitektur Provider Adapter

- `api/_lib/providers.ts` mendefinisikan antarmuka `MarketDataProvider`: `fetchUniverse`, `fetchDailyBars`, `fetchIndexBars`, `fetchFundamentals`, `fetchNews`, plus metadata `id`, `label`, `dataTypes`, `termsUrl`.
- `getProviderAudit()` mengembalikan daftar sumber yang diaudit beserta status `DISABLED` dan alasannya. Daftar ini disertakan pada `meta.providers` di respons `/api/ranking`.
- `getProductionProviders()` mengembalikan array kosong. `resolveProviders(override)` hanya dipakai unit test untuk menyuntik provider fixture in-memory.
- 9 tahap screening di `api/_lib/screening.ts` tidak bergantung pada provider tertentu; label sumber pada kandidat diambil dari `input.source` (label provider aktif), bukan string Yahoo/StockAnalysis.
- Collector (`api/_lib/collector.ts`) mendukung pagination eksplisit `offset`, `limit` (1..40, default 24), dan `cursor` (`offset:<angka>`), validasi parameter (400), metadata `coverage` lengkap (`offset`, `limit`, `batch_requested`, `batch_processed`, `batch_failed`, `universe_total`, `has_more`, `next_offset`, `next_cursor`, `full_coverage`, `partial`, `error`, `note`), retry terbatas untuk 429/5xx/timeout dengan backoff, serta status jujur `PARTIAL`/`FULL_COVERAGE`/`UNAVAILABLE`.
- `full_coverage` hanya `true` bila batch dimulai dari offset 0, seluruh universe selesai diproses tanpa kegagalan; bukan klaim seluruh BEI di luar universe provider.

## Audit Hard Gate Tahap 4 (IHSG)

- Hard gate tahap 4 tetap mensyaratkan IHSG di atas SMA20 dan relative strength saham positif; ambang horizon tidak diubah (`1D` 2%, `1W` 5%, `1M` 10%, `1Y` 20%).
- Validasi IHSG ditambahkan: cukup bar (`>= max(20, days+1)`), urutan timestamp naik, candle OHLC valid, kesegaran bar terakhir `<= 10` hari dari `fetchedAt`, tanggal bar terakhir IHSG harus sama dengan tanggal bar terakhir saham (zona WIB), dan bar dasar periode harus selaras dengan tanggal saham.
- Kasus kegagalan diuji: IHSG di bawah SMA20 (`FAIL`), IHSG hilang/tidak cukup (`INSUFFICIENT_DATA`), IHSG kedaluwarsa >10 hari (`FAIL`), tanggal IHSG tidak konsisten (`INSUFFICIENT_DATA`), candle IHSG rusak (`FAIL`).

## Keterbatasan

1. **Tidak ada data pasar nyata di production** sampai provider yang lolos audit izin otomatis + cakupan tersedia. Endpoint mengembalikan `UNAVAILABLE` (503), bukan data karangan.
2. **Jumlah saham aktif BEI belum terverifikasi** dari sumber resmi karena akses IDX terblokir Cloudflare challenge. Angka 500 dari daftar pihak ketiga bukan klaim seluruh BEI.
3. **Status pasar** (`/api/market/status`) adalah perkiraan jam WIB Senin–Jumat dan tidak memuat kalender libur bursa resmi.
4. **Data EOD** (bila provider aktif kelak) bukan data real-time; status `END_OF_DAY`/`PUBLIC_EOD_SOURCE` tidak pernah dilabeli LIVE.
5. **Tidak ada penyimpanan permanen**: tidak ada database/KV/file ranking yang ditulis production; `public/rankings.json` kosong jujur; semua respons `Cache-Control: no-store`; log runtime hanya mencatat pesan error, bukan payload pasar lengkap.
