# SAHAM-VIEW Backend Contract

Kontrak ini mendefinisikan data yang benar-benar dibutuhkan frontend `SAHAM-VIEW` dari backend `SAHAM-Intelligence` (default dev proxy: `http://127.0.0.1:31419`, production: same-origin).

Frontend tidak membuat data default atau bukti palsu. Field yang belum tersedia di backend ditandai `BACKEND_REQUIREMENT`.

## Endpoints

- `GET /api/ranking` — Snapshot daftar kandidat kanonis (`{ ranking, meta }`).
- `GET /api/ranking/:symbol` — Detail satu kandidat (opsional untuk `ranking_reason`).
- `GET /api/system/status` — Status supervisor (`supervisor_status`, `data_source_status`).
- `GET /api/market/status` — Status pasar BEI (`market_status`, `data_status`, `source_timestamp`).
- `GET /health` — Health check layanan HTTP backend.
- `GET /api/ranking/stream` — Server-Sent Events (SSE) untuk pembaruan inkremental.

## 1. Field Wajib per Kandidat

| Field | Tipe | Catatan |
| --- | --- | --- |
| `symbol` | `string` | Valid ticker (`^[A-Z0-9][A-Z0-9.-]{0,11}$`). |
| `verification_status` | `string` | Hanya `VERIFIED`, `TERVERIFIKASI`, `PASSED_VERIFICATION`, `VERIFICATION_PASSED` yang diterima. `ACTIVE` saja ditolak. `BACKEND_REQUIREMENT` |
| `data_status` | `string` | Lihat bagian **Status Data**. `BACKEND_REQUIREMENT` |
| `source` | `string` | Sumber data yang dapat ditelusuri. |
| `source_timestamp` | `string` | ISO-8601 / timestamp yang dapat diparse `Date.parse()`. (Fallback alias: `timestamp`.) `BACKEND_REQUIREMENT` |

## 2. Field Opsional per Kandidat

- `rank`: `number` (integer positif dari Dynamic Ranking Engine; frontend tidak menghitung ulang ranking).
- `company_name`: `string | null`.
- `market_price`, `buy_price`, `sell_price`: JSON `number` positif (bukan string terformat seperti `"9.800"`). Jika tidak valid/null, frontend menampilkan `—`.
- `lot_buy`, `lot_sell`: JSON `number` integer `>= 0`. Jika tidak valid/null, frontend menampilkan `—`.
- `net_return`: JSON `number` (rasio `-1..1` atau persen).
- `risk_reward`: JSON `number` positif.
- `ranking_change`: `NEW` | `NAIK` | `TURUN` | `STABIL` | `REMOVED` atau angka delta rank.
- `ranking_reason`: `string | null` (ditampilkan polos saat baris dibuka; alias: `analysis_summary`, `reason`, `description`, `summary`, `catalyst`, `notes`).
- `fetch_timestamp`: `string | null` (waktu pengambilan oleh collector). `BACKEND_REQUIREMENT`

## 3. Field Bukti Verifikasi (`BACKEND_REQUIREMENT`)

Kandidat ditolak jika salah satu field berikut kosong atau tidak valid:

- `verification_evidence_id`: `string`
- `verification_timestamp`: `string` (ISO-8601 valid)
- `validation_method`: `string`

## 4. Field Bukti Accuracy (`BACKEND_REQUIREMENT`)

Frontend **selalu menampilkan `BELUM TERUKUR`** kecuali seluruh 10 syarat berikut terpenuhi dan konsisten:

- `accuracy`: JSON `number` (`0..1` atau `0..100`), konsisten dengan `successful_sample_count / accuracy_sample_size`.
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
- `strategy_version`: `string | null` (opsional direkomendasikan).

## 5. Status Data

- Diizinkan tampil (dengan verifikasi lengkap): `LIVE_VERIFIED`, `DELAYED`, `END_OF_DAY`, `HISTORICAL`.
- Ditolak dari tabel ranking: `STALE`, `INVALID`, `UNAVAILABLE`, nilai tidak dikenal.

## 6. Meta Status

Empat status independen (tidak digabung):

- `supervisor_status`: `RUNNING` | `STOPPED` | `STANDBY` | `PAUSED` | `UNKNOWN`
- `streamConnectionStatus` (diatur frontend): `CONNECTING` | `CONNECTED` | `RECONNECTING` | `DISCONNECTED` | `OFFLINE`
- `market_status`: `OPEN` | `CLOSED` | `PRE_OPEN` | `PRE_CLOSE` | `SUSPENDED` | `UNKNOWN`
- `data_status`: lihat bagian 5
- `ranking_updated_at`: `string | null`
- `source_timestamp`: `string | null`
- `active_candidates`: integer `>= 0` (frontend tetap menghitung jumlah terverifikasi sendiri)
- `ranking_revision` (atau `revision`): integer monoton naik untuk mencegah snapshot lama menimpa yang lebih baru (`BACKEND_REQUIREMENT`).

## 7. Format SSE (`/api/ranking/stream`)

Frontend mendengarkan event:
- `message`, `ranking`, `update`: JSON payload `{ ranking: [...], meta: {...}, revision: N }` atau array kandidat.
- `status`: JSON metadata status `{ supervisor_status, market_status, data_status, ranking_updated_at }`.
- Gunakan field `id:` di SSE frame untuk deduplikasi event dan urutan revisi.

## 8. Contoh Payload Kosong

```json
{
  "ranking": [],
  "meta": {
    "supervisor_status": "STOPPED",
    "market_status": "CLOSED",
    "data_status": "UNAVAILABLE",
    "ranking_updated_at": null,
    "source_timestamp": null,
    "active_candidates": 0
  }
}
```
