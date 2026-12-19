# SAHAM-VIEW Static Export & Backend Contract

SAHAM-VIEW adalah website publik **read-only** yang dapat dibuka dari HP, tablet, maupun laptop tanpa login, tanpa tunnel (`OpenTunnel`, `Cloudflare Tunnel`, `localhost.run`, `ngrok`), dan tanpa koneksi ke `127.0.0.1` komputer pengunjung.

## Prioritas Pengambilan Data Frontend

1. **Prioritas 1 — Live API (same-origin, opsional)**: `/api/ranking`, `/api/system/status`, `/api/market/status`, `/health`, serta SSE `/api/ranking/stream`. Hanya aktif jika endpoint mengembalikan JSON valid dengan struktur kanonis. Indikator: `DATA LIVE API`.
2. **Prioritas 2 — Ekspor Statis (`/rankings.json`)**: Jika API tidak tersedia, gagal, mengembalikan HTTP 404, atau respons HTML (SPA rewrite), frontend otomatis membaca `/rankings.json`.
   - Tidak membuka koneksi SSE.
   - Tidak melabeli data statis sebagai `LIVE` (`LIVE_VERIFIED` otomatis disanitasi menjadi `HISTORICAL`).
   - Mempertahankan `supervisor_status: "UNKNOWN"` apa adanya.
   - Menerapkan validasi kandidat dan bukti akurasi 10 syarat yang sama ketatnya.
   - Indikator: `DATA EKSPOR STATIS` (atau `DATA BELUM TERSEDIA` jika kosong / `UNAVAILABLE`, atau `DATA KEDALUWARSA` jika `STALE`).
3. **Prioritas 3 — Tidak Tersedia**: Jika `/rankings.json` tidak ada (404) atau JSON rusak/tidak valid, tampilkan state kosong beserta pesan error yang jujur. Indikator: `DATA BELUM TERSEDIA`.

## Format `public/rankings.json` untuk OpenCode

File awal berada di `public/rankings.json` (saat build disalin Vite ke `dist/rankings.json`).

### Payload Kosong Awal (Honest Empty State)

```json
{
  "ranking": [],
  "meta": {
    "supervisor_status": "UNKNOWN",
    "market_status": "UNKNOWN",
    "data_status": "UNAVAILABLE",
    "ranking_updated_at": null,
    "source_timestamp": null,
    "active_candidates": 0
  },
  "export": {
    "mode": "STATIC_EXPORT",
    "status": "EMPTY",
    "exported_at": null,
    "note": "Belum ada snapshot aktual dari backend SAHAM-Intelligence."
  }
}
```

### Struktur Blok `export`

| Field | Tipe | Catatan |
| --- | --- | --- |
| `mode` | `string` | Wajib `"STATIC_EXPORT"`. |
| `status` | `string` | `"EMPTY"` jika belum ada snapshot, `"READY"` / `"SNAPSHOT"` jika berisi data aktual. |
| `exported_at` | `string \| null` | Timestamp ISO-8601 aktual saat OpenCode mengekspor file. Jika belum ada ekspor, isi `null` (frontend tidak akan mengarang waktu). |
| `note` | `string \| null` | Catatan singkat yang jujur tentang kondisi snapshot. |

## Alur Pembaruan Data Statis (Wajib Redeploy)

Data statis **tidak diperbarui otomatis** dari database lokal pengguna. Alurnya:

1. OpenCode mengekspor snapshot terverifikasi dari backend/database `SAHAM-Intelligence` ke format JSON di atas.
2. Simpan hasil ekspor ke `public/rankings.json` di repository `SAHAM-VIEW` (branch `main`).
3. Commit dan push perubahan ke GitHub.
4. Vercel melakukan rebuild otomatis dari `main` dan menyajikan `dist/rankings.json` dengan header `Cache-Control: public, max-age=0, must-revalidate`.
5. Semua pengunjung (HP, tablet, laptop) menerima snapshot terbaru saat memuat atau menyegarkan halaman.

## Keamanan & Batasan Publik

- Jangan menyertakan credential, API key, token, atau file database lokal (`.db`, `.sqlite`) ke `public/rankings.json` maupun repository.
- Jangan menanamkan URL `127.0.0.1` atau `localhost` ke kode production (`src/`). Proxy lokal hanya aktif saat development lewat `VITE_API_PROXY_TARGET` (`npm run dev:local`).
- Tidak ada endpoint tulis, kontrol supervisor, login pengunjung, atau data saham contoh.

