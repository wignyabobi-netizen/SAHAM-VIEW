#!/usr/bin/env node
/**
 * SAHAM-Intelligence Command: /saham
 * Display ranking table using sqlite3 CLI
 * Opens dashboard in browser if requested
 */
const { execSync, spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const DB_PATH = path.join(__dirname, '..', 'data', 'saham_intelligence.db');
const SERVER_PORT = 31419;
const SERVER_URL = `http://localhost:${SERVER_PORT}`;
const DASHBOARD_PATH = path.join(__dirname, '..', 'runtime', 'dashboard-server.js');
const PID_FILE = path.join(__dirname, '..', 'runtime', 'server.pid');

function formatPrice(val) {
    if (!val || val === '—' || val === 'null') return '—';
    const num = Number(val);
    if (isNaN(num)) return '—';
    return num.toLocaleString('id-ID', {maximumFractionDigits: 0});
}

function formatLot(val) {
    if (!val || val === '—' || val === 'null' || val === '') return '—';
    return String(val);
}

function isServerRunning() {
    try {
        execSync(`curl -s http://localhost:${SERVER_PORT}/health 2>nul`, { timeout: 1000 });
        return true;
    } catch {
        return false;
    }
}

function startServer() {
    if (fs.existsSync(PID_FILE)) {
        const pid = fs.readFileSync(PID_FILE, 'utf8').trim();
        try {
            process.kill(parseInt(pid), 0); // Check if process exists
            return true; // Server already running
        } catch {
            fs.unlinkSync(PID_FILE);
        }
    }
    
    const proc = spawn('node', [DASHBOARD_PATH], {
        detatched: true,
        stdio: 'ignore'
    });
    proc.unref();
    fs.writeFileSync(PID_FILE, String(proc.pid));
    
    // Wait for server to start
    for (let i = 0; i < 10; i++) {
        try {
            execSync(`curl -s http://localhost:${SERVER_PORT}/health`, { timeout: 1000 });
            return true;
        } catch {
            // Wait a bit
            execSync('timeout 1 >nul 2>&1', { shell: true });
        }
    }
    return false;
}

function openBrowser() {
    const url = SERVER_URL;
    
    // Try to open in OpenCode browser first
    // OpenCode Desktop typically uses the built-in browser
    if (process.env.OPENCODE_BROWSER) {
        // Environment variable indicates OpenCode browser is available
        console.log(`\nMembuka dashboard di browser OpenCode: ${url}\n`);
    }
    
    // Open in default system browser
    const startCmd = process.platform === 'win32' 
        ? `start ${url}`
        : process.platform === 'darwin' 
            ? `open ${url}`
            : `xdg-open ${url}`;
    
    try {
        execSync(startCmd, { shell: true, stdio: 'ignore' });
    } catch (e) {
        // Ignore browser open errors
    }
}

// Check for --browser flag
const shouldOpenBrowser = process.argv.includes('--browser') || process.argv.includes('-b');

try {
    // Always show CLI table
    const output = execSync(
        `sqlite3 "${DB_PATH}" "SELECT symbol, buy_price, sell_price, lot_buy, lot_sell, accuracy FROM rankings WHERE status = 'ACTIVE' ORDER BY rank ASC LIMIT 20"`,
        { encoding: 'utf8' }
    ).trim();
    
    const header = 'SAHAM  | HARGA BELI   | LOT BELI | HARGA JUAL   | LOT JUAL | AKURAT';
    console.log('\n' + header);
    console.log('-'.repeat(header.length));
    
    if (!output) {
        console.log('BELUM ADA KANDIDAT YANG MEMENUHI KRITERIA.');
        console.log('');
        process.exit(0);
    }
    
    const rows = output.split('\n');
    rows.forEach(row => {
        if (!row.trim()) return;
        const cols = row.split('|').map(c => c.trim());
        if (cols.length >= 6) {
            const [sym, buy, sell, lotBuy, lotSell, accuracy] = cols;
            console.log(
                `${sym.padEnd(6)} | ` +
                `${formatPrice(buy).padStart(12)} | ` +
                `${formatLot(lotBuy).padStart(8)} | ` +
                `${formatPrice(sell).padStart(12)} | ` +
                `${formatLot(lotSell).padStart(8)} | ` +
                `${accuracy}`
            );
        }
    });
    
    // Open browser if requested or if server is accessible
    if (shouldOpenBrowser || isServerRunning()) {
        openBrowser();
    } else if (!isServerRunning()) {
        // Try to start server and open browser
        if (startServer()) {
            openBrowser();
        }
    }
    
    console.log('');
} catch (e) {
    console.log('\nError mengakses database:', e.message);
    console.log('');
    process.exit(1);
}