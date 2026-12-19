#!/usr/bin/env node
/**
 * Dynamic Ranking Scoring Engine
 * 
 * Model Version: 1.0.0
 * Last Updated: 2026-12-19
 * 
 * Bobot Model Awal:
 * - Trend dan momentum: 25%
 * - Relative strength: 20%
 * - Likuiditas dan volume: 15%
 * - Kualitas fundamental: 15%
 * - Volatilitas dan risiko: 15%
 * - Risk/reward: 10%
 * - Total: 100%
 */

const sqlite3 = require('sqlite3');

// Model configuration
const MODEL_VERSION = '1.0.0';
const WEIGHTS = {
    trendMomentum: 0.25,
    relativeStrength: 0.20,
    liquidityVolume: 0.15,
    fundamentalQuality: 0.15,
    riskVolatility: 0.15,
    riskReward: 0.10
};

// Default benchmark (IHSG proxy)
const BENCHMARK_SYMBOL = 'IHSG';

class ScoringEngine {
    constructor(db) {
        this.db = db;
        this.modelVersion = MODEL_VERSION;
        this.weights = WEIGHTS;
    }

    /**
     * Validate weights sum to 100%
     */
    validateWeights() {
        const total = Object.values(this.weights).reduce((a, b) => a + b, 0);
        return Math.abs(total - 1.0) < 0.001;
    }

    /**
     * Calculate trend and momentum score
     * Based on: price trend, momentum indicators, return consistency
     * Weight: 25%
     */
    async calculateTrendMomentum(symbol) {
        try {
            // Get price history for last 20 periods
            const rows = this.db.prepare(`
                SELECT price_close, collected_at 
                FROM market_quotes 
                WHERE symbol = ? 
                ORDER BY collected_at DESC 
                LIMIT 20
            `).all(symbol);

            if (!rows || rows.length < 5) {
                return { score: null, reason: 'INSUFFICIENT_DATA' };
            }

            const prices = rows.map(r => Number(r.price_close)).filter(p => p && !isNaN(p));
            if (prices.length < 5) {
                return { score: null, reason: 'INVALID_PRICE_DATA' };
            }

            // Calculate simple momentum (price change %)
            const firstPrice = prices[prices.length - 1];
            const lastPrice = prices[0];
            
            if (firstPrice <= 0) {
                return { score: null, reason: 'INVALID_BASE_PRICE' };
            }

            const momentumPct = ((lastPrice - firstPrice) / firstPrice) * 100;
            
            // Normalize momentum score (0-100)
            // Assume -10% to +10% range maps to 0-100
            let momentumScore = Math.max(0, Math.min(100, 50 + (momentumPct * 2.5)));
            
            // Trend consistency (how many periods had positive returns)
            let positiveCount = 0;
            for (let i = 1; i < prices.length; i++) {
                if (prices[i] > prices[i-1]) {
                    positiveCount++;
                }
            }
            const consistencyScore = (positiveCount / (prices.length - 1)) * 100;
            
            // Combined score
            const combined = (momentumScore * 0.7) + (consistencyScore * 0.3);
            
            return {
                score: Math.round(combined * 10) / 10,
                reason: 'OK',
                components: {
                    momentum: momentumScore,
                    consistency: consistencyScore,
                    periods: prices.length
                }
            };
        } catch (e) {
            return { score: null, reason: 'ERROR: ' + e.message };
        }
    }