## Endpoints Live API (Opsional, Same-Origin)

- `GET /api/ranking` — Snapshot daftar kandidat kanonis (`{ ranking, meta }`).
- `GET /api/ranking/:symbol` — Detail satu kandidat (tidak dipanggil dalam mode ekspor statis).
- `GET /api/system/status` — Status supervisor (`supervisor_status`, `data_source_status`).
- `GET /api/market/status` — Status pasar BEI (`market_status`, `data_status`, `source_timestamp`).
- `GET /health` — Health check layanan HTTP backend.
- `GET /api/ranking/stream` — Server-Sent Events (SSE) hanya untuk mode Live API.

## 1. Field Wajib per Kandidat

| Field | Tipe | Catatan |
| --- | --- | --- |
| `symbol` | `string` | Valid ticker (`^[A-Z0-9][A-Z0-9.-]{0,11}$`). |
| `verification_status` | `string` | Hanya `VERIFIED`, `TERVERIFIKASI`, `PASSED_VERIFICATION`, `VERIFICATION_PASSED` yang diterima. `ACTIVE` saja ditolak. |
| `data_status` | `string` | Diizinkan: `LIVE_VERIFIED` (hanya Live API), `DELAYED`, `END_OF_DAY`, `HISTORICAL`. Ditolak: `STALE`, `INVALID`, `UNAVAILABLE`, `UNKNOWN`. |
| `source` | `string` | Sumber data yang dapat ditelusuri. |
| `source_timestamp` | `string` | ISO-8601 valid (`Date.parse()`). Fallback alias: `timestamp`. |

## 2. Field Bukti Verifikasi (Wajib)

- `verification_evidence_id`: `string`
- `verification_timestamp`: `string` (ISO-8601 valid)
- `validation_method`: `string`

## 3. Field Bukti Accuracy (10 Syarat Wajib)

Frontend **selalu menampilkan `BELUM TERUKUR`** kecuali seluruh syarat terpenuhi dan konsisten:

- `accuracy`: JSON `number` (`0..1` atau `0..100`), konsisten dengan `successful_sample_count / accuracy_sample_size` (toleransi `0.5%`).
- `evaluation_status`: `VALID` | `VERIFIED` | `EVALUATED` | `OUT_OF_SAMPLE_VALID` | `PASSED`.
- `accuracy_method`: `string`.
- `accuracy_validation_id`: `string`.
- `accuracy_horizon`: `string`.
- `dataset_reference`: `string`.
- `accuracy_evaluated_at`: `string` (ISO-8601 valid).
- `accuracy_sample_size`: integer `> 0`.
- `successful_sample_count`: integer `>= 0`.
- `failed_sample_count`: integer `>= 0` dengan `successful_sample_count + failed_sample_count === accuracy_sample_size`.
- `leakage_free` (atau `no_lookahead_bias`): `true`.
- `horizon_reached`: `true`.

## 4. Field Opsional per Kandidat

- `rank`: JSON integer positif (frontend mempertahankan urutan backend).
- `buy_price`, `sell_price`, `market_price`: JSON `number` positif (bukan string seperti `"9.800"`).
- `lot_buy`, `lot_sell`: JSON integer `>= 0`.
- `ranking_change`: `NEW` | `NAIK` | `TURUN` | `STABIL` | `REMOVED` atau delta rank.
- `ranking_reason`: `string | null` (ditampilkan polos saat baris diklik/dibuka).
- `fetch_timestamp`: `string | null`.
- `strategy_version`: `string | null`.
- `revision` / `ranking_revision`: integer monoton naik untuk mencegah snapshot lama menimpa snapshot baru.

## 5. Catatan Struktur Root & GitHub Actions

Struktur repository menggunakan **root directory** (tidak ada folder `frontend/`).

- `package.json`, `package-lock.json`, `index.html`, `vite.config.ts`, `vercel.json`, `src/`, dan `public/rankings.json` semuanya berada di root.
- File `.github/workflows/deploy.yml` **tidak ada** di workspace AI Studio ini. Jika file tersebut masih ada di GitHub dan sebelumnya memakai `working-directory: frontend`, ubah agar memakai root (`.`), Node `22`, `cache-dependency-path: package-lock.json`, `npm ci`, `npm run build`, output `./dist`, dan sertakan trigger `public/**` serta `vercel.json` — atau hapus jika deployment hanya melalui Vercel agar tidak membingungkan dengan dua hosting.
