// SAHAM-Intelligence Dashboard Server
// Web server for ranking display using sqlite3 CLI
const express = require('express');
const path = require('path');
const { execFile } = require('child_process');
const fs = require('fs');
const { eventBus, EVENTS } = require('./events');

// __dirname is available globally in CommonJS
const __root = path.resolve(__dirname, '..');
const DB_PATH = path.join(__root, 'data', 'saham_intelligence.db').replace(/\\/g, '/');
const PORT = process.env.SAHAM_PORT || 31419;

const app = express();
app.use(express.json());

// Helper: execute sqlite3 query using execFile (no shell)
function queryDatabase(sql) {
    return new Promise((resolve) => {
        execFile('sqlite3', [DB_PATH, sql], (error, stdout, stderr) => {
            if (error) {
                resolve(null);
            } else {
                resolve(stdout.trim());
            }
        });
    });
}

// Helper: get supervisor status
async function getSupervisorStatus() {
    const result = await queryDatabase(
        `SELECT value FROM supervisor_state WHERE key = 'supervisor_status'`
    );
    if (result) {
        try {
            return JSON.parse(result);
        } catch {}
    }
    return { status: 'STOPPED' };
}

// Helper: format price for frontend
function formatPrice(val) {
    if (!val || val === 'null') return '—';
    const num = Number(val);
    if (isNaN(num)) return '—';
    return num.toLocaleString('id-ID', { maximumFractionDigits: 0 });
}

// Helper: check if candidate is verified
// Note: ACTIVE is operational status, not verification status
// Only truly verified candidates have VERIFIED/TERVERIFIKASI/APPROVED/etc.
function isVerified(status) {
    const verifiedStatuses = ['VERIFIED', 'TERVERIFIKASI', 'APPROVED', 'PASS', 'PASSED', 'LOLOS', 'VALID', 'OK'];
    return verifiedStatuses.includes(status?.toUpperCase());
}

// Helper: parse ranking row to object
function parseRankingRow(line) {
    if (!line.trim()) return null;
    const cols = line.split('|');
    if (cols.length < 21) return null;
    
    const verificationStatus = cols[19] || 'ACTIVE';
    return {
        rank: Number(cols[8]) || 0,
        symbol: cols[0],
        buy_price: Number(cols[1]),
        sell_price: Number(cols[2]),
        lot_buy: Number(cols[3]),
        lot_sell: Number(cols[4]),
        accuracy: cols[5],
        score: Number(cols[6]),
        created_at: cols[7],
        verification_status: verificationStatus,
        company_name: cols[9] || undefined,
        market_price: cols[10] ? Number(cols[10]) : undefined,
        trend: cols[11] || 'STABIL',
        net_return: cols[12] ? Number(cols[12]) : undefined,
        risk_reward: cols[13] ? Number(cols[13]) : undefined,
        data_status: cols[14] || undefined,
        source: cols[15] || undefined,
        timestamp: cols[16] || undefined,
        accuracy_sample_size: cols[17] ? Number(cols[17]) : null,
        accuracy_horizon: cols[18] || null,
        ranking_change: cols[20] ? Number(cols[20]) : null,
        buy_price_formatted: formatPrice(cols[1]),
        sell_price_formatted: formatPrice(cols[2])
    };
}

// Helper: parse ranking row for frontend (with different field names)
function parseRankingRowForFrontend(line) {
    if (!line.trim()) return null;
    const cols = line.split('|');
    if (cols.length < 21) return null;
    
    const verificationStatus = cols[19] || 'ACTIVE';
    return {
        rank: Number(cols[8]) || 0,
        ticker: cols[0],
        companyName: cols[9] || undefined,
        marketPrice: cols[10] ? formatPrice(cols[10]) : undefined,
        buyPrice: formatPrice(cols[1]),
        buyLot: String(Math.trunc(Number(cols[3]) || 0)),
        sellPrice: formatPrice(cols[2]),
        sellLot: String(Math.trunc(Number(cols[4]) || 0)),
        trend: cols[11] || 'STABIL',
        netReturn: cols[12] ? String(Number(cols[12])) : undefined,
        accuracy: cols[5],
        accuracy_sample_size: cols[17] ? Number(cols[17]) : null,
        accuracy_horizon: cols[18] || null,
        riskReward: cols[13] ? String(Number(cols[13])) : undefined,
        dataStatus: cols[14] || undefined,
        verificationStatus: verificationStatus,
        source: cols[15] || undefined,
        timestamp: cols[16] || undefined,
        ranking_change: cols[20] ? Number(cols[20]) : null,
    };
}