    /**
     * Calculate relative strength vs benchmark
     * Compared to IHSG (or sector if available)
     * Weight: 20%
     */
    async calculateRelativeStrength(symbol) {
        try {
            // Get symbol's recent return
            const symbolData = this.db.prepare(`
                SELECT price_close, collected_at 
                FROM market_quotes 
                WHERE symbol = ? 
                ORDER BY collected_at DESC 
                LIMIT 5
            `).all(symbol);

            if (!symbolData || symbolData.length < 3) {
                return { score: null, reason: 'INSUFFICIENT_DATA' };
            }

            const symbolPrices = symbolData.map(r => Number(r.price_close)).filter(p => p && !isNaN(p));
            if (symbolPrices.length < 2) {
                return { score: null, reason: 'INVALID_DATA' };
            }

            const symbolReturn = ((symbolPrices[0] - symbolPrices[symbolPrices.length - 1]) 
                / symbolPrices[symbolPrices.length - 1]) * 100;

            // Get IHSG benchmark (or use proxy if not available)
            let benchmarkReturn = 0;
            try {
                const benchmarkData = this.db.prepare(`
                    SELECT price_close, collected_at 
                    FROM market_quotes 
                    WHERE symbol = ? 
                    ORDER BY collected_at DESC 
                    LIMIT 5
                `).all(BENCHMARK_SYMBOL);

                if (benchmarkData && benchmarkData.length >= 2) {
                    const bp = benchmarkData.map(r => Number(r.price_close)).filter(p => p && !isNaN(p));
                    if (bp.length >= 2) {
                        benchmarkReturn = ((bp[0] - bp[bp.length - 1]) / bp[bp.length - 1]) * 100;
                    }
                }
            } catch {
                // No benchmark data - assume 0% return
            }

            // Relative strength = symbol return - benchmark return
            const relativeReturn = symbolReturn - benchmarkReturn;
            
            // Normalize: -5% to +5% relative maps to 0-100
            let rsScore = Math.max(0, Math.min(100, 50 + (relativeReturn * 10)));
            
            return {
                score: Math.round(rsScore * 10) / 10,
                reason: 'OK',
                components: {
                    symbolReturn: Math.round(symbolReturn * 10) / 10,
                    benchmarkReturn: Math.round(benchmarkReturn * 10) / 10,
                    relativeReturn: Math.round(relativeReturn * 10) / 10
                }
            };
        } catch (e) {
            return { score: null, reason: 'ERROR: ' + e.message };
        }
    }

    /**
     * Calculate liquidity and volume score
     * Weight: 15%
     */
    async calculateLiquidityVolume(symbol) {
        try {
            // Get volume data
            const rows = this.db.prepare(`
                SELECT volume, price_close, collected_at 
                FROM market_quotes 
                WHERE symbol = ? 
                ORDER BY collected_at DESC 
                LIMIT 10
            `).all(symbol);

            if (!rows || rows.length < 3) {
                return { score: null, reason: 'INSUFFICIENT_DATA' };
            }

            // Calculate average volume
            const volumes = rows.map(r => Number(r.volume)).filter(v => v && !isNaN(v));
            const totalValue = rows.map(r => {
                const vol = Number(r.volume);
                const price = Number(r.price_close);
                return (vol && price && !isNaN(vol) && !isNaN(price)) ? vol * price : 0;
            });

            if (volumes.length === 0 || totalValue.every(v => v === 0)) {
                return { score: null, reason: 'NO_VOLUME_DATA' };
            }

            const avgVolume = volumes.reduce((a, b) => a + b, 0) / volumes.length;
            const avgValue = totalValue.reduce((a, b) => a + b, 0) / totalValue.length;
            
            // Volume consistency (coefficient of variation)
            const mean = avgVolume;
            const variance = volumes.reduce((sum, v) => sum + Math.pow(v - mean, 2), 0) / volumes.length;
            const cv = Math.sqrt(variance) / mean;
            
            // Lower CV = more consistent = higher score
            const consistencyScore = Math.max(0, 100 - (cv * 100));
            
            // Volume score (normalized against typical ranges)
            // Assume 10K-1M shares as normal range for Indonesian stocks
            let volumeScore = 50;
            if (avgVolume > 100000) {
                volumeScore = Math.min(100, 50 + Math.log10(avgVolume / 100000) * 15);
            }
            
            const finalScore = (consistencyScore * 0.4) + (volumeScore * 0.6);
            
            return {
                score: Math.round(finalScore * 10) / 10,
                reason: 'OK',
                components: {
                    avgVolume: Math.round(avgVolume),
                    avgValue: Math.round(avgValue),
                    consistencyScore
                }
            };
        } catch (e) {
            return { score: null, reason: 'ERROR: ' + e.message };
        }
    }

