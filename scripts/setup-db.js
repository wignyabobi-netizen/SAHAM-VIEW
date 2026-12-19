#!/usr/bin/env node
const sqlite3 = require('better-sqlite3');
const path = require('path');

const DB_PATH = path.join(__dirname, '..', 'data', 'saham_intelligence.db');
const db = new sqlite3(DB_PATH);

console.log('Setting up database schema...');

// Create tables
db.exec(`
CREATE TABLE IF NOT EXISTS ranking_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    revision INTEGER NOT NULL,
    cycle_id TEXT,
    model_version TEXT NOT NULL,
    calculated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    total_candidates INTEGER DEFAULT 0,
    snapshot_data TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS scoring_configurations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    model_version TEXT NOT NULL UNIQUE,
    weight_config TEXT NOT NULL,
    description TEXT,
    is_active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS ranking_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    symbol TEXT NOT NULL,
    rank INTEGER NOT NULL,
    previous_rank INTEGER,
    ranking_score REAL,
    rank_change TEXT,
    snapshot_revision INTEGER NOT NULL,
    calculated_at TEXT NOT NULL,
    model_version TEXT,
    UNIQUE(symbol, snapshot_revision)
);

CREATE TABLE IF NOT EXISTS verification_evidence (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    symbol TEXT NOT NULL,
    verification_type TEXT NOT NULL,
    method TEXT NOT NULL,
    sample_size INTEGER NOT NULL,
    accuracy REAL NOT NULL,
    evidence_data TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    verified_by TEXT,
    UNIQUE(symbol, verification_type, method)
);

CREATE TABLE IF NOT EXISTS candidate_exclusions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    symbol TEXT NOT NULL,
    reason TEXT NOT NULL,
    details TEXT,
    timestamp TEXT DEFAULT CURRENT_TIMESTAMP,
    snapshot_revision INTEGER
);
`);

// Insert default configuration
db.prepare(`
    INSERT OR IGNORE INTO scoring_configurations (model_version, weight_config, description, is_active)
    VALUES (?, ?, ?, 1)
`).run(
    '1.0.0',
    JSON.stringify({
        trendMomentum: 0.25,
        relativeStrength: 0.20,
        liquidityVolume: 0.15,
        fundamentalQuality: 0.15,
        riskVolatility: 0.15,
        riskReward: 0.10
    }),
    'Initial Dynamic Ranking Model'
);

console.log('Database setup complete.');
db.close();