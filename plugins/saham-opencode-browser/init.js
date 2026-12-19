// SAHAM-Intelligence OpenCode Browser Plugin
// Opens dashboard in OpenCode's built-in browser
const express = require('express');
const path = require('path');
const { execFile } = require('child_process');
const fs = require('fs');

module.exports = function(ctx) {
    const Commands = ctx.GetService("Commands");
    const Layout = ctx.GetService("Layout");
    
    const DB_PATH = "C:/Users/Wigny/saham-intelligence/data/saham_intelligence.db";
    const PORT = process.env.SAHAM_PORT || 31419;
    const app = express();
    let serverRunning = false;
    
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
    
    // Helper: format price
    function formatPrice(val) {
        if (!val || val === 'null') return '—';
        const num = Number(val);
        if (isNaN(num)) return '—';
        return num.toLocaleString('id-ID', { maximumFractionDigits: 0 });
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
    
    // API: Get rankings
    app.get('/api/rankings', async (req, res) => {
        try {
            const rows = await queryDatabase(
                `SELECT symbol, buy_price, sell_price, lot_buy, lot_sell, accuracy, score, created_at, rank
                 FROM rankings WHERE status = 'ACTIVE' ORDER BY rank ASC LIMIT 20`
            );
            
            if (!rows) {
                return res.json({ error: 'Database error', rankings: [] });
            }
            
            const results = rows.split('\n').map(line => {
                if (!line.trim()) return null;
                const cols = line.split('|');
                if (cols.length >= 9) {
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
                        buy_price_formatted: formatPrice(cols[1]),
                        sell_price_formatted: formatPrice(cols[2])
                    };
                }
                return null;
            }).filter(Boolean);
            
            // Sort by rank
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
    
    // API: Get market status
    app.get('/api/market-status', (req, res) => {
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
            timezone: 'WIB',
            is_historical: !isOpen
        });
    });
    
    // Main HTML page
    const HTML = `<!DOCTYPE html>
<html lang="id">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>SAHAM-INTELLIGENCE | Ranking Saham Indonesia</title>
    <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body {
            font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
            background: linear-gradient(135deg, #0a0a0a 0%, #1a1a1a 100%);
            color: #e0e0e0;
            min-height: 100vh;
            padding: 20px;
        }
        .container { max-width: 900px; margin: 0 auto; }
        .header {
            text-align: center;
            margin-bottom: 30px;
            padding: 20px;
            background: linear-gradient(135deg, #1a1a1a 0%, #252525 100%);
            border-radius: 12px;
            border: 1px solid #3a3a3a;
        }
        .header h1 {
            color: #FF7A1A;
            font-size: 24px;
            margin-bottom: 8px;
        }
        .header p { color: #888; font-size: 14px; }
        
        .status-card {
            display: grid;
            grid-template-columns: repeat(3, 1fr);
            gap: 12px;
            margin-bottom: 20px;
        }
        .status-item {
            background: linear-gradient(135deg, #1a1a1a 0%, #252525 100%);
            padding: 16px;
            border-radius: 8px;
            border: 1px solid #3a3a3a;
            text-align: center;
        }
        .status-item .label {
            font-size: 11px;
            color: #666;
            text-transform: uppercase;
            letter-spacing: 1px;
        }
        .status-item .value {
            font-size: 18px;
            font-weight: 600;
            margin-top: 4px;
        }
        .status-item.open .value { color: #22c55e; }
        .status-item.stopped .value { color: #ef4444; }
        .status-item.closed .value { color: #eab308; }
        .status-item.live .value { color: #22c55e; }
        .status-item.historical .value { color: #6b7280; }
        
        .table-container {
            background: #1a1a1a;
            border-radius: 8px;
            border: 1px solid #3a3a3a;
            overflow: hidden;
        }
        table {
            width: 100%;
            border-collapse: collapse;
        }
        th, td {
            padding: 12px 16px;
            text-align: left;
            border-bottom: 1px solid #2a2a2a;
        }
        th {
            background: linear-gradient(135deg, #252525 0%, #1a1a1a 100%);
            color: #fff;
            font-weight: 600;
            font-size: 13px;
            text-transform: uppercase;
            letter-spacing: 0.5px;
        }
        tr:nth-child(even) { background: #1a1a1a; }
        tr:hover { background: #2a2a2a; }
        
        .saham { font-weight: 600; color: #FF7A1A; }
        .accuracy-high { color: #22c55e; }
        .accuracy-pending { color: #eab308; }
        .accuracy-low { color: #ef4444; }
        
        .refresh-info {
            text-align: center;
            margin-top: 16px;
            color: #666;
            font-size: 12px;
        }
        .stale-badge {
            display: inline-block;
            padding: 2px 8px;
            background: #ef4444;
            border-radius: 4px;
            font-size: 11px;
        }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>📊 SAHAM-INTELLIGENCE</h1>
            <p>Ranking Saham Terbaik Indonesia</p>
        </div>
        
        <div class="status-card">
            <div class="status-item" id="saham-status">
                <div class="label">Status Sistem</div>
                <div class="value" id="sistem-value">STOPPED</div>
            </div>
            <div class="status-item closed" id="market-status">
                <div class="label">Market</div>
                <div class="value" id="market-value">CLOSED</div>
            </div>
            <div class="status-item" id="data-status">
                <div class="label">Data</div>
                <div class="value" id="data-value">HISTORICAL</div>
            </div>
        </div>
        
        <div class="table-container">
            <table>
                <thead>
                    <tr>
                        <th>SAHAM</th>
                        <th style="text-align: right;">HARGA BELI</th>
                        <th style="text-align: center;">LOT BELI</th>
                        <th style="text-align: right;">HARGA JUAL</th>
                        <th style="text-align: center;">LOT JUAL</th>
                        <th style="text-align: center;">AKURAT</th>
                    </tr>
                </thead>
                <tbody id="ranking-body">
                    <tr>
                        <td colspan="6" style="text-align: center; padding: 40px;">
                            Memuat data...
                        </td>
                    </tr>
                </tbody>
            </table>
        </div>
        
        <div class="refresh-info">
            <span id="timestamp">Update: —</span>
            <span id="stale-badge" style="display: none;">STALE</span>
        </div>
    </div>

    <script>
        async function fetchRankings() {
            try {
                const response = await fetch('/api/rankings');
                const data = await response.json();
                renderRankings(data);
            } catch (e) {
                document.getElementById('ranking-body').innerHTML = 
                    '<tr><td colspan="6" style="text-align:center;padding:40px;color:#ef4444">Gagal memuat data</td></tr>';
            }
        }

        async function fetchMarketStatus() {
            try {
                const response = await fetch('/api/market-status');
                const data = await response.json();
                renderMarketStatus(data);
            }
        }

        function renderRankings(data) {
            const tbody = document.getElementById('ranking-body');
            const supervisorStatus = data.supervisor_status || 'STOPPED';
            
            const sistemEl = document.getElementById('sistem-value');
            sistemEl.textContent = supervisorStatus;
            sistemEl.className = 'value ' + (supervisorStatus === 'RUNNING' ? 'open' : 'stopped');
            document.getElementById('saham-status').className = 'status-item ' + (supervisorStatus === 'RUNNING' ? 'open' : 'stopped');
            
            if (data.rankings.length === 0) {
                tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:40px;color:#6b7280">Belum ada kandidat yang memenuhi kriteria</td></tr>';
                return;
            }

            tbody.innerHTML = data.rankings.map(r => {
                const accuracyClass = r.accuracy.includes('100%') ? 'accuracy-high' : 
                                     (r.accuracy === 'BELUM TERUKAR' ? 'accuracy-pending' : 'accuracy-low');
                return \`<tr>
                    <td class="saham">\${r.symbol}</td>
                    <td style="text-align: right;">\${r.buy_price_formatted}</td>
                    <td style="text-align: center;">\${r.lot_buy}</td>
                    <td style="text-align: right;">\${r.sell_price_formatted}</td>
                    <td style="text-align: center;">\${r.lot_sell}</td>
                    <td style="text-align: center;" class="\${accuracyClass}">\${r.accuracy}</td>
                </tr>\`;
            }).join('');

            document.getElementById('timestamp').textContent = 'Update: ' + new Date().toLocaleString('id-ID');
            
            if (supervisorStatus === 'STOPPED') {
                document.getElementById('stale-badge').style.display = 'inline-block';
            } else {
                document.getElementById('stale-badge').style.display = 'none';
            }
        }

        function renderMarketStatus(data) {
            const marketEl = document.getElementById('market-value');
            const dataEl = document.getElementById('data-value');
            
            marketEl.textContent = data.status;
            marketEl.className = 'value ' + data.status.toLowerCase();
            document.getElementById('market-status').className = 'status-item ' + data.status.toLowerCase();
            
            dataEl.textContent = data.is_historical ? 'HISTORICAL' : 'LIVE';
            dataEl.className = 'value ' + (data.is_historical ? 'historical' : 'live');
        }

        fetchRankings();
        fetchMarketStatus();
        
        setInterval(fetchRankings, 30000);
        setInterval(fetchMarketStatus, 60000);
    </script>
</body>
</html>`;
    
    app.get('/', (req, res) => {
        res.send(HTML);
    });
    
    // Helper: start server if not running
    let server = null;
    function startServer() {
        if (!serverRunning) {
            server = app.listen(PORT, () => {
                console.log(`SAHAM Dashboard server running on port ${PORT}`);
            });
            serverRunning = true;
        }
    }
    
    // Health check endpoint
    app.get('/health', (req, res) => {
        res.json({ status: 'ok', port: PORT });
    });
    
    // Register command
    Commands?.Add?.({
        id: "saham.open",
        title: "Buka Dashboard SAHAM",
        description: "Buka ranking saham Indonesia di browser",
        run: async () => {
            startServer();
            
            const url = `http://localhost:${PORT}`;
            
            // Use tools.browser.tabs.open if available (in Code Mode)
            // tools.browser.tabs.open is available in Code Mode context
            if (typeof browser !== 'undefined' && browser.tabs && browser.tabs.open) {
                try {
                    await browser.tabs.open({ url, focus: true });
                    return {
                        success: true,
                        message: `Dashboard SAHAM dibuka di browser built-in OpenCode: ${url}`
                    };
                } catch (e) {
                    console.error('Gagal membuka browser:', e.message);
                }
            }
            
            // Fallback: show URL
            console.log(`Dashboard SAHAM siap di:${url}`);
            
            return {
                success: true,
                message: `Dashboard SAHAM siap di: ${url}`
            };
        }
    });
    
    // Also expose method to open browser directly
    return {
        refresh: async () => {},
        getPort: () => PORT,
        getUrl: () => `http://localhost:${PORT}`,
        openBrowser: async () => {
            const url = `http://localhost:${PORT}`;
            if (typeof browser !== 'undefined' && browser.tabs && browser.tabs.open) {
                await browser.tabs.open({ url, focus: true });
            }
            return url;
        }
    };
};