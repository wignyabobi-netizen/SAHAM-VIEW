#!/usr/bin/env node
/**
 * SAHAM-Intelligence State Manager
 * Uses SQLite CLI for persistence (no native modules)
 */

const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');

const DB_PATH = path.join(__dirname, '..', 'data', 'saham_intelligence.db');
const STATE_KEY = 'supervisor_status';
const PID_KEY = 'supervisor_pid';

class StateManager {
    constructor() {
        this.db = new sqlite3.Database(DB_PATH);
    }

    getState() {
        return new Promise((resolve, reject) => {
            this.db.get(`SELECT value FROM supervisor_state WHERE key = ?`, [STATE_KEY], (err, row) => {
                if (err) return resolve({ running: false });
                resolve(row ? JSON.parse(row.value) : { running: false });
            });
        });
    }

    saveState(state) {
        return new Promise((resolve, reject) => {
            this.db.run(`
                INSERT INTO supervisor_state (key, value) 
                VALUES (?, ?) 
                ON CONFLICT(key) DO UPDATE SET value = ?, updated_at = CURRENT_TIMESTAMP
            `, [STATE_KEY, JSON.stringify(state), JSON.stringify(state)], (err) => {
                if (err) reject(err);
                else resolve();
            });
        });
    }

    savePid(pid) {
        return new Promise((resolve, reject) => {
            this.db.run(`
                INSERT INTO supervisor_state (key, value) 
                VALUES (?, ?) 
                ON CONFLICT(key) DO UPDATE SET value = ?, updated_at = CURRENT_TIMESTAMP
            `, [PID_KEY, pid.toString(), pid.toString()], (err) => {
                if (err) reject(err);
                else resolve();
            });
        });
    }

    getPid() {
        return new Promise((resolve, reject) => {
            this.db.get(`SELECT value FROM supervisor_state WHERE key = ?`, [PID_KEY], (err, row) => {
                if (err) return resolve(null);
                resolve(row ? parseInt(row.value, 10) : null);
            });
        });
    }

    getRankings(limit = 20) {
        return new Promise((resolve, reject) => {
            this.db.all(`
                SELECT symbol, buy_price, sell_price, lot_buy, lot_sell, accuracy, composite_score
                FROM rankings 
                WHERE status = "ACTIVE" 
                ORDER BY rank ASC 
                LIMIT ?
            `, [limit], (err, rows) => {
                if (err) reject(err);
                else resolve(rows || []);
            });
        });
    }

    close() {
        this.db.close();
    }
}

module.exports = StateManager;