// API: Get rankings (frontend expects /api/rankings)
app.get('/api/rankings', async (req, res) => {
    try {
        const rows = await queryDatabase(
            `SELECT symbol, buy_price, sell_price, lot_buy, lot_sell, accuracy, score, created_at, rank,
                    company_name, market_price, trend, net_return, risk_reward, data_status, source,
                    timestamp, accuracy_sample_size, accuracy_horizon, verification_status, ranking_change
              FROM rankings WHERE status = 'ACTIVE' ORDER BY rank ASC LIMIT 20`
        );
        
        if (!rows) {
            return res.json({ error: 'Database error', rankings: [] });
        }
        
        const results = rows.split('\n').map(parseRankingRow).filter(Boolean);
        results.sort((a, b) => a.rank - b.rank);
        
        const supervisorStatus = await getSupervisorStatus();
        
        res.json({
            rankings: results,
            supervisor_status: supervisorStatus.status || 'STOPPED',
            last_updated: new Date().toISOString()
        });
    } catch (e) {
        res.status(500).json({ error: e.message, rankings: [] });
    }
});

// Frontend expects /api/ranking (singular)
app.get('/api/ranking', async (req, res) => {
    try {
        const rows = await queryDatabase(
            `SELECT symbol, buy_price, sell_price, lot_buy, lot_sell, accuracy, score, created_at, rank,
                    company_name, market_price, trend, net_return, risk_reward, data_status, source,
                    timestamp, accuracy_sample_size, accuracy_horizon, verification_status, ranking_change
              FROM rankings WHERE status = 'ACTIVE' ORDER BY rank ASC LIMIT 20`
        );
        
        if (!rows) {
            return res.json({ ranking: [], meta: { status: 'STOPPED', market: 'CLOSED', data: 'STALE', timestamp: new Date().toISOString() } });
        }
        
        const supervisorStatus = await getSupervisorStatus();
        const now = new Date();
        const wib = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Jakarta" }));
        const day = wib.getDay();
        const hour = wib.getHours();
        const minute = wib.getMinutes();
        const isWeekend = day === 0 || day === 6;
        const isMarketHours = (hour > 9 || (hour === 9 && minute >= 0)) && (hour < 16 || (hour === 15 && minute < 30));
        const isMarketOpen = !isWeekend && isMarketHours;
        
        const candidates = rows.split('\n').map(parseRankingRowForFrontend).filter(Boolean);
        candidates.sort((a, b) => a.rank - b.rank);
        
        res.json({
            ranking: candidates,
            meta: {
                status: supervisorStatus.status || 'STOPPED',
                market: isMarketOpen ? 'OPEN' : 'CLOSED',
                data: isMarketOpen ? 'LIVE' : 'HISTORICAL',
                timestamp: wib.toISOString(),
                activeCandidates: candidates.length,
            }
        });
    } catch (e) {
        res.status(500).json({ 
            ranking: [], 
            meta: { 
                status: 'STOPPED', 
                market: 'CLOSED', 
                data: 'STALE', 
                timestamp: new Date().toISOString(),
                activeCandidates: 0 
            } 
        });
    }
});

// Frontend expects /api/system/status
app.get('/api/system/status', async (req, res) => {
    const supervisorStatus = await getSupervisorStatus();
    res.json({
        status: supervisorStatus.status || 'STOPPED',
        data_source_status: 'DATABASE',
        last_update: new Date().toISOString()
    });
});

// Frontend expects /api/market/status
app.get('/api/market/status', (req, res) => {
    const now = new Date();
    const wib = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Jakarta" }));
    const day = wib.getDay();
    const hour = wib.getHours();
    const minute = wib.getMinutes();
    const isWeekend = day === 0 || day === 6;
    const isMarketHours = (hour > 9 || (hour === 9 && minute >= 0)) && (hour < 16 || (hour === 15 && minute < 30));
    const isOpen = !isWeekend && isMarketHours;
    
    res.json({
        status: isOpen ? 'OPEN' : 'CLOSED',
        timestamp: wib.toISOString(),
        is_historical: !isOpen
    });
});

