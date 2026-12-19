#!/usr/bin/env node
/**
 * SAHAM-Intelligence Test Runner
 * Runs integration tests for all components
 */

const sqlite3 = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const DB_PATH = path.join(__dirname, '..', 'data', 'saham_intelligence.db');
const PASSED = '✅ PASS';
const FAILED = '❌ FAIL';

let testsPassed = 0;
let testsFailed = 0;

function test(name, fn) {
    try {
        const result = fn();
        if (result === true || (result && result.pass !== false)) {
            console.log(`${PASSED}: ${name}`);
            testsPassed++;
            return true;
        } else {
            console.log(`${FAILED}: ${name}`);
            testsFailed++;
            return false;
        }
    } catch (e) {
        console.log(`${FAILED}: ${name} - ${e.message}`);
        testsFailed++;
        return false;
    }
}

async function asyncTest(name, fn) {
    try {
        const result = await fn();
        if (result === true || (result && result.pass !== false)) {
            console.log(`${PASSED}: ${name}`);
            testsPassed++;
            return true;
        } else {
            console.log(`${FAILED}: ${name}`);
            testsFailed++;
            return false;
        }
    } catch (e) {
        console.log(`${FAILED}: ${name} - ${e.message}`);
        testsFailed++;
        return false;
    }
}

// Tests
console.log('\n=== SAHAM-INTELLIGENCE TEST SUITE ===\n');

// Database tests
console.log('--- Database Tests ---');

test('Database file exists', () => {
    return fs.existsSync(DB_PATH);
});

test('instruments table exists', () => {
    const db = new sqlite3(DB_PATH);
    const rows = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='instruments'").all();
    db.close();
    return rows.length > 0;
});

test('market_quotes table exists', () => {
    const db = new sqlite3(DB_PATH);
    const rows = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='market_quotes'").all();
    db.close();
    return rows.length > 0;
});

test('rankings table exists', () => {
    const db = new sqlite3(DB_PATH);
    const rows = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='rankings'").all();
    db.close();
    return rows.length > 0;
});

test('supervisor_state table exists', () => {
    const db = new sqlite3(DB_PATH);
    const rows = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='supervisor_state'").all();
    db.close();
    return rows.length > 0;
});

// File structure tests
console.log('\n--- File Structure Tests ---');

test('stock-supervisor.js exists', () => fs.existsSync(path.join(__dirname, 'stock-supervisor.js')));
test('market-scraper.js exists', () => fs.existsSync(path.join(__dirname, 'market-scraper.js')));
test('saham-cli.js exists', () => fs.existsSync(path.join(__dirname, 'saham-cli.js')));

// Agent files
console.log('\n--- Agent Files Tests ---');

const agentsDir = path.join(__dirname, '..', 'agents');
const requiredAgents = [
    'stock-team-lead.agent',
    'market-discovery.agent',
    'data-integrity.agent',
    'market-regime.agent',
    'historical-technical.agent',
    'fundamental-analysis.agent',
    'news-catalyst.agent',
    'risk-price-analysis.agent',
    'independent-verification.agent'
];

requiredAgents.forEach(agent => {
    test(`Agent ${agent} exists`, () => fs.existsSync(path.join(agentsDir, agent)));
});

// Plugin files
console.log('\n--- Plugin Tests ---');

test('panel-saham init.js exists', () => fs.existsSync(path.join(__dirname, '..', 'plugins', 'panel-saham', 'init.js')));
test('panel-saham manifest.json exists', () => fs.existsSync(path.join(__dirname, '..', 'plugins', 'panel-saham', 'manifest.json')));

// Mock data tests
console.log('\n--- Data Integrity Tests ---');

test('Database is writable', () => {
    const db = new sqlite3(DB_PATH);
    db.prepare('INSERT INTO supervisor_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = ?')
        .run('test_key', 'test_value', 'test_value');
    const row = db.prepare('SELECT value FROM supervisor_state WHERE key = ?').get('test_key');
    db.close();
    return row && row.value === 'test_value';
});

// Supervisor tests
console.log('\n--- Supervisor Module Tests ---');

asyncTest('StockSupervisor module loads', () => {
    try {
        const Supervisor = require(path.join(__dirname, 'stock-supervisor'));
        return typeof Supervisor === 'function';
    } catch (e) {
        return false;
    }
});

// Summary
console.log('\n=== TEST SUMMARY ===');
console.log(`Passed: ${testsPassed}`);
console.log(`Failed: ${testsFailed}`);
console.log(`Total: ${testsPassed + testsFailed}`);
console.log(testsFailed === 0 ? '\n✅ ALL TESTS PASSED' : '\n⚠️ Some tests failed');

process.exit(testsFailed > 0 ? 1 : 0);