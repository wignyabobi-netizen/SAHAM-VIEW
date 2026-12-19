#!/usr/bin/env node
/**
 * SAHAM-Intelligence Supervisor - Event-driven version
 * Replaces polling setTimeout with TaskQueue event-driven architecture
 */

const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');
const { EventEmitter } = require('events');
const http = require('http');
const TaskQueue = require('./task-queue');
const { eventBus, EVENTS } = require('../runtime/events');

const DASHBOARD_HOST = process.env.DASHBOARD_HOST || '127.0.0.1';
const DASHBOARD_PORT = process.env.SAHAM_PORT || 31419;
const CLOUDFLARE_WORKER_URL = process.env.CLOUDFLARE_WORKER_URL;
const INGEST_API_SECRET = process.env.INGEST_API_SECRET;

const DB_PATH = path.join(__dirname, '..', 'data', 'saham_intelligence.db');
const STATE_KEY = 'supervisor_status';
const PID_KEY = 'supervisor_pid';
const LOG_DIR = path.join(__dirname, '..', 'logs');

class StockSupervisor {
    constructor() {
        this.isRunning = false;
        this.processes = new Map();
        this.cycleId = null;
        this.eventBus = new EventEmitter();
        this.taskQueue = new TaskQueue();
        this._shutdown = false;
        this.ensureDirs();
        this._setupTaskHandlers();
        this._setupEventListeners();
    }

    ensureDirs() {
        if (!fs.existsSync(LOG_DIR)) {
            fs.mkdirSync(LOG_DIR, { recursive: true });
        }
    }

    db() {
        return new sqlite3.Database(DB_PATH);
    }

    getState() {
        try {
            const db = this.db();
            const row = db.prepare(`SELECT value FROM supervisor_state WHERE key = ?`).get(STATE_KEY);
            db.close();
            return row ? JSON.parse(row.value) : { running: false };
        } catch(e) {
            return { running: false };
        }
    }

    saveState(state) {
        try {
            const db = this.db();
            db.prepare(`
                INSERT INTO supervisor_state (key, value) 
                VALUES (?, ?) 
                ON CONFLICT(key) DO UPDATE SET value = ?, updated_at = CURRENT_TIMESTAMP
            `).run(STATE_KEY, JSON.stringify(state), JSON.stringify(state));
            db.close();
        } catch(e) {
            console.error('Failed to save state:', e.message);
        }
    }

    savePid(pid) {
        try {
            const db = this.db();
            db.prepare(`
                INSERT INTO supervisor_state (key, value) 
                VALUES (?, ?) 
                ON CONFLICT(key) DO UPDATE SET value = ?, updated_at = CURRENT_TIMESTAMP
            `).run(PID_KEY, pid.toString(), pid.toString());
            db.close();
        } catch(e) {}
    }

    getPid() {
        try {
            const db = this.db();
            const row = db.prepare(`SELECT value FROM supervisor_state WHERE key = ?`).get(PID_KEY);
            db.close();
            return row ? parseInt(row.value, 10) : null;
        } catch(e) {
            return null;
        }
    }

    isAlreadyRunning() {
        const pid = this.getPid();
        if (!pid) return false;
        try {
            process.kill(pid, 0);
            return true;
        } catch {
            return false;
        }
    }

    checkMarketStatus() {
        const now = new Date();
        const wib = new Date(now.toLocaleString("en-US", {timeZone: "Asia/Jakarta"}));
        const day = wib.getDay();
        const hour = wib.getHours();
        const minute = wib.getMinutes();
        
        const isWeekend = day === 0 || day === 6;
        const isMarketHours = (hour > 9 || (hour === 9 && minute >= 0)) && (hour < 16 || (hour === 15 && minute < 30));
        const isOpen = !isWeekend && isMarketHours;
        
        return {
            isOpen,
            timestamp: wib.toISOString(),
            timezone: 'WIB',
            status: isWeekend ? 'WEEKEND_CLOSE' : (isOpen ? 'OPEN' : 'CLOSED'),
            day: ['MINGGU', 'SENIN', 'SELASA', 'RABU', 'KAMIS', 'JUMA\'', 'SABTU'][day],
            hour,
            minute
        };
    }

