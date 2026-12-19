# Task List: Dynamic Ranking Engine

## Phase 1: Schema & Foundation
- [ ] Task 1: Tambahkan tabel ranking_snapshots (migration source)
- [ ] Task 2: Tambah kolom ke rankings table (migration source)
- [ ] Task 3: Buat scoring_configurations table (migration source)

## Phase 2: Scoring Engine
- [ ] Task 4: Buat ScoringEngine class
- [ ] Task 5: Buat EligibilityChecker
- [ ] Task 6: Buat RankingCalculator

## Phase 3: Integration
- [ ] Task 7: Ganti updateRanking() di stock-supervisor.js
- [ ] Task 8: Update API dashboard-server.js

## Phase 4: Frontend
- [ ] Task 9: Update SAHAM-VIEW types & validation

## Phase 5: Testing
- [ ] Task 10: Buat unit tests scoring engine
- [ ] Task 11: Buat integration tests

## Phase 6: Documentation
- [ ] Task 12: Dokumentasi model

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