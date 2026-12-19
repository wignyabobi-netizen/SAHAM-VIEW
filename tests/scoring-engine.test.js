#!/usr/bin/env node
/**
 * Scoring Engine Unit Tests
 * Tests for Dynamic Ranking Model 1.0.0
 */

const sqlite3 = require('better-sqlite3');
const path = require('path');
const { ScoringEngine, WEIGHTS, MODEL_VERSION } = require('../scripts/scoring-engine');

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
    console.log('\n=== SCORING ENGINE UNIT TESTS ===\n');

    db = new sqlite3(DB_PATH);
    const engine = new ScoringEngine(db);

    // Test 1: Model version
    test('Model version defined', () => {
        return MODEL_VERSION === '1.0.0';
    });

    // Test 2: Weights sum to 100%
    test('Weights sum to 100%', () => {
        return engine.validateWeights();
    });

    // Test 3: EligibilityChecker loads
    test('EligibilityChecker module loads', () => {
        try {
            const { EligibilityChecker } = require('../scripts/eligibility-checker');
            const checker = new EligibilityChecker(db);
            return typeof checker.check === 'function';
        } catch (e) {
            return false;
        }
    });

    // Test 4: RankingCalculator loads
    test('RankingCalculator module loads', () => {
        try {
            const { RankingCalculator } = require('../scripts/ranking-calculator');
            const calc = new RankingCalculator(db);
            return typeof calc.rankCandidates === 'function';
        } catch (e) {
            return false;
        }
    });

    // Test 5: Trend momentum score calculation
    await asyncTest('Trend momentum score for BBCA', async () => {
        const result = await engine.calculateTrendMomentum('BBCA');
        // Should have score or null, and a reason
        return result.hasOwnProperty('score') && result.hasOwnProperty('reason');
    });

    // Test 6: Relative strength calculation
    await asyncTest('Relative strength calculation', async () => {
        const result = await engine.calculateRelativeStrength('BBCA');
        return result.hasOwnProperty('score') && result.hasOwnProperty('reason');
    });

    // Test 7: Liquidity/volume calculation
    await asyncTest('Liquidity calculation', async () => {
        const result = await engine.calculateLiquidityVolume('BBCA');
        return result.hasOwnProperty('score') && result.hasOwnProperty('reason');
    });

    // Test 8: Composite score returns proper structure
    await asyncTest('Composite score structure', async () => {
        const result = await engine.calculateCompositeScore('BBCA');
        return result.hasOwnProperty('finalScore') &&
               result.hasOwnProperty('coverage') &&
               result.hasOwnProperty('modelVersion') &&
               result.hasOwnProperty('timestamp');
    });

    // Test 9: Score normalization 0-100
    await asyncTest('Score normalization 0-100', async () => {
        const symbols = ['BBCA', 'BBRI', 'TLKM', 'UNVR', 'PTBA'];
        for (const symbol of symbols) {
            const result = await engine.calculateCompositeScore(symbol);
            if (result.finalScore !== null) {
                if (result.finalScore < 0 || result.finalScore > 100) {
                    return false;
                }
            }
        }
        return true;
    });

    // Test 10: Invalid symbol handling
    await asyncTest('Invalid symbol handling', async () => {
        const result = await engine.calculateCompositeScore('INVALID_SYMBOL_999');
        // Should return eligibility as INSUFFICIENT_DATA or have null finalScore
        return result.eligibility !== 'ELIGIBLE' || result.finalScore === null;
    });

    // Test 11: Batch scoring
    await asyncTest('Batch scoring returns array', async () => {
        const symbols = ['BBCA', 'TLKM'];
        const results = await engine.calculateBatch(symbols);
        return Array.isArray(results) && results.length === 2;
    });

    // Test 12: No NaN results
    await asyncTest('No NaN scores', async () => {
        const symbols = ['BBCA', 'BBRI', 'TLKM', 'UNVR', 'PTBA', 'BMRI'];
        const results = await engine.calculateBatch(symbols);
        for (const r of results) {
            if (r.finalScore !== null) {
                if (Number.isNaN(r.finalScore) || !isFinite(r.finalScore)) {
                    return false;
                }
            }
        }
        return true;
    });

    // Test 13: No Infinity results
    await asyncTest('No Infinity scores', async () => {
        const symbols = ['BBCA', 'TLKM', 'UNVR'];
        const results = await engine.calculateBatch(symbols);
        for (const r of results) {
            if (r.finalScore !== null) {
                if (!isFinite(r.finalScore)) {
                    return false;
                }
            }
        }
        return true;
    });

    // Test 14: Coverage is percentage
    await asyncTest('Coverage is percentage 0-100', async () => {
        const symbols = ['BBCA', 'TLKM'];
        const results = await engine.calculateBatch(symbols);
        for (const r of results) {
            if (r.coverage !== null) {
                if (r.coverage < 0 || r.coverage > 100) {
                    return false;
                }
            }
        }
        return true;
    });

    // Test 15: Deterministic calculation (same input = same output)
    await asyncTest('Deterministic calculation', async () => {
        const result1 = await engine.calculateCompositeScore('BBCA');
        const result2 = await engine.calculateCompositeScore('BBCA');
        return result1.finalScore === result2.finalScore;
    });

    // Test 16: Component scores available
    await asyncTest('Component scores available', async () => {
        const result = await engine.calculateCompositeScore('BBCA');
        const requiredComponents = ['trendMomentum', 'relativeStrength', 'liquidityVolume', 
                                    'fundamentalQuality', 'riskVolatility', 'riskReward'];
        return requiredComponents.every(c => result.components.hasOwnProperty(c));
    });

    // Test 17: Score components include reasons
    await asyncTest('Score components include reasons', async () => {
        const result = await engine.calculateCompositeScore('BBCA');
        for (const [name, comp] of Object.entries(result.components)) {
            if (comp && comp.score !== null) {
                if (!comp.hasOwnProperty('reason')) {
                    return false;
                }
            }
        }
        return true;
    });

    // Test 18: Risk/reward calculation
    await asyncTest('Risk/reward calculation handles missing data', async () => {
        const result = await engine.calculateRiskReward('BBCA');
        // May return null if no price target, that's OK
        return result.hasOwnProperty('score');
    });

    // Test 19: Fundamental quality handles missing data
    await asyncTest('Fundamental quality handles missing data', async () => {
        const result = await engine.calculateFundamentalQuality('BBCA');
        return result.hasOwnProperty('score') && result.hasOwnProperty('reason');
    });

    // Test 20: Risk volatility calculation
    await asyncTest('Risk volatility calculation', async () => {
        const result = await engine.calculateRiskVolatility('BBCA');
        return result.hasOwnProperty('score') && result.hasOwnProperty('reason');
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