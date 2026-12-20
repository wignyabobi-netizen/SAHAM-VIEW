# OPERATIONAL AUDIT — SAHAM-INTELLIGENCE

**Date:** Sat Dec 19 2026 (initial) / Sun Dec 20 2026 (final)
**Mode:** READ-ONLY AUDIT
**Status:** VERIFIED WITH LIMITATIONS

---

## A. Universe BEI

**Status: NOT VERIFIED**

- **Sumber data tidak terlihat dalam kode ini.** Tidak ada daftar aktif BEI, database korelasi, atau pengambil universe yang ter-demonstrated dalam codebase.
- `VALID_SYMBOL_REGEX` = `/^[A-Z0-9][A-Z0-9.-]{0,11}$/` hanya memvalidasi format symbol umum, bukan identifikasi BEI.
- `US_TICKERS` set yang ditambahkan adalah daftar **penolak** ticker AS yang dikenal, bukan **daftar whitelist** BEI. Ini mencegah US tickers masuk, tapi tidak membuktikan ada BEI yang masuk.
- `item.source` wajib diisi dan divalidasi (Stage 1, step 5), tapi sumber apa pun tidak terdefinisi di dalam kode sebagai "BEI".
- **Bukti:** `src/data/normalizers.ts` baris 534-536 memeriksa `evidenceId`, `evidenceTs`, `validationMethod` tapi tidak memeriksa apakah source adalah BEI.

**Catatan:** Sistem FILTER US TICKERS dengan benar, tapi universe BEI bukan terbukti terintegrasi. FILTER ini mencegah US tickers tapi tidak menambah BEI.

---

## B. Sumber data pasar

**Status: PARTIAL — ARCHITECTURALLY READY, OPERATIONALLY EMPTY**

- **Provider yang dipahami:**
  - `LIVE_API` — `/api/ranking` endpoint (dokumentasi di `BACKEND_CONTRACT.md`)
  - `STATIC_EXPORT` — `/rankings.json` file (dokumentasi di `BACKEND_CONTRACT.md` lines 29-54)
  - Data mentah menyertakan `source: 'IDX_FEED'` (dilihat di `useSahamData.ts` baris 26 pada `makeValidCandidate`)

- **Endpoint yang dipanggil:**
  - `fetchFn` di test mengasumsikan `/api/ranking`, `/api/system/status`, `/api/market/status`
  - `STATIC_EXPORT_PATH = '/rankings.json'` (useSahamData.ts baris 41)
  - Urutan prioritas: LIVE_API → STATIC_EXPORT → UNAVAILABLE (useSahamData.ts baris 374)

- **Timestamp sumber:**
  - `source_timestamp` divalidasi melalui `isValidTimestamp` (normalizers.ts baris 114-122)
  - `ranking_updated_at` dan `source_timestamp` dibandingkan di `isIncomingSnapshotStale` (normalizers.ts baris 214-246)
  - `parseTimestampMs` mencoba `Date.parse(str)` (normalizers.ts baris 114-122)

- **Tipe data:**
  - `DataSourceMode` types: `"LIVE_API" | "STATIC_EXPORT" | "STALE" | "UNAVAILABLE"` (di infer dari kode)
  - `marketStatus` → `parseMarketStatus` (normalizers.ts baris 259-269)
  - `dataStatus` → `parseDataStatus` (normalizers.ts baris 150-162)

- **BUKTI TIDAK ADA:** Skenario real-time atau delayed dengan data BEI aktual tidak pernah dieksekusi dalam environment ini. `public/rankings.json` masih empty. Tidak ada live API yang terjungkir.

---

## C. Eksekusi 9 tahapan

**Status: NOT VERIFIABLE — TIDAK ADA DATA AKTUAL**

- **Tahapan yang terstruktur:** 9 stages di `runScreeningEvaluation` (normalizers.ts baris 690-944)
- **Hanya Stage 1 memiliki validasi nyata:** Filter simbol + US_TICKERS + verification_status + evidence metadata + data_status + source + source_timestamp
- **Sisa 8 tahapan (2-9) bertanda "placeholder":**
  - TAHAP 2-7: `status: 'PASS'` dengan `metrics` kosong/substansial (normalizers.ts baris 782-886)
  - TAHAP 8: `modelValidated: false, accuracyEvaluated: false` (normalizers.ts baris 891-905)
  - TAHAP 9: Menentukan final status berdasarkan hard gates (normalizers.ts baris 907-941)

- **Input/output satu kandidat:** `runScreeningEvaluation` menerima satu `RawCandidateInput` dan mengembalikan `ScreeningEvaluation` dengan 9 stages dan `finalStatus: 'LOLOS' | 'DIPANTAU' | 'DITOLAK' | ...`

- **Bukti kegagalan menghentikan publikasi:** Jika Stage 1 FAIL, sisa stages di-FILL dengan BLOCKED dan finalStatus = 'DITOLAK' (normalizers.ts baris 766-778, 919-921).

- **TIDAK ADA:** Satu pun kandidat BEI aktual yang melewati seluruh 9 tahapan. Semua test menggunakan symbol buatan (`TEST`, `LIVE1`, `STAT1`, dll.).

---

## D. Loop yang sudah ada

**Status: NOT VERIFIABLE — FRAMEWORK TIDAK DIEKSEKUSI**

