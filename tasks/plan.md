# Implementation Plan: Dynamic Ranking Engine

**Status Audit:** RANKING SAAT INI TIDAK BERASAL DARI DATA AKTUAL

## Temuan Kritis

| No | Pertanyaan | Jawaban | Bukti |
|----|------------|---------|-------|
| 1 | Apakah peringkat dihitung dari data aktual? | **TIDAK** | Line 259-296: `rank = idx + 1` berdasarkan urutan tabel |
| 2 | Apakah peringkat berasal dari skor? | **TIDAK** | Score = `100 - idx * 5` (deterministik) |
| 3 | Apakah score mempunyai formula yang terdokumentasi? | **TIDAK ADA** | Hanya formula sederhana tidak ada dokumentasi |
| 4 | Apakah faktor penilaian mempunyai data? | **TIDAK ADA** | Tidak ada scoring engine |
| 5 | Apakah semua saham dibandingkan pada timestamp yang sama? | **TIDAK** | Hanya 10 saham pertama `is_active = 1 LIMIT 10` |
| 6 | Apakah data historis dan data terbaru tercampur? | **YA, TAPI SALAH** | Tidak ada framework untuk membedakan |

## Arsitektur yang Diperlukan

```
┌─────────────────┐
│  Data Eligibility  │ (filter before scoring)
└────────┬──────────┘
         │
         ▼
┌─────────────────┐
│  Scoring Engine  │ (6 faktor berbobot)
└────────┬──────────┘
         │
         ▼
┌─────────────────┐
│  Ranking Calc   │ (sort + tie-breaker)
└────────┬──────────┘
         │
         ▼
┌─────────────────┐
│  Snapshot Store │ (history + revision)
└────────┬──────────┘
         │
         ▼
┌─────────────────┐
│  API Endpoint   │
└─────────────────┘
```

## Phase 1: Schema & Foundation (DATABASE SAFETY)

### Task 1: Tambahkan tabel ranking_snapshots
- [ ] Schema: id, revision, model_version, calculated_at, total_candidates
- [ ] Migration source di `migrations/` (JANGAN jalankan di produksi)
- [ ] Test migration pada database test

### Task 2: Tambah kolom ke rankings table
- [ ] ranking_score REAL
- [ ] score_coverage REAL
- [ ] score_components TEXT (JSON)
- [ ] ranking_model_version TEXT
- [ ] ranking_calculated_at TEXT
- [ ] ranking_eligibility TEXT
- [ ] previous_rank INTEGER
- [ ] ranking_change TEXT
- [ ] ranking_reason TEXT

### Task 3: Buat scoring_configurations table
- [ ] id, model_version, weight_config (JSON), created_at, is_active

## Phase 2: Scoring Engine

### Task 4: Buat ScoringEngine class
- [ ] `calculateTrendMomentum(candidate)` - 25%
- [ ] `calculateRelativeStrength(candidate, benchmark)` - 20%
- [ ] `calculateLiquidityVolume(candidate)` - 15%
- [ ] `calculateFundamentalQuality(candidate)` - 15%
- [ ] `calculateRiskVolatility(candidate)` - 15%
- [ ] `calculateRiskReward(candidate)` - 10%

### Task 5: Buat EligibilityChecker
- [ ] Validasi kode saham
- [ ] Cek data tidak stale
- [ ] Cek OHLCV valid
- [ ] Cek status perdagangan
- [ ] Catat alasan eksklusi

### Task 6: Buat RankingCalculator
- [ ] Sort by ranking_score DESC
- [ ] Tie-breaker: risk profile → liquidity → ticker alphabetically
- [ ] Assign rank 1, 2, 3...
- [ ] Generate ranking_change (NEW/NAIK/TURUN/STABIL/REMOVED)

## Phase 3: Integration

### Task 7: Ganti updateRanking() di stock-supervisor.js
- [ ] Pakai EligibilityChecker
- [ ] Pakai ScoringEngine
- [ ] Pakai RankingCalculator
- [ ] Simpan snapshot
- [ ] Update previous_rank

### Task 8: Update API dashboard-server.js
- [ ] GET /api/rankings - sertakan semua field baru
- [ ] Tambahkan revision tracking
- [ ] Jangan fallback ke posisi array

## Phase 4: Frontend

### Task 9: Update SAHAM-VIEW
- [ ] Tampilkan rank asli dari API
- [ ] Tampilkan ranking_score
- [ ] Tampilkan ranking_change
- [ ] Tampilkan eligibility status
- [ ] JANGAN fallback ke array index

## Phase 5: Testing

### Task 10: Buat unit tests scoring engine
- [ ] Test tiap faktor scoring
- [ ] Test bobot tidak total 100%
- [ ] Test data hilang / stale
- [ ] Test tie-breaker

### Task 11: Buat integration tests
- [ ] Data → Eligibility → Scoring → Ranking → API → Dashboard

## Phase 6: Documentation

### Task 12: Dokumentasi model
- [ ] Formula tiap faktor
- [ ] Bobot default
- [ ] Cara menghitung coverage
- [ ] Contoh data masuk/keluar

---

## Checkpoint: Setelah Phase 2
- [ ] Semua tests scoring engine lulus
- [ ] Models dapat dihotfix secara independen
- [ ] Database test berhasil

## Checkpoint: Setelah Phase 3
- [ ] Supervisor dapat dihentikan tanpa error
- [ ] API mengembalikan data yang konsisten
- [ ] Tidak ada ranking berbasis urutan tabel

## Checkpoint: Akhir
- [ ] Semua tests lulus
- [ ] Build berhasil
- [ ] Supervisor STOPPED (tunggu NYALA dari user)

## Risks & Mitigations

| Risiko | Dampak | Mitigasi |
|--------|--------|----------|
| Database corruption | Produksi turun | Semua migration hanya source, jangan jalankan di produksi |
| Score tidak konsisten | Data tidak dapat dipercaya | Seed dengan data tetap untuk testing |
| Frontend tidak sinkron | Pengguna bingung | Version API + model_version di response |

## File yang Akan Diubah

### Baru:
- `scripts/scoring-engine.js`
- `scripts/eligibility-checker.js`
- `scripts/ranking-calculator.js`
- `tests/scoring-engine.test.js`
- `tests/eligibility-checker.test.js`
- `migrations/2026-12-19-ranking-schema.sql` (source only)

### Diubah:
- `scripts/stock-supervisor.js` (ganti updateRanking)
- `runtime/dashboard-server.js` (update API respons)
- `frontend/src/data/normalizers.ts` (update type & validation)

## Langkah Selanjutnya

**PENDING:** Buat test database terpisah untuk pengujian scoring engine.

Supervisor tetap STOPPED sampai ada perintah NYALA dari user.