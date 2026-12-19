# SAHAM-VIEW Static Export & Four-Period Backend Contract

SAHAM-VIEW adalah website publik **read-only** yang dapat dibuka dari HP, tablet, maupun laptop tanpa login, tanpa tunnel (`OpenTunnel`, `Cloudflare Tunnel`, `localhost.run`, `ngrok`), dan tanpa koneksi ke `127.0.0.1` komputer pengunjung.

## Empat Periode Prediksi & Aturan Seleksi Internal

| Kode Periode | Label Publik | Target Perubahan Harga Minimum (Internal) |
| --- | --- | ---: |
| `1D` | `1 hari` | `2%` |
| `1W` | `1 minggu` | `5%` |
| `1M` | `1 bulan` | `10%` |
| `1Y` | `1 tahun` | `20%` |

- Rumus dasar target perubahan harga: `((sell_price - buy_price) / buy_price) * 100`.
- Jika `transaction_costs` (`buy_fee_pct`, `sell_fee_pct`) tersedia dari backend, perhitungan kelayakan memperhitungkan biaya transaksi tersebut. Frontend tidak mengarang tarif biaya broker bila tidak dikonfigurasi.
- Target minimum bersifat **aturan seleksi internal** dan **tidak ditampilkan** pada tabel publik. Target tersebut adalah estimasi model, bukan jaminan keuntungan.
- Kandidat di bawah ambang minimum periode terkait otomatis ditolak dari ranking periode tersebut.
- Keempat periode dipisahkan secara ketat dan memiliki ranking, harga target, serta evaluasi keakuratan masing-masing.
- Urutan ranking **tidak pernah** ditentukan semata-mata oleh besarnya persentase target perubahan harga: frontend mempertahankan urutan `period_rank`/`rank` dari backend bila lengkap & unik, atau mengurutkan berdasarkan indikator kualitas model (`score` → keakuratan historis terverifikasi horizon sama → `risk_reward` → `backendRank` → ticker).

## Kolom Tabel Publik (6 Kolom)

`Ranking | Nama saham | Prediksi | Harga beli | Harga jual | Keakuratan`

- Tidak ada kolom `Potensi Profit`.
- Tidak ada rumus internal atau ambang target minimum pada tabel publik.
- Bila bukti keakuratan historis belum lengkap, belum jatuh tempo, atau berbeda horizon dari periode prediksi, frontend menampilkan `DATA BELUM MENCUKUPI` (internal: `BELUM TERUKUR`).

## Prioritas Pengambilan Data Frontend

1. **Prioritas 1 — Live API (same-origin, opsional)**: `/api/ranking`, `/api/system/status`, `/api/market/status`, `/health`, serta SSE `/api/ranking/stream`. Indikator: `DATA LIVE API`.
2. **Prioritas 2 — Ekspor Statis (`/rankings.json`)**: Jika API tidak tersedia, gagal, 404, atau mengembalikan HTML SPA, frontend membaca `/rankings.json`. Tidak membuka SSE, tidak melabeli `LIVE` (`LIVE_VERIFIED` disanitasi menjadi `HISTORICAL`), dan mempertahankan `supervisor_status: "UNKNOWN"`. Indikator: `DATA EKSPOR STATIS` / `DATA BELUM TERSEDIA` / `DATA KEDALUWARSA`.
3. **Prioritas 3 — Tidak Tersedia**: Jika `/rankings.json` hilang (404) atau JSON rusak, tampilkan state kosong jujur beserta pesan error.

## Format `public/rankings.json` untuk OpenCode

```json
{
  "ranking": [],
  "ranking_by_period": {
    "1D": [],
    "1W": [],
    "1M": [],
    "1Y": []
  },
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

Catatan:
- `ranking_by_period` diprioritaskan jika tersedia. Jika backend hanya mengirim `ranking: [...]`, setiap kandidat wajib membawa `prediction_period` (alias: `period`, `horizon`) agar masuk ke periode yang benar. Kandidat tanpa periode valid tidak dimasukkan ke tabel periode mana pun.
- `meta.transaction_costs` (opsional): `{ "buy_fee_pct": <number>, "sell_fee_pct": <number> }`. Bila tidak disediakan, jangan mengisi angka fiktif.

## Field Kandidat

### Wajib
- `symbol` (`string`, regex `^[A-Z0-9][A-Z0-9.-]{0,11}$`)
- `prediction_period` (`1D` | `1W` | `1M` | `1Y`; alias: `period`, `horizon`)
- `buy_price`, `sell_price` (JSON `number` positif — bukan string berformat seperti `"9.800"`)
- `verification_status` (`VERIFIED` | `TERVERIFIKASI` | `PASSED_VERIFICATION` | `VERIFICATION_PASSED`)
- `verification_evidence_id`, `verification_timestamp` (ISO-8601), `validation_method`
- `data_status` (`LIVE_VERIFIED` hanya Live API, `DELAYED`, `END_OF_DAY`, `HISTORICAL`; tolak `STALE`, `INVALID`, `UNAVAILABLE`, `UNKNOWN`)
- `source`, `source_timestamp` (ISO-8601)

### Opsional & Anti-Leakage
- `company_name` (`string | null`)
- `period_rank` / `rank` (JSON integer positif)
- `score` (JSON `number`), `risk_reward` (JSON `number` positif)
- `prediction_timestamp` / `predicted_at` (ISO-8601)
- `reference_price_timestamp` (ISO-8601; bila `> prediction_timestamp`, kandidat ditolak karena kebocoran harga masa depan)
- `maturity_timestamp` / `due_at` (ISO-8601; bila `> accuracy_evaluated_at`, keakuratan belum dihitung)
- `evaluation_outcome` (`PENDING` / `OPEN` / `NOT_DUE` / `BELUM_JATUH_TEMPO` tidak dihitung sebagai hasil aktual)
- `buy_fee_pct`, `sell_fee_pct` (JSON `number` non-negatif `< 50`)
- `ranking_change` (`NEW` | `NAIK` | `TURUN` | `STABIL` | `REMOVED` atau delta)
- `ranking_reason` (`string | null`)

## 10 Syarat Bukti Keakuratan (Mekanisme Lama Dipertahankan)

Frontend selalu menampilkan `DATA BELUM MENCUKUPI` (internal `BELUM TERUKUR`) kecuali seluruh syarat berikut valid dan konsisten:
1. `accuracy`: JSON `number` (`0..1` atau `0..100`)
2. `evaluation_status`: `VALID` | `VERIFIED` | `EVALUATED` | `OUT_OF_SAMPLE_VALID` | `PASSED`
3. `accuracy_method`: `string`
4. `accuracy_validation_id`: `string`
5. `accuracy_horizon`: `string` dan **harus sesuai dengan periode prediksi kandidat**
6. `dataset_reference`: `string`
7. `accuracy_evaluated_at`: ISO-8601 valid
8. `leakage_free` (atau `no_lookahead_bias`): `true`
9. `horizon_reached`: `true`
10. `accuracy_sample_size > 0`, `successful_sample_count >= 0`, `failed_sample_count >= 0`, `successful + failed === sample_size`, selisih konsistensi `<= 0.5%`.
