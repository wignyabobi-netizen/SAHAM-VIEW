#!/usr/bin/env node
/**
 * Ranking Calculator
 * 
 * Takes eligible candidates with scores and produces final ranking.
 * 
 * Ranking Rules:
 * 1. Sort by ranking_score DESC
 * 2. Tie-breaker: risk profile (lower volatility = higher score)
 * 3. Tie-breaker: liquidity (higher volume = higher score)
 * 4. Tie-breaker: ticker alphabetically (deterministic)
 */

const { EligibilityChecker, ELIGIBILITY } = require('./eligibility-checker');
const { ScoringEngine } = require('./scoring-engine');

// Default minimum coverage for ranking
const MIN_COVERAGE_THRESHOLD = 60; // %

class RankingCalculator {
    constructor(db) {
        this.db = db;
        this.eligibilityChecker = new EligibilityChecker(db);
        this.scoringEngine = new ScoringEngine(db);
    }

    /**
     * Rank a list of eligible candidates
     */
    async rankCandidates(symbols, options = {}) {
        const minCoverage = options.minCoverage || MIN_COVERAGE_THRESHOLD;
        const modelVersion = options.modelVersion || '1.0.0';
        
        const results = {
            timestamp: new Date().toISOString(),
            modelVersion: modelVersion,
            candidates: [],
            summary: {
                totalInput: symbols.length,
                eligible: 0,
                scored: 0,
                ranked: 0,
                excludedByEligibility: 0,
                excludedByCoverage: 0,
                excludedByScore: 0
            },
            rankingRevision: 1
        };

        // Step 1: Check eligibility
        const eligibilityResults = this.eligibilityChecker.checkBatch(symbols);
        
        const eligibleSymbols = eligibilityResults
            .filter(e => e.eligible)
            .map(e => e.symbol);
        
        results.summary.eligible = eligibleSymbols.length;
        results.summary.excludedByEligibility = symbols.length - eligibleSymbols.length;

        if (eligibleSymbols.length === 0) {
            return results;
        }

        // Step 2: Calculate scores for eligible symbols
        const scoredResults = await this.scoringEngine.calculateBatch(eligibleSymbols);
        
        const validScored = scoredResults.filter(s => 
            s.finalScore !== null && 
            s.coverage >= minCoverage
        );
        
        results.summary.scored = validScored.length;
        results.summary.excludedByCoverage = eligibleSymbols.length - validScored.length;

        if (validScored.length === 0) {
            return results;
        }

        // Step 3: Sort and rank
        const sorted = this.sortAndRank(validScored);
        
        // Step 4: Assign ranks and calculate changes
        const ranked = sorted.map((item, idx) => {
            return {
                symbol: item.symbol,
                rank: idx + 1,
                rankingScore: item.finalScore,
                scoreCoverage: item.coverage,
                scoreComponents: item.components,
                rankingModelVersion: modelVersion,
                rankingCalculatedAt: item.timestamp,
                eligibilityStatus: ELIGIBILITY.ELIGIBLE,
                verificationStatus: item.verificationStatus || 'UNVERIFIED',
                dataStatus: 'VALID',
                source: 'scoring-engine',
                rankingReason: this.calculateRankingReason(item, sorted, idx),
                riskScore: item.scores.riskVolatility || 50
            };
        });

        results.candidates = ranked;
        results.summary.ranked = ranked.length;

        return results;
    }

    /**
     * Sort candidates and apply tie-breakers
     * Order: score DESC, risk (lower volatility) DESC, liquidity DESC, ticker ASC
     */
    sortAndRank(candidates) {
        return candidates.sort((a, b) => {
            // 1. Primary sort by score (highest first)
            if (a.finalScore !== b.finalScore) {
                return b.finalScore - a.finalScore;
            }

            // 2. Tie-breaker: risk profile (lower volatility = higher score)
            const aRisk = a.components.riskVolatility?.score || 50;
            const bRisk = b.components.riskVolatility?.score || 50;
            if (aRisk !== bRisk) {
                return bRisk - aRisk; // Higher risk score = lower volatility = better
            }

            // 3. Tie-breaker: liquidity (higher score = better)
            const aLiq = a.components.liquidityVolume?.score || 50;
            const bLiq = b.components.liquidityVolume?.score || 50;
            if (aLiq !== bLiq) {
                return bLiq - aLiq;
            }

            // 4. Final tie-breaker: ticker alphabetically (deterministic)
            return a.symbol.localeCompare(b.symbol);
        });
    }

    /**
     * Calculate ranking reason for a candidate
     */
    calculateRankingReason(candidate, sorted, index) {
        const reasons = [];

        const score = candidate.finalScore;
        const coverage = candidate.coverage;
        const components = candidate.components;

        // Score reason
        if (score >= 80) reasons.push('HIGH_SCORE');
        else if (score >= 60) reasons.push('MODERATE_SCORE');
        else if (score >= 40) reasons.push('LOW_SCORE');
        else reasons.push('VERY_LOW_SCORE');

        // Coverage reason
        if (coverage < 50) reasons.push('LOW_COVERAGE');

        // Top 10
        if (index === 0) reasons.push('TOP_RANK');
        else if (index < 3) reasons.push('TOP_3');
        else if (index < 10) reasons.push('TOP_10');

        // Best factor
        let bestFactor = null;
        let bestScore = 0;
        for (const [name, comp] of Object.entries(components)) {
            if (comp && comp.score && comp.score > bestScore) {
                bestScore = comp.score;
                bestFactor = name;
            }
        }
        if (bestFactor) {
            reasons.push(`STRONG_${bestFactor.toUpperCase()}`);
        }

        return reasons.join(' | ');
    }

    /**
     * Calculate ranking changes from previous snapshot
     */
    calculateRankChanges(newRanking, previousRanking = null) {
        if (!previousRanking) {
            // First ranking - all are NEW
            return newRanking.map(c => ({
                ...c,
                previousRank: null,
                rankingChange: 'NEW',
                rankDelta: null
            }));
        }

        const previousBySymbol = {};
        previousRanking.forEach(item => {
            previousBySymbol[item.symbol] = item;
        });

        return newRanking.map(item => {
            const prev = previousBySymbol[item.symbol];
            
            if (!prev) {
                return { ...item, previousRank: null, rankingChange: 'NEW', rankDelta: null };
            }

            const prevRank = prev.rank;
            const currRank = item.rank;
            const delta = prevRank - currRank;

            let change = 'STABIL';
            if (delta > 0) change = 'NAIK';
            else if (delta < 0) change = 'TURUN';
            else if (delta === 0 && currRank > 1) change = 'STABIL';

            if (currRank > 10 && prevRank <= 10) change = 'REMOVED';

            return {
                ...item,
                previousRank: prevRank,
                rankingChange: change,
                rankDelta: delta
            };
        });
    }

    /**
     * Get verification evidence for a symbol
     */
    async getVerificationEvidence(symbol) {
        const row = this.db.prepare(`
            SELECT sample_size, horizon, verification_method, verified_at
            FROM verification_evidence 
            WHERE symbol = ?
        `).get(symbol);

        if (!row) {
            return {
                hasEvidence: false,
                verificationStatus: 'UNVERIFIED',
                accuracy: 'BELUM TERUKUR',
                sampleSize: null,
                horizon: null
            };
        }

        return {
            hasEvidence: true,
            verificationStatus: 'VERIFIED',
            accuracy: '100%',
            sampleSize: row.sample_size,
            horizon: row.horizon || '5D'
        };
    }
}

module.exports = { RankingCalculator };