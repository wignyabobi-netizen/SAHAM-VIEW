-- Migration Source: Dynamic Ranking Schema
-- DO NOT RUN ON PRODUCTION DATABASE UNTIL VERIFIED
-- 
-- This is a source file ONLY. To apply:
-- 1. Create test database
-- 2. Run migration on test
-- 3. Verify results
-- 4. Only then consider production

-- ============================================
-- Ranking Snapshots Table (for history)
-- ============================================
CREATE TABLE IF NOT EXISTS ranking_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    revision INTEGER NOT NULL,
    cycle_id TEXT,
    model_version TEXT NOT NULL,
    calculated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    total_candidates INTEGER DEFAULT 0,
    snapshot_data TEXT, -- JSON blob of full ranking
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- Create index for revision queries
CREATE INDEX IF NOT EXISTS idx_ranking_snapshots_revision ON ranking_snapshots(revision);
CREATE INDEX IF NOT EXISTS idx_ranking_snapshots_calculated ON ranking_snapshots(calculated_at);

-- ============================================
-- Extend rankings table with new columns
-- ============================================
ALTER TABLE rankings ADD COLUMN ranking_score REAL;
ALTER TABLE rankings ADD COLUMN score_coverage REAL;
ALTER TABLE rankings ADD COLUMN score_components TEXT; -- JSON
ALTER TABLE rankings ADD COLUMN ranking_model_version TEXT;
ALTER TABLE rankings ADD COLUMN ranking_calculated_at TEXT;
ALTER TABLE rankings ADD COLUMN ranking_eligibility TEXT DEFAULT 'UNKNOWN';
ALTER TABLE rankings ADD COLUMN previous_rank INTEGER;
ALTER TABLE rankings ADD COLUMN ranking_change TEXT; -- NEW, NAIK, TURUN, STABIL, REMOVED
ALTER TABLE rankings ADD COLUMN ranking_reason TEXT;

-- ============================================
-- Scoring Configurations Table
-- ============================================
CREATE TABLE IF NOT EXISTS scoring_configurations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    model_version TEXT NOT NULL UNIQUE,
    weight_config TEXT NOT NULL, -- JSON
    description TEXT,
    is_active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- Default configuration (Model 1.0.0)
INSERT OR IGNORE INTO scoring_configurations (model_version, weight_config, description, is_active)
VALUES (
    '1.0.0',
    '{
        "trendMomentum": 0.25,
        "relativeStrength": 0.20,
        "liquidityVolume": 0.15,
        "fundamentalQuality": 0.15,
        "riskVolatility": 0.15,
        "riskReward": 0.10
    }',
    'Initial Dynamic Ranking Model - Weights as specified',
    1
);

-- ============================================
-- Ranking History Table
-- ============================================
CREATE TABLE IF NOT EXISTS ranking_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    symbol TEXT NOT NULL,
    rank INTEGER NOT NULL,
    previous_rank INTEGER,
    ranking_score REAL,
    rank_change TEXT, -- NEW, NAIK, TURUN, STABIL, REMOVED
    snapshot_revision INTEGER NOT NULL,
    calculated_at TEXT NOT NULL,
    model_version TEXT,
    UNIQUE(symbol, snapshot_revision)
);

CREATE INDEX IF NOT EXISTS idx_ranking_history_symbol ON ranking_history(symbol);
CREATE INDEX IF NOT EXISTS idx_ranking_history_revision ON ranking_history(snapshot_revision);

-- ============================================
-- Verification Evidence (if not exists)
-- ============================================
CREATE TABLE IF NOT EXISTS verification_evidence (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    symbol TEXT NOT NULL,
    verification_type TEXT NOT NULL,
    method TEXT NOT NULL,
    sample_size INTEGER NOT NULL,
    accuracy REAL NOT NULL,
    evidence_data TEXT NOT NULL, -- JSON or file path
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    verified_by TEXT,
    UNIQUE(symbol, verification_type, method)
);

