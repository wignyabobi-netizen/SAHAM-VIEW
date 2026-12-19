#!/usr/bin/env node
/**
 * Manual script to publish rankings to Cloudflare Worker
 * Usage: node scripts/publish-rankings.js [options]
 * 
 * Environment variables:
 * - CLOUDFLARE_WORKER_URL: URL of the publish endpoint
 * - INGEST_API_SECRET: Secret key for authentication
 * 
 * Or use command line flags:
 * --url <worker_url>     Cloudflare Worker URL
 * --secret <secret>      Ingest API secret
 * --dry-run              Simulate without actually publishing
 */

const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const DB_PATH = path.join(__dirname, '..', 'data', 'saham_intelligence.db');
const CLOUDFLARE_WORKER_URL = process.env.CLOUDFLARE_WORKER_URL || process.argv.includes('--url') 
    ? process.env.CLOUDFLARE_WORKER_URL || process.argv[process.argv.indexOf('--url') + 1]
    : null;
const INGEST_API_SECRET = process.env.INGEST_API_SECRET || process.argv.includes('--secret')
    ? process.env.INGEST_API_SECRET || process.argv[process.argv.indexOf('--secret') + 1]
    : null;
const DRY_RUN = process.argv.includes('--dry-run');

async function getLastCycleRankings() {
    return new Promise((resolve, reject) => {
        const db = new sqlite3.Database(DB_PATH);
        
        // Get the latest cycle_id from rankings
        db.get(`SELECT DISTINCT cycle_id FROM rankings ORDER BY cycle_id DESC LIMIT 1`, (err, row) => {
            if (err || !row) {
                db.close();
                return reject(new Error('No rankings found'));
            }
            
            const cycleId = row.cycle_id;
            
            db.all(`
                SELECT symbol, rank, ranking_score, ranking_change, buy_price, sell_price, 
                       ranking_reason, verification_status, accuracy, eligibility
                FROM rankings 
                WHERE cycle_id = ? 
                ORDER BY rank ASC
            `, [cycleId], (err2, rows) => {
                db.close();
                if (err2) return reject(err2);
                
                const candidates = rows.map(r => ({
                    symbol: r.symbol,
                    rank: r.rank,
                    score: r.ranking_score,
                    change: r.ranking_change,
                    buy_price: r.buy_price,
                    sell_price: r.sell_price,
                    reason: r.ranking_reason,
                    verification_status: r.verification_status,
                    accuracy: r.accuracy,
                    eligibility: r.eligibility,
                    calculated_at: new Date().toISOString()
                }));
                
                resolve({ cycleId, candidates });
            });
        });
    });
}

async function publishRankings() {
    if (!CLOUDFLARE_WORKER_URL || !INGEST_API_SECRET) {
        console.error('Error: Missing CLOUDFLARE_WORKER_URL or INGEST_API_SECRET');
        console.error('Set via environment variables or --url/--secret flags');
        process.exit(1);
    }

    try {
        const { cycleId, candidates } = await getLastCycleRankings();
        
        const payload = {
            ranking: candidates,
            cycle_id: cycleId,
            revision: Date.now(),
            calculated_at: new Date().toISOString()
        };

        if (DRY_RUN) {
            console.log('[DRY RUN] Would publish:');
            console.log(JSON.stringify(payload, null, 2));
            return;
        }

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 10000);

        console.log(`[PUBLISHER] Publishing ${candidates.length} candidates from cycle ${cycleId}...`);

        const response = await fetch(CLOUDFLARE_WORKER_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${INGEST_API_SECRET}`
            },
            body: JSON.stringify(payload),
            signal: controller.signal
        });

        clearTimeout(timeoutId);

        const result = await response.json().catch(() => ({ error: response.statusText }));
        
        if (response.ok) {
            console.log('[PUBLISHER] Success:', result.message || 'Published successfully');
        } else {
            console.error('[PUBLISHER] Error:', response.status, result);
            process.exit(1);
        }
    } catch (error) {
        if (error.name === 'AbortError') {
            console.error('[PUBLISHER] Request timeout');
        } else {
            console.error('[PUBLISHER] Error:', error.message);
        }
        process.exit(1);
    }
}

// CLI usage
if (require.main === module) {
    publishRankings().catch(e => {
        console.error(e);
        process.exit(1);
    });
}

module.exports = { publishRankings, getLastCycleRankings };