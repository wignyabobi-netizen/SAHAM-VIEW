const sqlite3 = require('sqlite3');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const dbPath = path.join(__dirname, '..', 'data', 'saham_intelligence.db');
const backupDir = path.join(__dirname, '..', 'backup');
const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const backupPath = path.join(backupDir, `saham_intelligence_${timestamp}.db`);

// Create backup directory if not exists
if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
}

// Copy file using fs
const sourceFd = fs.openSync(dbPath, 'r');
const destFd = fs.openSync(backupPath, 'w');
const bufferSize = 64 * 1024;
let bytesRead = 0;

while (bytesRead < fs.statSync(dbPath).size) {
    const bytesReadNow = fs.readSync(sourceFd, Buffer.alloc(bufferSize), 0, bufferSize, bytesRead);
    if (bytesReadNow === 0) break;
    fs.writeSync(destFd, Buffer.alloc(bytesReadNow));
    bytesRead += bytesReadNow;
}

fs.closeSync(sourceFd);
fs.closeSync(destFd);

// Get hash
const hash = crypto.createHash('sha256').update(fs.readFileSync(backupPath)).digest('hex');

// Integrity check on original
const db = new sqlite3.Database(dbPath, sqlite3.OPEN_READONLY);
db.get('PRAGMA integrity_check;', [], (err, row) => {
    db.close();
    if (err) {
        console.error('Integrity check failed:', err.message);
        process.exit(1);
    }
    console.log('Source DB integrity:', row ? row[Object.keys(row)[0]] : 'unknown');
    console.log('Backup created:', backupPath);
    console.log('Source size:', fs.statSync(dbPath).size, 'bytes');
    console.log('Backup size:', fs.statSync(backupPath).size, 'bytes');
    console.log('SHA-256:', hash);
});