-- ============================================
-- Candidate Exclusion Log
-- ============================================
CREATE TABLE IF NOT EXISTS candidate_exclusions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    symbol TEXT NOT NULL,
    reason TEXT NOT NULL,
    details TEXT, -- JSON
    timestamp TEXT DEFAULT CURRENT_TIMESTAMP,
    snapshot_revision INTEGER
);

CREATE INDEX IF NOT EXISTS idx_candidate_exclusions_symbol ON candidate_exclusions(symbol);
CREATE INDEX IF NOT EXISTS idx_candidate_exclusions_reason ON candidate_exclusions(reason);

-- ============================================
-- Initial Data (for TESTING only)
-- ============================================
-- These symbols have valid data and should score well
INSERT INTO instruments (symbol, name, is_active) VALUES 
    ('BBCA', 'Bank BRI', 1),
    ('BBRI', 'Bank BRI', 1),
    ('TLKM', 'Telekomunikasi Indonesia', 1),
    ('UNVR', 'Unilever Indonesia', 1),
    ('ICODE', 'ICHI Electronics', 1),
    ('ISIG', 'Insight Global', 1),
    ('PTBA', 'Bukit Asam', 1),
    ('BMRI', 'Bank Mandiri', 1);

-- Insert test market quotes for scoring engine
-- BBCA - Strong momentum
INSERT INTO market_quotes (symbol, price_close, volume, collected_at, source) VALUES
    ('BBCA', 4800, 5000000, datetime('now', '-1 hour'), 'TEST_DATA'),
    ('BBCA', 4750, 4800000, datetime('now', '-2 hour'), 'TEST_DATA'),
    ('BBCA', 4700, 4500000, datetime('now', '-3 hour'), 'TEST_DATA'),
    ('BBCA', 4650, 4200000, datetime('now', '-4 hour'), 'TEST_DATA'),
    ('BBCA', 4600, 4000000, datetime('now', '-5 hour'), 'TEST_DATA');

-- TLKM - Moderate momentum
INSERT INTO market_quotes (symbol, price_close, volume, collected_at, source) VALUES
    ('TLKM', 3200, 3500000, datetime('now', '-1 hour'), 'TEST_DATA'),
    ('TLKM', 3180, 3400000, datetime('now', '-2 hour'), 'TEST_DATA'),
    ('TLKM', 3150, 3300000, datetime('now', '-3 hour'), 'TEST_DATA'),
    ('TLKM', 3120, 3200000, datetime('now', '-4 hour'), 'TEST_DATA'),
    ('TLKM', 3100, 3100000, datetime('now', '-5 hour'), 'TEST_DATA');

-- BBRI - Weak momentum
INSERT INTO market_quotes (symbol, price_close, volume, collected_at, source) VALUES
    ('BBRI', 3400, 2800000, datetime('now', '-1 hour'), 'TEST_DATA'),
    ('BBRI', 3380, 2700000, datetime('now', '-2 hour'), 'TEST_DATA'),
    ('BBRI', 3350, 2600000, datetime('now', '-3 hour'), 'TEST_DATA'),
    ('BBRI', 3320, 2500000, datetime('now', '-4 hour'), 'TEST_DATA'),
    ('BBRI', 3300, 2400000, datetime('now', '-5 hour'), 'TEST_DATA');

-- UNVR - Stable
INSERT INTO market_quotes (symbol, price_close, volume, collected_at, source) VALUES
    ('UNVR', 6800, 3000000, datetime('now', '-1 hour'), 'TEST_DATA'),
    ('UNVR', 6800, 2900000, datetime('now', '-2 hour'), 'TEST_DATA'),
    ('UNVR', 6800, 2850000, datetime('now', '-3 hour'), 'TEST_DATA'),
    ('UNVR', 6800, 2800000, datetime('now', '-4 hour'), 'TEST_DATA'),
    ('UNVR', 6800, 2750000, datetime('now', '-5 hour'), 'TEST_DATA');