    /** Setup task handlers for the queue */
    _setupTaskHandlers() {
        // Cycle task handler
        this.taskQueue.on('cycle', async (task) => {
            await this._runCycle(task);
        });
    }

    /** Setup event listeners for data events */
    _setupEventListeners() {
        // Listen for data:new events
        this.eventBus.on('data:new', (data) => {
            this.taskQueue.enqueue({
                type: 'cycle',
                payload: { source: data.source, symbol: data.symbol, trigger: 'data_new' },
                idempotencyKey: `cycle-${data.source}-${data.symbol}-${Date.now()}`
            }, { priority: 10 });
        });

        // Listen for market:open events
        this.eventBus.on('market:open', () => {
            this.taskQueue.enqueue({
                type: 'cycle',
                payload: { trigger: 'market_open' },
                idempotencyKey: `cycle-market-open-${Date.now()}`
            }, { priority: 5 });
        });

        // Listen for manual trigger (NYALA)
        this.eventBus.on('manual:trigger', () => {
            this.taskQueue.enqueue({
                type: 'cycle',
                payload: { trigger: 'manual' },
                idempotencyKey: `cycle-manual-${Date.now()}`
            }, { priority: 15 });
        });
    }

    /** Emit event for external triggers (also to shared event bus) */
    _emitShared(event, data) {
        this.eventBus.emit(event, data);
        eventBus.emit(event, data);
    }

    /** Emit event for external triggers */
    emitEvent(event, data) {
        this.eventBus.emit(event, data);
    }

    /** Send HTTP notification to dashboard server (cross-process) */
    _notifyDashboardChange() {
        const reqBody = JSON.stringify({
            event: EVENTS.RANKING_UPDATED,
            timestamp: new Date().toISOString(),
            cycleId: this.cycleId
        });

        const options = {
            hostname: DASHBOARD_HOST,
            port: DASHBOARD_PORT,
            path: '/internal/events/ranking-updated',
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(reqBody),
                'X-Internal-Event': '1'
            },
            timeout: 5000
        };

        const req = http.request(options, (res) => {
            // Response received - notification sent successfully
            if (res.statusCode !== 200) {
                console.log(`[SUPERVISOR] Dashboard notification returned ${res.statusCode}`);
            }
        });

        req.on('error', (e) => {
            // Dashboard may be offline - this is OK, DB is source of truth
            console.log(`[SUPERVISOR] Dashboard notification: ${e.code === 'ECONNREFUSED' ? 'dashboard offline' : e.message}`);
        });

        req.on('timeout', () => {
            req.destroy();
        });

