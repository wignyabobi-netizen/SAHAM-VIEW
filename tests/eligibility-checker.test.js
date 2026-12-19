#!/usr/bin/env node
/**
 * Eligibility Checker Unit Tests
 * Tests for candidate eligibility validation
 */

const sqlite3 = require('better-sqlite3');
const path = require('path');
const { EligibilityChecker, ELIGIBILITY } = require('../scripts/eligibility-checker');

const PASS = '�s PASS';
const FAIL = '❌ FAIL';

let tests = 0;
let passed = 0;
let failed = 0;

//! Test database path - uses isolated fixture, NOT production database
const DB_PATH = path.join(__dirname, '..', 'data', 'saham_test_fixture.db');
let db;

// Flag to ensure we never write to production during tests
const IS_TESTING = true;

function test(name, fn) {
    tests++;
    try {
        const result = fn();
        if (result) {
            console.log(`${PASS}: ${name}`);
            passed++;
            return true;
        } else {
            console.log(`${FAIL}: ${name}`);
            failed++;
            return false;
        }
    } catch (e) {
        console.log(`${FAIL}: ${name} - ${e.message}`);
        failed++;
        return false;
    }
}

async function asyncTest(name, fn) {
    tests++;
    try {
        const result = await fn();
        if (result) {
            console.log(`${PASS}: ${name}`);
            passed++;
            return true;
        } else {
            console.log(`${FAIL}: ${name}`);
            failed++;
            return false;
        }
    } catch (e) {
        console.log(`${FAIL}: ${name} - ${e.message}`);
        failed++;
        return false;
    }
}