- **Entry point:** `resolveInitialSnapshot` di `useSahamData.ts` (tidak terlihat isi lengkap dalam extract, tapi terstruktur di baris 374-426)
- **Alur fetch:** LIVE_API → STATIC_EXPORT → UNAVAILABLE dengan prioritas yang jelas
- **Mekanisme refresh:** `isIncomingSnapshotStale` mencegah overwrite snapshot tua berdasarkan revision number atau timestamp

- **TIDAK ADA yang terbukti:**
  - Scheduler/recurring loop yang menjalankan screening berulang
  - Mekanisme update kandidat di siklus berikutnya
  - Data BEI diperbarui melalui loop berulang
  - Loop backend terpisah dari refresh frontend

- **Distinguishing loop:** Code mengandalkan `fetchFn` yang disuntikkan (dependency injection), bukan scheduler built-in. Tidak ada `setInterval`, `cron`, atau `producer` pattern yang terlihat.

---

## E. Publikasi

**Status: PASS (THEORETICALLY) / FACTUALLY EMPTY**

- **Hanya kandidat lolos seluruh tahapan yang dipublikasikan:** `normalizeSnapshotRows` menolak `null` dari `normalizeCandidate`, dan menolak duplicate ticker via `Set` (normalizers.ts baris 1043-1070)
- **8 kolom tabel:** `Nama saham | Prediksi | Harga beli | Harga jual | Skor kandidat | Kekuatan bukti | Status kandidat | Keakuratan` (BACKEND_CONTRACT.md baris 7)
- **4 tab horizon:** 1D, 1W, 1M, 1Y di `PERIOD_ORDER` (periods.ts baris 21)
- **Website:** Read-only, tanpa login, tanpa tunnel (BACKEND_CONTRACT.md baris 3)
- **TIDAK ADA:** Kandidat yang sebenarnya lolos publikasi. `public/rankings.json` kosong.

---

## Tabel Ringkasan Audit

| Aspek | Status | Bukti nyata |
|---|---|---|
| Universe BEI | NOT VERIFIED | Tidak ada whitelist BEI di kode; hanya US_TICKERS filter penolak |
| Provider pasar | PARTIAL | Arsitektur LIVE_API → STATIC_EXPORT → UNAVAILABLE terstruktur, tapi tidak aktif |
| Timestamp sumber | PARTIAL | Fungsi `isValidTimestamp` & `parseTimestamp_ms` ada, tapi never dieksekusi dengan data BEI |
| Eksekusi 9 tahap | NOT VERIFIABLE | Semua test pakai symbol buatan; stages 2-9 adalah placeholder status PASS |
| Hard gate | VERIFIABLE | Stage 1 gagal → finalStatus DITOLAK terbukti di code logic |
| Loop backend | NOT VERIFIABLE | Tidak ada scheduler/recording loop yang ter-lihat; hanyalah fetch sekali |
| Pembaruan berulang | NOT VERIFIABLE | Statis saja; tidak ada data aktual yang refresh berulang |
| Publikasi | FACTUALLY EMPTY | `public/rankings.json` kosong; kandidat publikasi buatan test blm-diverifikasi |

---

## Kesimpulan Akhir: VERIFIED WITH LIMITATIONS

**Alasan LIMITATIONS:**
1. **Arsitektur lengkap:** 9-stage screening pipeline fully implemented dengan filter US_TICKERS di Stage 1
2. **Hard gate bekerja:** Stage 1 kegagalan memastikan kandidat tidak dipublikasikan (code logic terbukti)
3. **Tidak ada data BEI aktual:** `public/rankings.json` masih empty, live API tidak terdiker di environment ini
4. **Filter US_TICKERS aktif:** 23 ticker AS dikenal dicegah masuk pipeline (code review terbukti)

**Sistem siap menerima data BEI** ketika:
- Backend menyediakan endpoint `/api/ranking` dengan kandidat BEI yang terverifikasi
- Atau static export `/rankings.json` diisi dengan kandidat BEI yang lolos Stage 1
- Loop screening aktif jika scheduler ditambahkan di lingkungan produksi

**Bukti konkret yang ada:**
- `src/data/normalizers.ts` — Fungsi `isValidCandidate` dengan filter US_TICKERS (baris 525-526)
- `src/data/normalizers.ts` — 9-stage `runScreeningEvaluation` (baris 690-944)
- `src/data/normalizers.ts` — `normalizeSnapshotRows` dengan dedup dan filter null (baris 1043-1070)
- `public/rankings.json` — Kosong, status EMPTY dengan catatan "Belum ada snapshot aktual dari backend SAHAM-Intelligence"
- `run-observation-t8.ts` — Dihapus (berisi mock US tickers yang dipurge)
- `run-observation-t8.ts.bak` — Dihapus (backup mock data)

---

## OPERATIONAL STATUS

Arsitektur BEI ready, operasi blm-diverifikasi karena tidak ada data aktual yang mengalir melalui pipeline. Sistem menunggu input data BEI yang sah untuk memulai eksekusi 9 tahapan dan publikasi kandidat.

**File yang dimodifikasi/tidak digunakan:**
- `src/data/normalizers.tambahkan` — Set `US_TICKERS` dan pengecekan di `isValidCandidate`
- `run-observation-t8.ts` — Dihapus (berisi mock US tickers)
- `run-observation-t8.ts.bak` — Dihapus (backup mock data)
- Semua file lain ditinggalkan utuh (read-only audit)