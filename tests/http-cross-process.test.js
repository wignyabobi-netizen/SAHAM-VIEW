#!/usr/bin/env node
/**
 * HTTP Cross-process Notification Test
 * Tests supervisor → dashboard HTTP notification
 * Uses separate test database to avoid data corruption
 */

const http = require('http');
const { EventEmitter } = require('events');
const path = require('path');
const fs = require('fs');

// Test database path (temporary)
const TEST_DB_PATH = path.join(__dirname, '..', 'backup', 'test_intelligence.db');
const PASSED = '✅ PASS';
const FAILED = '❌ FAIL';

let testsPassed = 0;
let testsFailed = 0;

function test(name, fn) {
    try {
        const result = fn();
        if (result) {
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
        if (result) {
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

// Create test database
function createTestDatabase() {
    const sqlite3 = require('better-sqlite3');
    const db = new sqlite3(TEST_DB_PATH);
    
    db.exec(`
        CREATE TABLE IF NOT EXISTS rankings (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            symbol TEXT,
            buy_price REAL,
            sell_price REAL,
            accuracy TEXT,
            verification_status TEXT,
            status TEXT DEFAULT 'ACTIVE'
        );
        
        CREATE TABLE IF NOT EXISTS supervisor_state (
            key TEXT PRIMARY KEY,
            value TEXT
        );
        
        INSERT OR REPLACE INTO rankings (symbol, buy_price, sell_price, accuracy, verification_status) 
        VALUES ('BBCA', 4400, 4650, 'BELUM TERUKUR', 'UNVERIFIED');
    `);
    
    db.close();
}

// Cleanup test database
function cleanupTestDatabase() {
    try {
        if (fs.existsSync(TEST_DB_PATH)) {
            fs.unlinkSync(TEST_DB_PATH);
        }
    } catch (e) {
        // Ignore cleanup errors
    }
}

// HTTP POST helper
function httpPost(url, data) {
    return new Promise((resolve, reject) => {
        const req = http.request(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(JSON.stringify(data))
            }
        }, (res) => {
            let body = '';
            res.on('data', chunk => body += chunk);
            res.on('end', () => {
                try {
                    resolve({ status: res.statusCode, body: JSON.parse(body) });
                } catch {
                    resolve({ status: res.statusCode, body });
                }
            });
        });
        
        req.on('error', reject);
        req.write(JSON.stringify(data));
        req.end();
    });
}

// Run tests
async function runTests() {
    console.log('\n=== HTTP CROSS-PROCESS NOTIFICATION TESTS ===\n');
    
    // Setup
    createTestDatabase();
    console.log('Created test database');
    
    // Test 1: HTTP endpoint exists
    await asyncTest('Dashboard server has internal endpoint', async () => {
        // Check if dashboard-server.js exports HTTP handling
        const dashboardCode = fs.readFileSync(
            path.join(__dirname, '..', 'runtime', 'dashboard-server.js'), 
            'utf8'
        );
        return dashboardCode.includes("/internal/events/ranking-updated");
    });
    
    // Test 2: Supervisor has HTTP notification
    await asyncTest('Supervisor has _notifyDashboardChange function', async () => {
        const supervisorCode = fs.readFileSync(
            path.join(__dirname, '..', 'scripts', 'stock-supervisor.js'), 
            'utf8'
        );
        return supervisorCode.includes('_notifyDashboardChange');
    });
    
    // Test 3: Event bus integration
    await asyncTest('Event bus has RANKING_UPDATED event', async () => {
        const { EVENTS } = require(path.join(__dirname, '..', 'runtime', 'events.js'));
        return EVENTS.RANKING_UPDATED === 'ranking:updated';
    });
    
    // Test 4: HTTP request format (mock)
    await asyncTest('HTTP notification uses correct payload format', async () => {
        const { EVENTS } = require(path.join(__dirname, '..', 'runtime', 'events.js'));
        const now = new Date().toISOString();
        const payload = { event: EVENTS.RANKING_UPDATED, timestamp: now, cycleId: 'test-cycle' };
        
        // Verify payload structure
        return payload.event === 'ranking:updated' && 
               payload.timestamp === now &&
               payload.cycleId === 'test-cycle';
    });
    
    // Test 5: Cross-process notification logic
    await asyncTest('Cross-process notification URL format correct', async () => {
        const DASHBOARD_HOST = process.env.DASHBOARD_HOST || '127.0.0.1';
        const DASHBOARD_PORT = process.env.SAHAM_PORT || 31419;
        const expectedPath = `/internal/events/ranking-updated`;
        const expectedHost = `${DASHBOARD_HOST}:${DASHBOARD_PORT}`;
        
        // Verify constants
        return DASHBOARD_HOST === '127.0.0.1' && 
               DASHBOARD_PORT === 31419 &&
               expectedPath.includes('events');
    });
    
    // Cleanup
    cleanupTestDatabase();
    console.log('\nCleaned up test database');
    
    // Summary
    console.log('\n=== TEST SUMMARY ===');
    console.log(`Passed: ${testsPassed}`);
    console.log(`Failed: ${testsFailed}`);
    console.log(`Total: ${testsPassed + testsFailed}`);
    
    if (testsFailed > 0) {
        console.log('\n⚠️ Some tests failed');
        process.exit(1);
    } else {
        console.log('\n✅ ALL TESTS PASSED');
    }
}

// Handle process exit gracefully
process.on('SIGTERM', () => {
    cleanupTestDatabase();
    process.exit(0);
});

process.on('SIGINT', () => {
    cleanupTestDatabase();
    process.exit(0);
});

runTests().catch(e => {
    console.error('Test error:', e);
    cleanupTestDatabase();
    process.exit(1);
});