    /**
     * Calculate fundamental quality score
     * Weight: 15%
     * Uses financial_reports table (ROE, ROA, EPS, Debt/Equity)
     */
    async calculateFundamentalQuality(symbol) {
        try {
            // Get latest financial report for the symbol
            const row = this.db.prepare(`
                SELECT roe, roa, eps, total_debt, total_equity, published_date
                FROM financial_reports 
                WHERE symbol = ?
                ORDER BY published_date DESC, id DESC
                LIMIT 1
            `).get(symbol);

            if (!row) {
                // No fundamental data - factor unavailable
                return { score: null, reason: 'NO_FUNDAMENTAL_DATA' };
            }

            // Calculate quality score from available metrics
            let score = 50; // Start neutral
            
            // ROE: 0-20% maps to 0-100 score (higher is better)
            if (row.roe !== null && typeof row.roe === 'number') {
                const roe = row.roe;
                score += Math.max(0, Math.min(50, (roe / 20) * 50));
            }
            
            // EPS: Higher is better, normalize based on industry context
            if (row.eps !== null && typeof row.eps === 'number') {
                const eps = row.eps;
                // EPS scoring: assume context where positive EPS is good
                // Scale factor to keep score reasonable
                if (eps > 0) {
                    score += Math.max(0, Math.min(25, eps * 5));
                } else {
                    score -= Math.max(0, Math.min(25, Math.abs(eps) * 5));
                }
            }
            
            // Debt/Equity: Lower is better (0-2 ratio maps to 100-0)
            if (row.total_debt !== null && row.total_equity !== null && row.total_equity > 0) {
                const debtEquity = row.total_debt / row.total_equity;
                score -= Math.max(0, Math.min(40, debtEquity * 20));
            }

            return {
                score: Math.max(0, Math.min(100, Math.round(score))),
                reason: 'OK',
                components: {
                    roe: row.roe,
                    eps: row.eps,
                    debtEquity: row.total_debt !== null && row.total_equity !== null 
                        ? row.total_debt / row.total_equity 
                        : null,
                    publishedDate: row.published_date
                }
            };
        } catch (e) {
            return { score: null, reason: 'ERROR: ' + e.message };
        }
    }

    /**
     * Calculate risk and volatility score
     * Higher volatility = Higher risk = Lower score
     * Weight: 15%
     */
    async calculateRiskVolatility(symbol) {
        try {
            const rows = this.db.prepare(`
                SELECT price_close, collected_at 
                FROM market_quotes 
                WHERE symbol = ? 
                ORDER BY collected_at DESC 
                LIMIT 30
            `).all(symbol);

            if (!rows || rows.length < 10) {
                return { score: null, reason: 'INSUFFICIENT_DATA' };
            }

            const prices = rows.map(r => Number(r.price_close)).filter(p => p && !isNaN(p));
            if (prices.length < 10) {
                return { score: null, reason: 'INVALID_DATA' };
            }

            // Calculate daily returns
            const returns = [];
            for (let i = 1; i < prices.length; i++) {
                returns.push((prices[i-1] - prices[i]) / prices[i]);
            }

            if (returns.length === 0) {
                return { score: null, reason: 'CALCULATION_ERROR' };
            }

            // Calculate standard deviation
            const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
            const variance = returns.reduce((sum, r) => sum + Math.pow(r - mean, 2), 0) / returns.length;
            const stdDev = Math.sqrt(variance) * 100; // Convert to percentage

            // Normalize: 0-5% volatility maps to 100-0 score
            // 5%+ volatility = score 0
            let riskScore = Math.max(0, 100 - (stdDev * 20));
            
            return {
                score: Math.round(riskScore * 10) / 10,
                reason: 'OK',
                components: {
                    volatility: Math.round(stdDev * 100) / 100,
                    meanReturn: Math.round(mean * 10000) / 100
                }
            };
        } catch (e) {
            return { score: null, reason: 'ERROR: ' + e.message };
        }
    }

