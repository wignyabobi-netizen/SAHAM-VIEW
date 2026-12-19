#!/usr/bin/env node
/**
 * Eligibility Checker for Ranking Candidates
 * 
 * Determines if a symbol qualifies for ranking based on data requirements.
 * 
 * Eligibility Rules:
 * - Kode saham valid
 * - Sumber data dapat ditelusuri
 * - Timestamp sumber tersedia
 * - Data sesuai periode penilaian
 * - OHLCV valid dan konsisten
 * - Data tidak duplikat
 * - Tidak ada harga atau volume yang tidak masuk akal
 * - Data tidak stale
 * - Status perdagangan saham dapat dipastikan
 * - Tidak dalam suspensi atau delisting
 * - Riwayat data cukup untuk semua indikator
 */

const sqlite3 = require('better-sqlite3');

// Status eligibility
const ELIGIBILITY = {
    ELIGIBLE: 'ELIGIBLE',
    INELIGIBLE: 'INELIGIBLE',
    INSUFFICIENT_DATA: 'INSUFFICIENT_DATA',
    STALE: 'STALE',
    INVALID: 'INVALID',
    UNAVAILABLE: 'UNAVAILABLE'
};

// Data freshness threshold (hours)
const MAX_DATA_AGE_HOURS = 24;

// Minimum data points required
const MIN_DATA_POINTS = 10;

// Price sanity thresholds
const MIN_PRICE = 100;      // Rp 100
const MAX_PRICE = 500000;   // Rp 500k
const MIN_VOLUME = 0;

class EligibilityChecker {
    constructor(db) {
        this.db = db;
    }

    /**
     * Check if symbol is valid Indonesian stock code
     * Pattern: 1-4 letters + optional suffix (e.g., BBCA, BBRI, TLKM, UNVR)
     */
    validateSymbol(symbol) {
        if (!symbol || typeof symbol !== 'string') {
            return { valid: false, reason: 'SYMBOL_EMPTY' };
        }
        
        const trimmed = symbol.trim().toUpperCase();
        
        // Indonesian stock symbols: 2-4 uppercase letters
        if (!/^[A-Z]{2,4}$/.test(trimmed)) {
            return { valid: false, reason: 'INVALID_SYMBOL_FORMAT' };
        }
        
        return { valid: true, symbol: trimmed };
    }

    /**
     * Check if instrument exists and is active
     */
    checkInstrumentStatus(symbol) {
        try {
            const row = this.db.prepare(`
                SELECT is_active FROM instruments 
                WHERE symbol = ?
            `).get(symbol);

            if (!row) {
                return { eligible: false, reason: 'INSTRUMENT_NOT_FOUND' };
            }

            if (!row.is_active) {
                return { eligible: false, reason: 'INACTIVE_INSTRUMENT' };
            }

            return { eligible: true, reason: 'OK' };
        } catch (e) {
            return { eligible: false, reason: 'ERROR: ' + e.message };
        }
    }

    /**
     * Check data freshness
     */
    checkDataFreshness(symbol) {
        try {
            const row = this.db.prepare(`
                SELECT MAX(collected_at) as latest_date,
                       MIN(collected_at) as oldest_date,
                       COUNT(*) as data_count
                FROM market_quotes 
                WHERE symbol = ?
            `).get(symbol);

            if (!row || row.data_count === 0) {
                return { eligible: false, reason: 'NO_DATA' };
            }

            // Check if data is stale
            const latestDate = new Date(row.latest_date);
            const now = new Date();
            const hoursOld = (now - latestDate) / (1000 * 60 * 60);

            if (hoursOld > MAX_DATA_AGE_HOURS) {
                return { 
                    eligible: false, 
                    reason: 'STALE_DATA',
                    details: { hoursOld: Math.round(hoursOld) }
                };
            }

            return { 
                eligible: true, 
                reason: 'OK',
                details: { 
                    dataCount: row.data_count,
                    latestHoursAgo: Math.round(hoursOld),
                    oldestDate: row.oldest_date
                }
            };
        } catch (e) {
            return { eligible: false, reason: 'ERROR: ' + e.message };
        }
    }

