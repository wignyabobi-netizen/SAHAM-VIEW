#!/usr/bin/env node
/**
 * Create isolated test database with fixture data
 * This should ONLY be used for testing, never production
 */

const sqlite3 = require('better-sqlite3');
const path = require('path');

const testDbPath = path.join(__dirname, '..', 'data', 'saham_test_fixture.db');
const db = new sqlite3(testDbPath);

console.log('Creating test fixture database at:', testDbPath);

// Drop existing tables for clean slate
db.exec('DROP TABLE IF EXISTS rankings');
db.exec('DROP TABLE IF EXISTS market_quotes');
db.exec('DROP TABLE IF EXISTS instruments');
db.exec('DROP TABLE IF EXISTS financial_reports');
db.exec('DROP TABLE IF EXISTS verification_evidence');

// Create tables
db.exec(`
CREATE TABLE instruments (
    symbol TEXT PRIMARY KEY,
    company_name TEXT,
    sector TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE market_quotes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    symbol TEXT,
    source TEXT,
    price_open REAL,
    price_high REAL,
    price_low REAL,
    price_close REAL,
    price_adjusted REAL,
    volume INTEGER,
    status TEXT,
    collected_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (symbol) REFERENCES instruments(symbol)
);

CREATE TABLE rankings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    symbol TEXT,
    rank INTEGER,
    score REAL,
    status TEXT,
    verification_status TEXT,
    accuracy TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE financial_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    symbol TEXT,
    period TEXT,
    revenue REAL,
    net_income REAL,
    total_assets REAL,
    total_equity REAL,
    total_debt REAL,
    roe REAL,
    roa REAL,
    eps REAL,
    published_date TEXT,
    FOREIGN KEY (symbol) REFERENCES instruments(symbol)
);

CREATE TABLE verification_evidence (
    cycle_id TEXT,
    symbol TEXT PRIMARY KEY,
    sample_size INTEGER NOT NULL CHECK(sample_size > 0),
    horizon TEXT NOT NULL,
    verification_method TEXT,
    verified_at TEXT,
    evaluation_reference TEXT
);
`);

// Insert test instruments
const insertInstr = db.prepare('INSERT INTO instruments (symbol, company_name, sector) VALUES (?, ?, ?)');
const instrData = [
    ['BBCA', 'Bank Central Asia', 'Banking'],
    ['TLKM', 'Telekomunikasi Indonesia', 'Telekom'],
    ['BBRI', 'Bank Rakyat Indonesia', 'Banking'],
    ['UNVR', 'Unilever Indonesia', 'Consumer'],
    ['PTBA', 'Bukit Asam', 'Mining']
];
instrData.forEach(row => insertInstr.run(row[0], row[1], row[2]));

// Insert test market quotes (10 points each)
const insertQuote = db.prepare('INSERT INTO market_quotes (symbol, source, price_open, price_high, price_low, price_close, volume, status, collected_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
const now = new Date();

function baseQuote(sym, idx, basePrice) {
    const date = new Date(now.getTime() - (idx * 3600000));
    const price = basePrice + (idx * 0.5);
    return [sym, 'TEST_FEED', price - 1, price + 0.5, price - 1.5, price, 1000000 + idx * 1000, 'LIVE', date.toISOString()];
}

['BBCA', 'TLKM', 'BBRI', 'UNVR', 'PTBA'].forEach((sym, sIdx) => {
    const basePrice = 2000 + sIdx * 500;
    for (let i = 0; i < 10; i++) {
        insertQuote.run(...baseQuote(sym, i, basePrice));
    }
});

// Insert financial reports for some symbols
const insertFin = db.prepare('INSERT INTO financial_reports (symbol, period, revenue, net_income, roe, roa, eps, published_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
insertFin.run('BBCA', '2024Q3', 100000000000, 5000000000, 0.15, 0.08, 1500, '2024-10-31');
insertFin.run('TLKM', '2024Q3', 50000000000, 2000000000, 0.08, 0.05, 800, '2024-10-31');

// Insert verification evidence for some symbols
const insertEv = db.prepare('INSERT INTO verification_evidence (symbol, sample_size, horizon, verification_method, verified_at, evaluation_reference) VALUES (?, ?, ?, ?, ?, ?)');
insertEv.run('BBCA', 50, '5D', 'backtesting', '2024-11-15', 'evidence_001');
insertEv.run('TLKM', 30, '5D', 'backtesting', '2024-11-10', 'evidence_002');
insertEv.run('BBRI', 40, '5D', 'backtesting', '2024-11-12', 'evidence_003');

console.log('Test fixture database created at:', testDbPath);
console.log('Instruments:', db.prepare('SELECT COUNT(*) as cnt FROM instruments').get().cnt);
console.log('Market quotes:', db.prepare('SELECT COUNT(*) as cnt FROM market_quotes').get().cnt);
console.log('Financial reports:', db.prepare('SELECT COUNT(*) as cnt FROM financial_reports').get().cnt);
console.log('Verification evidence:', db.prepare('SELECT COUNT(*) as cnt FROM verification_evidence').get().cnt);
db.close();

console.log('Test fixture creation complete.');