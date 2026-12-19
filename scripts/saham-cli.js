#!/usr/bin/env node
/**
 * SAHAM-Intelligence CLI
 * Commands: nyala, mati, status, ranking, detail
 * Uses sqlite3 CLI for database operations
 */

const path = require('path');
const fs = require('fs');
const { execSync } = require('child_process');

const DB_PATH = path.join(__dirname, '..', 'data', 'saham_intelligence.db');
const STATE_KEY = 'supervisor_status';
const PID_KEY = 'supervisor_pid';

class SahamCLI {
    // Use CLI for write operations
    exec(query) {
        try {
            execSync(`sqlite3 "${DB_PATH}" "${query.replace(/"/g, '\\"')}"`, { encoding: 'utf8' });
            return true;
        } catch(e) {
            return false;
        }
    }

    // Use CLI for read operations
    query(query) {
        try {
            const result = execSync(`sqlite3 "${DB_PATH}" "${query.replace(/"/g, '\\"')}"`, { encoding: 'utf8' });
            return result.trim();
        } catch(e) {
            return null;
        }
    }

    getState() {
        const result = this.query(`SELECT value FROM supervisor_state WHERE key = '${STATE_KEY}'`);
        if (result) {
            try {
                return JSON.parse(result);
            } catch(e) {
                return { running: false };
            }
        }
        return { running: false };
    }

    saveState(state) {
        const json = JSON.stringify(state);
        this.exec(`INSERT OR REPLACE INTO supervisor_state (key, value) VALUES ('${STATE_KEY}', '${json.replace(/'/g, "''")}')`);
    }

    savePid(pid) {
        this.exec(`INSERT OR REPLACE INTO supervisor_state (key, value) VALUES ('${PID_KEY}', '${pid}')`);
    }

    getPid() {
        const result = this.query(`SELECT value FROM supervisor_state WHERE key = '${PID_KEY}'`);
        return result ? parseInt(result, 10) : null;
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

    async nyala() {
        if (this.isAlreadyRunning()) {
            console.log('[NYALA] Already running');
            return { status: 'already_running' };
        }

        const currentPid = process.pid;
        this.savePid(currentPid);
        
        const state = {
            running: true,
            startedAt: new Date().toISOString(),
            pid: currentPid,
            mode: 'continuous',
            lastCycle: null
        };
        this.saveState(state);

        console.log('[NYALA] Supervisor started');
        return { status: 'started', pid: currentPid };
    }

    async mati() {
        const state = this.getState();
        if (!state.running) {
            console.log('[MATI] Already stopped');
            return { status: 'already_stopped' };
        }

        console.log('[MATI] Stopping...');
        
        const stopState = {
            running: false,
            stoppedAt: new Date().toISOString(),
            lastCycle: state.lastCycle
        };
        this.saveState(stopState);
        
        // Remove PID
        this.exec(`DELETE FROM supervisor_state WHERE key = '${PID_KEY}'`);

        return { status: 'stopped' };
    }

    async status() {
        const state = this.getState();
        const marketStatus = this.checkMarketStatus();
        
        return {
            supervisor: {
                running: state.running,
                startedAt: state.startedAt,
                stoppedAt: state.stoppedAt
            },
            market: marketStatus,
            dbPath: DB_PATH
        };
    }

    showRanking() {
        // Query with column count check
        const countResult = this.query("SELECT COUNT(*) FROM rankings WHERE status = 'ACTIVE'");
        const count = parseInt(countResult || '0', 10);
        
        console.log('\n=== RANKING SAHAAM TERBAIK ===\n');
        if (count === 0) {
            console.log('BELUM ADA KANDIDAT YANG MEMENUHI KRITERIA.');
            return;
        }
        
        const query = "SELECT symbol, buy_price, sell_price, lot_buy, lot_sell, accuracy FROM rankings WHERE status = 'ACTIVE' ORDER BY rank ASC LIMIT 20";
        const output = execSync(`sqlite3 "${DB_PATH}" "${query}"`, { encoding: 'utf8' });
        
        const header = 'SAHAM  | HARGA BELI   | LOT BELI | HARGA JUAL   | LOT JUAL | AKURAT';
        console.log(header);
        console.log('-'.repeat(header.length));
        
        const rows = output.trim().split('\n');
        rows.forEach(r => {
            if (!r.trim()) return;
            const cols = r.split('|');
            if (cols.length >= 6) {
                const [sym, buy, sell, lotBuy, lotSell, accuracy] = cols.map(c => c.trim());
                const buyPrice = buy ? Number(buy).toLocaleString('id-ID', {maximumFractionDigits: 0}) : '—';
                const sellPrice = sell ? Number(sell).toLocaleString('id-ID', {maximumFractionDigits: 0}) : '—';
                const buyLot = lotBuy ? lotBuy : '—';
                const sellLot = lotSell ? lotSell : '—';
                console.log(`${sym.padEnd(6)} | ${buyPrice.padStart(12)} | ${buyLot.padStart(8)} | ${sellPrice.padStart(12)} | ${sellLot.padStart(8)} | ${accuracy}`);
            }
        });
        console.log('');
    }

    showDetail(symbol) {
        const rank = this.query(`SELECT * FROM rankings WHERE symbol = '${symbol}' ORDER BY created_at DESC LIMIT 1`);
        const quote = this.query(`SELECT * FROM market_quotes WHERE symbol = '${symbol}' ORDER BY collected_at DESC LIMIT 1`);
        
        console.log(`\n=== DETAIL: ${symbol} ===\n`);
        
        if (!rank || rank === '1||0||') {
            console.log('Tidak ada data ranking untuk saham ini.');
            console.log(`Harga: ${quote ? 'Tersedia' : 'Tidak tersedia'}`);
            console.log('Status: Tidak lolos ranking');
            return;
        }
        
        console.log('Data: Tersedia');
        console.log(`Status: ${rank.split('|')[2] || 'ACTIVE'}`);
    }
}

async function main() {
    const cmd = process.argv[2];
    const cli = new SahamCLI();
    
    try {
        switch(cmd) {
            case 'nyala':
                const result = await cli.nyala();
                console.log(JSON.stringify(result, null, 2));
                break;
            case 'mati':
                const stop = await cli.mati();
                console.log(JSON.stringify(stop, null, 2));
                break;
            case 'status':
                const status = await cli.status();
                console.log(JSON.stringify(status, null, 2));
                break;
            case 'ranking':
                cli.showRanking();
                break;
            case 'detail':
                cli.showDetail(process.argv[3]);
                break;
            default:
                console.log('Usage: saham-cli.js [nyala|mati|status|ranking|detail SYMBOL]');
                console.log('\nCommands:');
                console.log('  nyala     - Start supervisor');
                console.log('  mati      - Stop supervisor');
                console.log('  status    - Show system status');
                console.log('  ranking   - Show current rankings');
                console.log('  detail    - Show stock details');
        }
    } catch(e) {
        console.error('Error:', e.message);
        process.exit(1);
    }
}

main();