    /**
     * Check OHLCV data validity
     */
    checkDataQuality(symbol) {
        try {
            const rows = this.db.prepare(`
                SELECT price_close, volume, collected_at
                FROM market_quotes 
                WHERE symbol = ?
                ORDER BY collected_at DESC
                LIMIT 30
            `).all(symbol);

            if (!rows || rows.length < MIN_DATA_POINTS) {
                return { 
                    eligible: false, 
                    reason: 'INSUFFICIENT_DATA_POINTS',
                    details: { required: MIN_DATA_POINTS, got: rows?.length || 0 }
                };
            }

            // Validate each data point
            for (const row of rows) {
                const price = Number(row.price_close);
                const volume = Number(row.volume);

                // Check price sanity
                if (isNaN(price) || price < MIN_PRICE || price > MAX_PRICE) {
                    return { 
                        eligible: false, 
                        reason: 'INVALID_PRICE',
                        details: { price, row: row.collected_at }
                    };
                }

                // Check volume
                if (isNaN(volume) || volume < MIN_VOLUME) {
                    return { 
                        eligible: false, 
                        reason: 'INVALID_VOLUME',
                        details: { volume, row: row.collected_at }
                    };
                }
            }

            return { 
                eligible: true, 
                reason: 'OK',
                details: { validPoints: rows.length }
            };
        } catch (e) {
            return { eligible: false, reason: 'ERROR: ' + e.message };
        }
    }

    /**
     * Check for data duplication
     */
    checkDataDuplication(symbol) {
        try {
            const counts = this.db.prepare(`
                SELECT collected_at, COUNT(*) as cnt
                FROM market_quotes 
                WHERE symbol = ?
                GROUP BY collected_at
                HAVING cnt > 1
            `).all(symbol);

            if (counts.length > 0) {
                return { 
                    eligible: false, 
                    reason: 'DUPLICATE_DATA',
                    details: { duplicateCount: counts.length }
                };
            }

            return { eligible: true, reason: 'OK' };
        } catch (e) {
            return { eligible: false, reason: 'ERROR: ' + e.message };
        }
    }

    /**
     * Verify data source traceability
     */
    checkDataSource(symbol) {
        try {
            const row = this.db.prepare(`
                SELECT source, collected_at as timestamp
                FROM market_quotes 
                WHERE symbol = ?
                ORDER BY collected_at DESC
                LIMIT 1
            `).get(symbol);

            if (!row) {
                return { eligible: false, reason: 'NO_SOURCE_DATA' };
            }

            if (!row.source || row.source === 'UNKNOWN') {
                return { eligible: false, reason: 'UNKNOWN_SOURCE' };
            }

            if (!row.timestamp) {
                return { eligible: false, reason: 'NO_TIMESTAMP' };
            }

            return { eligible: true, reason: 'OK', details: { source: row.source } };
        } catch (e) {
            return { eligible: false, reason: 'ERROR: ' + e.message };
        }
    }

