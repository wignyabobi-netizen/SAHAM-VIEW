# SAHAM-VIEW Static Export, Four-Period & OpenCode Analysis Contract

SAHAM-VIEW adalah website publik **read-only** yang dapat dibuka dari HP, tablet, maupun laptop tanpa login, tanpa tunnel (`OpenTunnel`, `Cloudflare Tunnel`, `localhost.run`, `ngrok`), dan tanpa koneksi ke `127.0.0.1` komputer pengunjung.

## Status Integrasi OpenCode pada Repository Ini

Repository frontend `SAHAM-VIEW` **tidak memiliki runtime OpenCode maupun sesi AI internal** (dan sengaja tidak menjalankan sesi AI kedua). Integrasi dilakukan melalui **kontrak data terstruktur** dari sesi OpenCode / backend `SAHAM-Intelligence`:

1. **Ekspor Statis (`public/rankings.json`)**: OpenCode mengekspor narasi pada properti `opencode_analyses` (atau `analyses_by_prediction`, atau `opencode_analysis` di dalam kandidat).
2. **Live API / SSE (opsional, same-origin)**: Event SSE bernama `analysis` pada `/api/ranking/stream`, atau disertakan pada respons `/api/ranking`.
3. **Bridge lokal (`window.SahamIntelligence.applyAnalysis(...)`)**: Memungkinkan sesi OpenCode yang terhubung mendorong narasi terbaru tanpa mengubah harga beli, harga jual, skor, ranking, atau prediksi.

Bila narasi OpenCode belum tersedia untuk suatu kandidat, tabel wajib menampilkan **`Analisis belum tersedia`** (tidak pernah mengarang teks).

## Kolom Tabel Candidate Ranking (10 Kolom)

`Ranking | Nama saham | Prediksi | Harga beli | Harga jual | Skor kandidat | Kekuatan bukti | Status kandidat | Keakuratan | Analisis OpenCode`

- Tidak ada kolom `Potensi Profit`.
- Tidak ada rumus internal atau ambang target minimum (`2%`, `5%`, `10%`, `20%`) pada tabel publik.
- Narasi singkat di tabel dibatasi maksimal **4 kalimat**. Klik baris (atau `Enter`/`Space`) untuk membuka detail terstruktur tanpa berpindah halaman.

## Struktur Data Narasi OpenCode (`RawOpenCodeAnalysis`)

```json
{
  "prediction_id": "pred-20261219-bbca-1d",
  "symbol": "BBCA",
  "prediction_period": "1D",
  "source": "OPENCODE",
  "generated_at": "2026-12-19T02:10:00Z",
  "updated_at": "2026-12-19T02:15:00Z",
  "revision": 2,
  "summary": "Ringkasan 2-4 kalimat berdasarkan data aktual.",
  "detection_reason": "Alasan kandidat terdeteksi berdasarkan data aktual.",
  "supporting_evidence": "Bukti pendukung berdasarkan data aktual.",
  "risk_factors": "Faktor penghambat atau risiko.",
  "conclusion": "Kesimpulan kondisi kandidat.",
  "evidence_sufficient": true,
  "facts": ["Fakta data aktual 1"],
  "model_interpretation": "Interpretasi model terhadap data.",
  "uncertainty": "Keterbatasan atau ketidakpastian evaluasi."
}
```

Aturan validasi ketat:
- `symbol`, `prediction_period`, dan `prediction_id` harus **cocok** dengan kandidat target; narasi lintas ticker, lintas periode, atau beda `prediction_id` otomatis ditolak.
- **Anti-overwrite**: Narasi dengan `revision` lebih kecil atau timestamp `updated_at`/`generated_at` lebih lama tidak akan menimpa narasi terbaru.
- **Tanpa mutasi**: Narasi OpenCode tidak pernah mengubah `rank`, `buy_price`, `sell_price`, `score`, `evidence_strength`, `candidate_status`, `accuracy`, maupun `prediction_period`.
- Jika `evidence_sufficient === false`, UI menampilkan penanda eksplisit `Bukti belum mencukupi`.
- Target harga selalu diberi konteks sebagai estimasi model, bukan hasil yang dijamin.

## Empat Periode Prediksi & Aturan Seleksi Internal

| Kode Periode | Label Publik | Target Perubahan Harga Minimum (Internal) |
| --- | --- | ---: |
| `1D` | `1 hari` | `2%` |
| `1W` | `1 minggu` | `5%` |
| `1M` | `1 bulan` | `10%` |
| `1Y` | `1 tahun` | `20%` |

- Rumus dasar target: `((sell_price - buy_price) / buy_price) * 100` (memperhitungkan `transaction_costs` bila disediakan backend).
- Urutan ranking per periode mengikuti `period_rank`/`rank` backend atau indikator kualitas (`score` → keakuratan terverifikasi horizon sama → `risk_reward` → `backendRank` → ticker), tidak semata-mata berdasarkan persentase target harga.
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
  "opencode_analyses": [],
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
