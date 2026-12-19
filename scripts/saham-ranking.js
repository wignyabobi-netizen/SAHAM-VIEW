#!/usr/bin/env node
/**
 * SAHAM-Intelligence Ranking Display
 * Uses sqlite3 CLI - no npm modules required
 */
const { execSync } = require('child_process');
const path = require('path');

const DB_PATH = path.join(__dirname, '..', 'data', 'saham_intelligence.db');

function getRanking() {
    const query = `SELECT symbol, buy_price, sell_price, lot_buy, lot_sell, accuracy FROM rankings WHERE status = 'ACTIVE' ORDER BY rank ASC LIMIT 20`;
    try {
        const output = execSync(`sqlite3 "${DB_PATH}" "${query}"`, { encoding: 'utf8' });
        return output.trim().split('\n');
    } catch (e) {
        return [];
    }
}

function formatNumber(num) {
    if (!num || num === '—') return '—';
    return Number(num).toLocaleString('id-ID', {maximumFractionDigits: 0});
}

function displayRanking() {
    const rows = getRanking();
    
    const header = 'SAHAM  | HARGA BELI   | LOT BELI | HARGA JUAL   | LOT JUAL | AKURAT';
    console.log('\n' + header);
    console.log('-'.repeat(header.length));
    
    if (rows.length === 0 || !rows[0]) {
        console.log('BELUM ADA KANDIDAT YANG MEMENUHI KRITERIA.');
        console.log('');
        return;
    }
    
    rows.forEach(r => {
        if (!r.trim()) return;
        const cols = r.split('|');
        if (cols.length >= 6) {
            const [sym, buy, sell, lotBuy, lotSell, accuracy] = cols.map(c => c.trim());
            console.log(`${sym.padEnd(6)} | ${formatNumber(buy).padStart(12)} | ${String(lotBuy || '—').padStart(8)} | ${formatNumber(sell).padStart(12)} | ${String(lotSell || '—').padStart(8)} | ${accuracy}`);
        }
    });
    console.log('');
}

displayRanking();