    /**
     * Comprehensive eligibility check
     * Returns { eligible: boolean, status: string, reason: string, details: object }
     */
    check(symbol) {
        // Normalize symbol: trim and uppercase
        const normalizedSymbol = symbol ? symbol.trim().toUpperCase() : symbol;
        
        const result = {
            timestamp: new Date().toISOString(),
            symbol: normalizedSymbol,
            eligible: true,
            status: ELIGIBILITY.ELIGIBLE,
            reason: 'OK',
            checks: {},
            details: {}
        };

        // 1. Validate symbol
        const symbolCheck = this.validateSymbol(normalizedSymbol);
        if (!symbolCheck.valid) {
            result.eligible = false;
            result.status = ELIGIBILITY.INVALID;
            result.reason = symbolCheck.reason;
            result.checks.symbol = 'INVALID';
            return result;
        }
        result.checks.symbol = 'VALID';

        // 2. Check instrument status
        const statusCheck = this.checkInstrumentStatus(normalizedSymbol);
        result.checks.instrumentStatus = statusCheck.reason;
        if (!statusCheck.eligible) {
            result.eligible = false;
            result.status = this.getStatusFromReason(statusCheck.reason);
            result.reason = statusCheck.reason;
            return result;
        }

        // 3. Check data source traceability
        const sourceCheck = this.checkDataSource(normalizedSymbol);
        result.checks.dataSource = sourceCheck.reason;
        if (!sourceCheck.eligible) {
            result.eligible = false;
            result.status = this.getStatusFromReason(sourceCheck.reason);
            result.reason = sourceCheck.reason;
            return result;
        }

        // 4. Check data freshness
        const freshnessCheck = this.checkDataFreshness(normalizedSymbol);
        result.checks.dataFreshness = freshnessCheck.reason;
        if (!freshnessCheck.eligible) {
            result.eligible = false;
            result.status = this.getStatusFromReason(freshnessCheck.reason);
            result.reason = freshnessCheck.reason;
            result.details.freshness = freshnessCheck.details;
            return result;
        }
        result.details.latestDataHoursAgo = freshnessCheck.details?.hoursOld;

        // 5. Check data quality (OHLCV)
        const qualityCheck = this.checkDataQuality(normalizedSymbol);
        result.checks.dataQuality = qualityCheck.reason;
        if (!qualityCheck.eligible) {
            result.eligible = false;
            result.status = this.getStatusFromReason(qualityCheck.reason);
            result.reason = qualityCheck.reason;
            result.details.dataPoints = qualityCheck.details;
            return result;
        }

        // 6. Check for duplicates (always run)
        const dupCheck = this.checkDataDuplication(normalizedSymbol);
        result.checks.dataDuplication = dupCheck.reason;
        if (!dupCheck.eligible) {
            result.eligible = false;
            result.status = ELIGIBILITY.INVALID;
            result.reason = dupCheck.reason;
            return result;
        }

        // All checks passed
        result.status = ELIGIBILITY.ELIGIBLE;
        result.reason = 'OK';
        result.details.validDataPoints = qualityCheck.details?.validPoints;

        return result;
    }

    /**
     * Map reason to status
     */
    getStatusFromReason(reason) {
        if (reason.includes('INSUFFICIENT') || reason.includes('STALE')) {
            return ELIGIBILITY.INSUFFICIENT_DATA;
        }
        if (reason.includes('STALE')) {
            return ELIGIBILITY.STALE;
        }
        if (reason.includes('INVALID') || reason.includes('DUPLICATE')) {
            return ELIGIBILITY.INVALID;
        }
        if (reason.includes('NOT_FOUND') || reason.includes('UNAVAILABLE')) {
            return ELIGIBILITY.UNAVAILABLE;
        }
        return ELIGIBILITY.INELIGIBLE;
    }

    /**
     * Check multiple symbols
     */
    checkBatch(symbols) {
        return symbols.map(s => this.check(s));
    }

    /**
     * Get summary of eligibility results
     */
    getSummary(results) {
        const eligible = results.filter(r => r.eligible);
        const ineligible = results.filter(r => !r.eligible);
        
        const reasons = {};
        ineligible.forEach(r => {
            reasons[r.reason] = (reasons[r.reason] || 0) + 1;
        });

        return {
            total: results.length,
            eligible: eligible.length,
            ineligible: ineligible.length,
            breakdown: reasons,
            eligibleSymbols: eligible.map(e => e.symbol),
            excludedSymbols: ineligible.map(e => ({ symbol: e.symbol, reason: e.reason }))
        };
    }
}

module.exports = { EligibilityChecker, ELIGIBILITY };