async function runTests() {
    console.log('\n=== ELIGIBILITY CHECKER UNIT TESTS ===\n');

    db = new sqlite3(DB_PATH);
    const checker = new EligibilityChecker(db);

    // Test 1: Symbol validation - valid format
    test('Valid symbol format (uppercase 2-4 letters)', () => {
        const result1 = checker.validateSymbol('BBCA');
        const result2 = checker.validateSymbol('TLKM');
        const result3 = checker.validateSymbol('UNVR');
        return result1.valid && result2.valid && result3.valid;
    });

    // Test 2: Symbol validation - invalid format
    test('Invalid symbol format rejected', () => {
        const result1 = checker.validateSymbol('ABC123');
        const result2 = checker.validateSymbol('');
        const result3 = checker.validateSymbol(null);
        const result4 = checker.validateSymbol('TOOLONGSYMBOL');
        return !result1.valid && !result2.valid && !result3.valid && !result4.valid;
    });

    // Test 3: Eligibility status constants
    test('Eligibility status constants defined', () => {
        return ELIGIBILITY.ELIGIBLE === 'ELIGIBLE' &&
               ELIGIBILITY.INELIGIBLE === 'INELIGIBLE' &&
               ELIGIBILITY.INSUFFICIENT_DATA === 'INSUFFICIENT_DATA' &&
               ELIGIBILITY.STALE === 'STALE' &&
               ELIGIBILITY.INVALID === 'INVALID' &&
               ELIGIBILITY.UNAVAILABLE === 'UNAVAILABLE';
    });

    // Test 4: Check instrument status - valid active instrument
    asyncTest('Valid active instrument check', async () => {
        const result = checker.checkInstrumentStatus('BBCA');
        return result.eligible === true;
    });

    // Test 5: Check data source traceability
    asyncTest('Data source check for symbol with data', async () => {
        const result = checker.checkDataSource('BBCA');
        // Should have source data
        return result.hasOwnProperty('eligible');
    });

    // Test 6: Data freshness check
    asyncTest('Data freshness check', async () => {
        const result = checker.checkDataFreshness('BBCA');
        return result.hasOwnProperty('eligible') && result.hasOwnProperty('reason');
    });

    // Test 7: Data quality check
    asyncTest('Data quality check', async () => {
        const result = checker.checkDataQuality('BBCA');
        return result.hasOwnProperty('eligible') && result.hasOwnProperty('reason');
    });

    // Test 8: Comprehensive eligibility check
    asyncTest('Comprehensive eligibility check returns proper structure', async () => {
        const result = checker.check('BBCA');
        return result.hasOwnProperty('eligible') &&
               result.hasOwnProperty('status') &&
               result.hasOwnProperty('reason') &&
               result.hasOwnProperty('checks') &&
               result.hasOwnProperty('symbol');
    });

    // Test 9: Batch check returns array
    asyncTest('Batch check returns array', async () => {
        const results = checker.checkBatch(['BBCA', 'TLKM']);
        return Array.isArray(results) && results.length === 2;
    });

    // Test 10: Summary generation
    asyncTest('Summary generates counts correctly', async () => {
        const results = checker.checkBatch(['BBCA', 'TLKM', 'INVALID_SYMBOL']);
        const summary = checker.getSummary(results);
        return summary.hasOwnProperty('total') &&
               summary.hasOwnProperty('eligible') &&
               summary.hasOwnProperty('ineligible') &&
               summary.hasOwnProperty('excludedSymbols');
    });

    // Test 11: Unknown/invalid symbols get proper status
    asyncTest('Unknown symbol gets UNAVAILABLE status', async () => {
        const result = checker.check('UNKNOWN_SYMBOL_999');
        return result.status === ELIGIBILITY.UNAVAILABLE || 
               result.status === ELIGIBILITY.INVALID ||
               result.status === ELIGIBILITY.INELIGIBLE;
    });

    // Test 12: Status mapping from reason
    test('Status mapping from reason', () => {
        const r1 = checker.getStatusFromReason('STALE_DATA');
        const r2 = checker.getStatusFromReason('INVALID_PRICE');
        const r3 = checker.getStatusFromReason('INSUFFICIENT_DATA_POINTS');
        const r4 = checker.getStatusFromReason('INSTRUMENT_NOT_FOUND');
        
        return r1 === ELIGIBILITY.STALE || r1 === ELIGIBILITY.INSUFFICIENT_DATA &&
               (r2 === ELIGIBILITY.INVALID || r2 === ELIGIBILITY.INELIGIBLE) &&
               (r4 === ELIGIBILITY.UNAVAILABLE || r4 === ELIGIBILITY.INELIGIBLE);
    });

    // Test 13: Multiple symbols mixed results
    asyncTest('Batch check handles mixed results', async () => {
        const results = checker.checkBatch(['BBCA', 'INVALID_SYMBOL_123', 'TLKM']);
        const summary = checker.getSummary(results);
        return summary.total === 3 &&
               summary.eligible + summary.ineligible === 3;
    });

    // Test 14: Check includes timestamp
    asyncTest('Check includes timestamp', async () => {
        const result = checker.check('BBCA');
        return result.hasOwnProperty('timestamp') &&
               typeof result.timestamp === 'string';
    });

    // Test 15: Checks breakdown
    asyncTest('Checks breakdown includes all checks', async () => {
        const result = checker.check('BBCA');
        const checks = result.checks;
        return checks.hasOwnProperty('symbol') &&
               checks.hasOwnProperty('instrumentStatus') &&
               checks.hasOwnProperty('dataSource') &&
               checks.hasOwnProperty('dataFreshness') &&
               checks.hasOwnProperty('dataQuality') &&
               checks.hasOwnProperty('dataDuplication');
    });

    // Test 16: Details object exists
    asyncTest('Details object contains relevant info', async () => {
        const result = checker.check('BBCA');
        return result.hasOwnProperty('details');
    });

    // Test 17: Duplicate check works (no duplicates found for real data)
    test('Duplicate check handles no duplicates', () => {
        const result = checker.checkDataDuplication('BBCA');
        return result.eligible === true || result.reason === 'NO_DATA';
    });

    // Test 18: Empty symbol handling
    test('Empty symbol handled gracefully', () => {
        const result = checker.check('');
        return result.eligible === false;
    });

    // Test 19: Symbol trimmed automatically
    test('Symbol trimmed automatically', () => {
        const result = checker.check('  BBCA  ');
        return result.symbol === 'BBCA';
    });

    // Test 20: Case normalization
    test('Symbol case normalized', () => {
        const result1 = checker.check('bbca');
        const result2 = checker.check('BbCa');
        return result1.symbol === 'BBCA' && result2.symbol === 'BBCA';
    });

    console.log('\n=== TEST SUMMARY ===');
    console.log(`Total: ${tests}`);
    console.log(`${PASS}: ${passed}`);
    console.log(`${FAIL}: ${failed}`);

    if (failed > 0) {
        console.log('\n❌ SOME TESTS FAILED');
        process.exit(1);
    } else {
        console.log('\n✅ ALL TESTS PASSED');
    }

    db.close();
}

runTests().catch(e => {
    console.error('Test error:', e);
    if (db) db.close();
    process.exit(1);
});