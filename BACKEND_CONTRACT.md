# SAHAM-VIEW Static Export & Four-Period Contract

SAHAM-VIEW adalah website publik **read-only** yang dapat dibuka dari HP, tablet, maupun laptop tanpa login, tanpa tunnel (`OpenTunnel`, `Cloudflare Tunnel`, `localhost.run`, `ngrok`), dan tanpa koneksi ke `127.0.0.1` komputer pengunjung.

## Kolom Tabel (8 Kolom)

`Nama saham | Prediksi | Harga beli | Harga jual | Skor kandidat | Kekuatan bukti | Status kandidat | Keakuratan`

- Tidak ada kolom `Ranking`.
- Tidak ada kolom `Analisis OpenCode`.
- Tidak ada kolom `Potensi Profit`.
- Tidak ada rumus internal atau ambang target minimum (`2%`, `5%`, `10%`, `20%`) pada tabel publik.
- Klik baris (atau `Enter`/`Space`) untuk membuka detail sumber, catatan kandidat bila tersedia, dan disclaimer estimasi model.

## Empat Periode Prediksi & Aturan Seleksi Internal

| Kode Periode | Label Publik | Target Perubahan Harga Minimum (Internal) |
| --- | --- | ---: |
| `1D` | `1 hari` | `2%` |
| `1W` | `1 minggu` | `5%` |
| `1M` | `1 bulan` | `10%` |
| `1Y` | `1 tahun` | `20%` |

- Rumus dasar target: `((sell_price - buy_price) / buy_price) * 100` (memperhitungkan `transaction_costs` bila disediakan backend).
- Urutan data per periode mengikuti `period_rank`/`rank` backend atau indikator kualitas (`score` → keakuratan terverifikasi horizon sama → `risk_reward` → `backendRank` → ticker), tidak semata-mata berdasarkan persentase target harga.
- Anti-leakage: `reference_price_timestamp > prediction_timestamp` ditolak.
- Keakuratan mempertahankan 10 syarat bukti lama + kecocokan horizon + pemeriksaan belum jatuh tempo.

## Format `public/rankings.json` (Kosong Jujur)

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