    /**
     * Calculate risk/reward score
     * Weight: 10%
     * Uses historical return potential from market data
     */
    async calculateRiskReward(symbol) {
        try {
            // Get recent price data for return potential estimation
            const rows = this.db.prepare(`
                SELECT price_close, collected_at, volume
                FROM market_quotes 
                WHERE symbol = ? 
                ORDER BY collected_at DESC 
                LIMIT 30
            `).all(symbol);

            if (!rows || rows.length < 5) {
                return { score: null, reason: 'INSUFFICIENT_DATA' };
            }

            const prices = rows.map(r => Number(r.price_close)).filter(p => p && !isNaN(p));
            if (prices.length < 5) {
                return { score: null, reason: 'INVALID_DATA' };
            }

            // Calculate return potential (simple price appreciation)
            const firstPrice = prices[prices.length - 1]; // Oldest
            const lastPrice = prices[0]; // Most recent
            
            if (firstPrice <= 0) {
                return { score: null, reason: 'INVALID_BASE_PRICE' };
            }

            const returnPct = ((lastPrice - firstPrice) / firstPrice) * 100;
            
            // Normalize: 5%+ return = 100, 0% = 50, -5%+ = 25-50, <-5% = 0-25
            let rrScore = Math.max(0, Math.min(100, 50 + (returnPct * 2.5)));
            
            return {
                score: Math.round(rrScore * 10) / 10,
                reason: 'OK',
                components: {
                    returnPotential: Math.round(returnPct * 10) / 10,
                    priceRange: {
                        low: firstPrice,
                        high: lastPrice
                    }
                }
            };
        } catch (e) {
            return { score: null, reason: 'ERROR: ' + e.message };
        }
    }

    /**
     * Calculate comprehensive score for a symbol
     * Returns normalized 0-100 score with component details
     */
    async calculateCompositeScore(symbol) {
        const results = {
            timestamp: new Date().toISOString(),
            modelVersion: this.modelVersion,
            components: {},
            weights: this.weights,
            scores: {},
            coverage: 0,
            totalWeight: 0,
            finalScore: null,
            eligibility: 'ELIGIBLE',
            reason: 'OK'
        };

        const factorFunctions = [
            { name: 'trendMomentum', fn: () => this.calculateTrendMomentum(symbol), weight: this.weights.trendMomentum },
            { name: 'relativeStrength', fn: () => this.calculateRelativeStrength(symbol), weight: this.weights.relativeStrength },
            { name: 'liquidityVolume', fn: () => this.calculateLiquidityVolume(symbol), weight: this.weights.liquidityVolume },
            { name: 'fundamentalQuality', fn: () => this.calculateFundamentalQuality(symbol), weight: this.weights.fundamentalQuality },
            { name: 'riskVolatility', fn: () => this.calculateRiskVolatility(symbol), weight: this.weights.riskVolatility },
            { name: 'riskReward', fn: () => this.calculateRiskReward(symbol), weight: this.weights.riskReward }
        ];

        let weightedSum = 0;
        let totalWeight = 0;

        for (const factor of factorFunctions) {
            try {
                const result = await factor.fn();
                
                if (result.score !== null && !isNaN(result.score)) {
                    results.scores[factor.name] = result.score;
                    results.components[factor.name] = result;
                    weightedSum += result.score * factor.weight;
                    totalWeight += factor.weight;
                } else {
                    results.components[factor.name] = { score: null, reason: result.reason };
                }
            } catch (e) {
                results.components[factor.name] = { score: null, reason: 'ERROR' };
            }
        }

        // Coverage = % of factors with valid scores
        const validFactors = Object.values(results.scores).filter(s => s !== null).length;
        results.coverage = Math.round((validFactors / factorFunctions.length) * 100);
        results.totalWeight = totalWeight;

        // Final score (weighted average, normalized)
        if (totalWeight > 0) {
            results.finalScore = Math.round((weightedSum / totalWeight) * 10) / 10;
        } else {
            results.finalScore = null;
            results.reason = 'NO_VALID_FACTORS';
            results.eligibility = 'INSUFFICIENT_DATA';
        }

        return results;
    }

    /**
     * Calculate scores for multiple symbols
     */
    async calculateBatch(symbols) {
        const results = [];
        for (const symbol of symbols) {
            const score = await this.calculateCompositeScore(symbol);
            results.push({ symbol, ...score });
        }
        return results;
    }
}

module.exports = { ScoringEngine, WEIGHTS, MODEL_VERSION };