        req.write(reqBody);
        req.end();
    }

    /** Run a single cycle (event-driven) */
    async _runCycle(task) {
        if (this._shutdown) return;

        this.cycleId = `cycle_${Date.now()}`;
        console.log(`[SUPERVISOR] Running cycle: ${this.cycleId}`, task?.payload?.trigger || '');

        try {
            await this.runAgents();
            const rankingResult = await this.updateRanking();
            
            // Publish to Cloudflare Worker (non-blocking)
            if (rankingResult.count > 0) {
                this._publishToCloudflare(this.cycleId, rankingResult.revision, rankingResult.count)
                    .catch(err => console.error('[SUPERVISOR] Cloudflare publish error:', err));
            }
            
            // Send HTTP notification to dashboard (cross-process)
            this._notifyDashboardChange();
            
            const state = this.getState();
            this.saveState({
                ...state,
                lastCycle: this.cycleId,
                updatedAt: new Date().toISOString()
            });

            // Emit events to both local and shared event bus
            // Note: For cross-process SSE updates, use /api/ranking endpoint
            this._emitShared(EVENTS.CYCLE_COMPLETED);
            this._emitShared(EVENTS.RANKING_UPDATED);

        } catch (e) {
            console.error('[SUPERVISOR] Cycle error:', e.message);
        }
    }

    /** Run agents (placeholder for now) */
    async runAgents() {
        console.log('[SUPERVISOR] Running agent pipeline...');
        return { status: 'cycle_complete' };
    }

    /** Update ranking from database using Dynamic Ranking Engine */
    async updateRanking() {
        console.log('[SUPERVISOR] Updating ranking with Dynamic Ranking Engine...');
        
        const { ScoringEngine } = require('./scoring-engine');
        const { EligibilityChecker, ELIGIBILITY } = require('./eligibility-checker');
        const { RankingCalculator } = require('./ranking-calculator');
        
        const db = this.db();
        const engine = new ScoringEngine(db);
        const eligibilityChecker = new EligibilityChecker(db);
        const calculator = new RankingCalculator(db);
        
        // Get all active instruments
        const instruments = db.prepare(`
            SELECT symbol FROM instruments 
            WHERE is_active = 1
        `).all();
        
        const symbols = instruments.map(i => i.symbol);
        
        if (symbols.length === 0) {
            console.log('[SUPERVISOR] No candidates to rank');
            db.close();
            return { count: 0 };
        }
        
        console.log(`[SUPERVISOR] Checking eligibility for ${symbols.length} candidates...`);
        
        // Step 1: Check eligibility
        const eligibilityResults = eligibilityChecker.checkBatch(symbols);
        const summary = eligibilityChecker.getSummary(eligibilityResults);
        
        console.log(`[SUPERVISOR] Eligible: ${summary.eligible}, Ineligible: ${summary.ineligible}`);
        
        const eligibleSymbols = summary.eligibleSymbols;
        
        if (eligibleSymbols.length === 0) {
            console.log('[SUPERVISOR] No eligible candidates after filtering');
            db.close();
            return { count: 0, eligible: 0, ineligible: symbols.length };
        }
        
        // Step 2: Calculate scores for eligible candidates
        console.log(`[SUPERVISOR] Calculating scores for ${eligibleSymbols.length} eligible candidates...`);
        
        // Get previous ranking for change calculation
        const previousRanking = db.prepare(`
            SELECT symbol, rank FROM rankings 
            WHERE cycle_id = ? AND status != 'DELETED'
        `).all(this.cycleId || this.cycleId).map(r => ({ symbol: r.symbol, rank: r.rank }));
        
        // Step 3: Get verification evidence
        const candidatesWithEvidence = [];
        for (const symbol of eligibleSymbols) {
            const evidence = await calculator.getVerificationEvidence(symbol);
            candidatesWithEvidence.push({ symbol, verification: evidence });
        }
        
        // Step 4: Rank candidates
        const rankingResult = await calculator.rankCandidates(eligibleSymbols);
        
        // Update verification status from evidence
        rankingResult.candidates.forEach(c => {
            const evidence = candidatesWithEvidence.find(e => e.symbol === c.symbol);
            if (evidence && evidence.verification.hasEvidence) {
                c.verificationStatus = 'VERIFIED';
                c.accuracy = evidence.verification.accuracy;
                c.accuracySampleSize = evidence.verification.sampleSize;
                c.accuracyHorizon = evidence.verification.horizon;
            } else {
                c.verificationStatus = 'UNVERIFIED';
                c.accuracy = 'BELUM TERUKUR';
                c.accuracySampleSize = null;
                c.accuracyHorizon = null;
            }
        });
        
        // Step 5: Calculate rank changes
        const rankedWithChanges = calculator.calculateRankChanges(
            rankingResult.candidates, 
            previousRanking.length > 0 ? previousRanking : null
        );
        
        // Step 6: Save rankings to database
        console.log(`[SUPERVISOR] Saving ${rankedWithChanges.length} rankings to database...`);
        
        // Start transaction
        db.prepare('BEGIN TRANSACTION').run();
        
        try {
            // Delete old rankings for this cycle
            db.prepare(`DELETE FROM rankings WHERE cycle_id = ?`).run(this.cycleId);
            
            // Calculate revision number
            const revision = db.prepare(`SELECT COALESCE(MAX(revision), 0) + 1 as next_rev FROM ranking_snapshots`).get();
            const newRevision = revision.next_rev;
            
            // Save ranking snapshot
            db.prepare(`
                INSERT INTO ranking_snapshots (revision, cycle_id, model_version, calculated_at, total_candidates)
                VALUES (?, ?, ?, CURRENT_TIMESTAMP, ?)
            `).run(newRevision, this.cycleId, '1.0.0', rankedWithChanges.length);
            
            // Save each ranking
            const insertStmt = db.prepare(`
                INSERT INTO rankings (
                    cycle_id, symbol, rank, composite_score, status, created_at,
                    ranking_score, score_coverage, score_components, ranking_model_version,
                    ranking_calculated_at, ranking_eligibility, verification_status,
                    previous_rank, ranking_change, ranking_reason,
                    buy_price, sell_price, lot_buy, lot_sell, accuracy,
                    accuracy_sample_size, accuracy_horizon, source, timestamp
                ) VALUES (?, ?, ?, ?, 'PENDING', CURRENT_TIMESTAMP, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            `);
            
            for (const c of rankedWithChanges) {
                insertStmt.run(
                    this.cycleId,
                    c.symbol,
                    c.rank,
                    c.rankingScore,
                    'PENDING',
                    c.rankingScore,
                    c.scoreCoverage,
                    JSON.stringify(c.scoreComponents),
                    c.rankingModelVersion,
                    c.rankingCalculatedAt,
                    c.eligibilityStatus,
                    c.verificationStatus,
                    c.previousRank,
                    c.rankingChange,
                    c.rankingReason,
                    c.buyPrice || 0,
                    c.sellPrice || 0,
                    100, // lot_buy
                    100, // lot_sell
                    c.accuracy || 'BELUM TERUKUR',
                    c.accuracySampleSize,
                    c.accuracyHorizon,
                    'dynamic-ranking-engine',
                    c.rankingCalculatedAt
                );
            }
            
            db.prepare('COMMIT').run();
            
            db.close();
            console.log(`[SUPERVISOR] Successfully ranked ${rankedWithChanges.length} candidates`);
            
            // Notify dashboard of ranking update
            this._notifyDashboardChange();
            
            return {
                count: rankedWithChanges.length,
                eligible: summary.eligible,
                ineligible: summary.ineligible,
                revision: newRevision,
                modelVersion: '1.0.0'
            };
        } catch (error) {
            db.prepare('ROLLBACK').run();
            db.close();
            console.error(`[SUPERVISOR] Error saving rankings: ${error.message}`);
            throw error;
        }
    }

    /** Publish rankings to Cloudflare Worker KV store */
    async _publishToCloudflare(cycleId, revision, count) {
        if (!CLOUDFLARE_WORKER_URL || !INGEST_API_SECRET) {
            console.log('[SUPERVISOR] Cloudflare Worker URL or INGEST_API_SECRET not configured - skipping publish');
            return { success: false, reason: 'not_configured' };
        }

        try {
            const db = this.db();
            
            // Fetch latest rankings from database
            const rows = db.prepare(`
                SELECT symbol, rank, ranking_score, ranking_change, buy_price, sell_price, 
                       ranking_reason, verification_status, accuracy, eligibility
                FROM rankings 
                WHERE cycle_id = ? 
                ORDER BY rank ASC
            `).all(cycleId);
            
            db.close();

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

            const payload = {
                ranking: candidates,
                cycle_id: cycleId,
                revision: revision,
                calculated_at: new Date().toISOString()
            };

            // Use AbortController for timeout (Node.js 24+)
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 10000);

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

            if (response.ok) {
                const result = await response.json();
                console.log(`[SUPERVISOR] Successfully published ${candidates.length} candidates to Cloudflare Worker`);
                return { success: true, count: candidates.length, ...result };
            } else {
                const error = await response.json().catch(() => ({ error: response.statusText }));
                console.error(`[SUPERVISOR] Failed to publish to Cloudflare Worker: ${response.status}`, error);
                return { success: false, status: response.status, error };
            }
        } catch (error) {
            if (error.name === 'AbortError') {
                console.error('[SUPERVISOR] Cloudflare publish timeout');
                return { success: false, error: 'timeout' };
            }
            console.error('[SUPERVISOR] Error publishing to Cloudflare Worker:', error.message);
            return { success: false, error: error.message };
        }
    }

    /** NYALA - Event-driven start */
    async nyala() {
        if (this.isAlreadyRunning()) {
            console.log('[SUPERVISOR] Already running');
            return { status: 'already_running' };
        }

        const currentPid = process.pid;
        this.savePid(currentPid);
        
        const state = {
            running: true,
            startedAt: new Date().toISOString(),
            pid: currentPid,
            mode: 'event-driven',
            lastCycle: null
        };
        this.saveState(state);

        console.log('[SUPERVISOR] Starting NYALA mode (event-driven)...');
        this.isRunning = true;
        this._shutdown = false;

        // Emit start event
        this._emitShared(EVENTS.SUPERVISOR_STARTED);

        // Start the worker (non-blocking)
        setImmediate(() => this.taskQueue.runWorker());

        // Trigger initial cycle
        if (!this._shutdown) {
            this.emitEvent('manual:trigger');
        }

        return { status: 'started', pid: currentPid, mode: 'event-driven' };
    }

    /** MATI - Graceful shutdown */
    async mati() {
        const state = this.getState();
        if (!state.running) {
            console.log('[SUPERVISOR] Already stopped');
            return { status: 'already_stopped' };
        }

        console.log('[SUPERVISOR] Stopping MATI mode (graceful shutdown)...');
        this._shutdown = true;
        this.isRunning = false;

        // Emit stop event
        this._emitShared(EVENTS.SUPERVISOR_STOPPED);

        // Close task queue gracefully
        this.taskQueue.close();

        const stopState = {
            running: false,
            stoppedAt: new Date().toISOString(),
            lastCycle: this.cycleId
        };
        this.saveState(stopState);
        
        // Remove PID
        try {
            const db = this.db();
            db.prepare(`DELETE FROM supervisor_state WHERE key = ?`).run(PID_KEY);
            db.close();
        } catch(e) {}

        return { status: 'stopped' };
    }

    async status() {
        const state = this.getState();
        const marketStatus = this.checkMarketStatus();
        const queueStatus = this.taskQueue.getStatus();
        
        return {
            supervisor: {
                running: state.running,
                startedAt: state.startedAt,
                stoppedAt: state.stoppedAt
            },
            market: marketStatus,
            cycle: this.cycleId,
            dbPath: DB_PATH,
            queue: queueStatus
        };
    }

    close() {
        this._shutdown = true;
        this.taskQueue.close();
    }
}

module.exports = StockSupervisor;

// CLI usage
if (require.main === module) {
    (async () => {
        const cmd = process.argv[2];
        const sup = new StockSupervisor();

        try {
            switch (cmd) {
                case 'nyala':
                    console.log(JSON.stringify(await sup.nyala(), null, 2));
                    break;
                case 'mati':
                    console.log(JSON.stringify(await sup.mati(), null, 2));
                    break;
                case 'status':
                    console.log(JSON.stringify(await sup.status(), null, 2));
                    break;
                default:
                    console.log('Usage: stock-supervisor.js [nyala|mati|status]');
            }
        } catch (e) {
            console.error('Error:', e.message);
            process.exit(1);
        } finally {
            sup.close();
        }
    })();
}