// SSE endpoint for streaming - event-driven (no polling interval)
app.get('/api/ranking/stream', async (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    
    let closed = false;
    
    // Send heartbeat every 30s to keep connection alive (required for SSE)
    const heartbeat = setInterval(() => {
        if (closed) return;
        res.write(':keep-alive\n\n');
    }, 30000);
    
    // Send initial data immediately
    const sendUpdate = async () => {
        if (closed) return;
        try {
            const supervisorStatus = await getSupervisorStatus();
            const now = new Date();
            const wib = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Jakarta" }));
            const day = wib.getDay();
            const hour = wib.getHours();
            const minute = wib.getMinutes();
            const isWeekend = day === 0 || day === 6;
            const isMarketHours = (hour > 9 || (hour === 9 && minute >= 0)) && (hour < 16 || (hour === 15 && minute < 30));
            const isMarketOpen = !isWeekend && isMarketHours;
            
            const rows = await queryDatabase(
                `SELECT symbol, buy_price, sell_price, lot_buy, lot_sell, accuracy, score, created_at, rank,
                        company_name, market_price, trend, net_return, risk_reward, data_status, source,
                        timestamp, accuracy_sample_size, accuracy_horizon, verification_status, ranking_change
                  FROM rankings WHERE status = 'ACTIVE' ORDER BY rank ASC LIMIT 20`
            );
            
            if (rows) {
                const candidates = rows.split('\n').map(parseRankingRowForFrontend).filter(Boolean);
                candidates.sort((a, b) => a.rank - b.rank);
                
                res.write(`data:${JSON.stringify({
                    ranking: candidates,
                    meta: {
                        status: supervisorStatus.status || 'STOPPED',
                        market: isMarketOpen ? 'OPEN' : 'CLOSED',
                        data: isMarketOpen ? 'LIVE' : 'HISTORICAL',
                        timestamp: wib.toISOString(),
                        activeCandidates: candidates.length,
                    }
                })}\n\n`);
            }
        } catch (e) {
            // Continue stream on error
        }
    };
    
    // Send initial data
    await sendUpdate();
    
    // Event-driven: listen for updates from supervisor (no polling interval)
    const onRankingUpdate = async () => {
        await sendUpdate();
    };
    
    const onCycleComplete = async () => {
        await sendUpdate();
    };
    
    eventBus.on(EVENTS.RANKING_UPDATED, onRankingUpdate);
    eventBus.on(EVENTS.CYCLE_COMPLETED, onCycleComplete);
    
    // Handle client disconnect
    req.on('close', () => {
        closed = true;
        clearInterval(heartbeat);
        eventBus.off(EVENTS.RANKING_UPDATED, onRankingUpdate);
        eventBus.off(EVENTS.CYCLE_COMPLETED, onCycleComplete);
        res.end();
    });
});

// API: Health check
app.get('/health', (req, res) => {
    res.json({ status: 'ok', port: PORT });
});

// Internal endpoint for supervisor notifications (cross-process communication)
app.post('/internal/events/ranking-updated', async (req, res) => {
    try {
        // Validate request source - must come from localhost loopback
        const clientIp = req.socket.remoteAddress;
        const isLoopback = clientIp === '127.0.0.1' || clientIp === '::1' || clientIp === 'localhost';
        
        if (!isLoopback) {
            return res.status(403).json({ error: 'Forbidden - internal endpoint' });
        }
        
        // Validate payload
        const body = req.body;
        if (body && typeof body === 'object') {
            // Get snapshot from database after commit
            const rows = await queryDatabase(
                `SELECT symbol, ranking_score, rank, previous_rank, ranking_change, ranking_reason,
                       score_coverage, ranking_eligibility, verification_status, accuracy,
                       accuracy_sample_size, accuracy_horizon, composite_score, status, created_at
                FROM rankings WHERE status IN ('ACTIVE', 'PENDING') ORDER BY rank ASC LIMIT 20`
            );
            
            // Emit local event for SSE clients (cross-process via DB notification)
            eventBus.emit(EVENTS.RANKING_UPDATED, { 
                triggeredBy: 'internal-http', 
                timestamp: new Date().toISOString(),
                hasData: !!rows 
            });
            
            res.json({ status: 'notified', timestamp: new Date().toISOString() });
            return;
        }
        
        res.status(400).json({ error: 'Invalid payload' });
    } catch (e) {
        console.error('[DASHBOARD] Internal event error:', e.message);
        res.status(500).json({ error: 'Internal error' });
    }
});

// Serve static files from frontend (built dist)
const frontendDistPath = path.join(__root, 'frontend', 'dist');
const frontendSrcPath = path.join(__root, 'frontend');
const sourceHtmlPath = path.join(frontendSrcPath, 'index.html');
const distHtmlPath = path.join(frontendDistPath, 'index.html');

// Check if built dist exists, fallback to src, fallback to runtime/public
let servePath = path.join(__dirname, 'public');
let indexPath = path.join(__dirname, 'public', 'index.html');

if (fs.existsSync(distHtmlPath)) {
    servePath = frontendDistPath;
    indexPath = distHtmlPath;
} else if (fs.existsSync(sourceHtmlPath)) {
    servePath = frontendSrcPath;
    indexPath = sourceHtmlPath;
}

// Static assets
app.use('/assets', express.static(path.join(servePath, 'assets')));

// SPA fallback - serve index.html for non-API routes
app.get('/ranking', (req, res) => {
    res.sendFile(indexPath);
});

// Main HTML page
app.get('/', (req, res) => {
    res.sendFile(indexPath);
});

// Fallback for SPA routes
app.get('*', (req, res) => {
    res.sendFile(indexPath);
});

// Start server
const server = app.listen(PORT, () => {
    console.log(`SAHAM-Intelligence Dashboard running at http://localhost:${PORT}`);
});

module.exports = { app, server, PORT };