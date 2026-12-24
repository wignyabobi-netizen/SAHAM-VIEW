import type { VercelRequest, VercelResponse } from '@vercel/node';
import { withCORS } from './cors.js';
import { setNoStore } from './_lib/http.js';
import fs from 'node:fs';
import path from 'node:path';

const DATA_FILE = path.join(process.cwd(), 'data', 'monitor_store.json');

// Inisialisasi file data jika belum ada
function initDataFile(): void {
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify({ rows: [], activity: 'Aktivitas OpenCode' }, null, 2));
  }
}

// GET /api/monitor - monitoring status and data overview
export default withCORS(async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    initDataFile();
    const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));

    res.status(200).json({
      status: 'OK',
      totalRows: data.rows ? data.rows.length : 0,
      activity: data.activity || 'Aktivitas OpenCode',
      lastUpdated: data.lastUpdated || null,
      sse: 'active'
    });
  } catch (error) {
    console.error('[GET /api/monitor] gagal:', error);
    res.status(500).json({ error: 'Gagal baca monitoring' });
  }
});

// GET /api/monitor/stream - Server-Sent Events for real-time updates
export function getMonitorStream(req: VercelRequest, res: VercelResponse) {
  // Set SSE headers
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no'); // Disable nginx buffering

  // Kirim event init
  res.write('data: {"type": "init", "status": "connected"}\n\n');

  // Set timeout for keep-alive (15 detik)
  const keepAliveTimeout = setTimeout(() => {
    try {
      res.write('data: {"type": "keep-alive", "timestamp": "' + new Date().toISOString() + '"}\n\n');
    } catch (e) {
      // Connection already closed
    }
  }, 15000);

  // Batas waktu koneksi SSE (30 menit)
  const connectionTimeout = setTimeout(() => {
    res.end();
  }, 30 * 60 * 1000);

  // Kirim data status saat ini saat koneksi dibuka
  try {
    initDataFile();
    const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    const rows = data.rows ? data.rows.slice(-20) : [];
    res.write('data: {"type": "status", "rowCount": ' + (data.rows ? data.rows.length : 0) + ', "latestRows": ' + JSON.stringify(rows) + '}\n\n');
  } catch (error) {
    console.error('[SSE] gagal baca data awal:', error);
    res.write('data: {"type": "status", "rowCount": 0}\n\n');
  }

  // Terima pesan dari klien (untuk request baru)
  req.on('data', (chunk) => {
    const message = chunk.toString();
    console.log('[SSE] received:', message.substring(0, 100));
  });

  // Tutup koneksi saat klien putus
  req.on('close', () => {
    clearTimeout(keepAliveTimeout);
    clearTimeout(connectionTimeout);
    console.log('[SSE] client disconnected');
  });

  // Kirim data terbaru setiap 5 detik (polling fallback interval)
  const pollInterval = setInterval(() => {
    try {
      initDataFile();
      const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
      const rows = data.rows ? data.rows.slice(-20) : []; // Kirim 20 terbaru
      if (rows.length > 0) {
        res.write('data: {"type": "update", "rows": ' + JSON.stringify(rows) + '}\n\n');
      } else {
        res.write('data: {"type": "no-data"}\n\n');
      }
    } catch (error) {
      console.error('[SSE] poll error:', error);
      try {
        res.write('data: {"type": "error", "message": "gagal baca data"}\n\n');
      } catch (e) {
        // Connection already closed
      }
    }
  }, 5000);

  // Tanggapi ketika koneksi ditutup (baik oleh client maupun timeout)
  res.on('finish', () => {
    clearInterval(pollInterval);
  });

  res.on('close', () => {
    clearInterval(pollInterval);
    clearTimeout(keepAliveTimeout);
    clearTimeout(connectionTimeout);
  });
}

// POST /api/monitor/stream - Kirim data langsung ke SSE stream (untuk testing/manual trigger)
export function postMonitorStream(req: VercelRequest, res: VercelResponse) {
  try {
    initDataFile();
    const body = req.body;

    if (!body) {
      res.status(400).json({ error: 'Body wajib ada' });
      return;
    }

    // Simpan data ke monitor store
    let existingData = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));

    if (body.rows && Array.isArray(body.rows)) {
      existingData.rows = [...(existingData.rows || []), ...body.rows];
    } else if (body.row) {
      existingData.rows = [...(existingData.rows || []), body.row];
    }

    existingData.lastUpdated = new Date().toISOString();
    existingData.activity = body.activity || existingData.activity || 'Aktivitas OpenCode';

    fs.writeFileSync(DATA_FILE, JSON.stringify(existingData, null, 2));

    // Kirim notifikasi via SSE jika ada klien terhubung
    // (di implementasi nyata, ini akan memicu event ke semua klien SSE)

    res.status(200).json({
      message: 'Data berhasil dikirim ke SSE stream',
      totalRows: existingData.rows.length,
      lastUpdated: existingData.lastUpdated
    });
  } catch (error) {
    console.error('[POST /api/monitor/stream] gagal:', error);
    res.status(500).json({ error: 'Gagal mengirim data' });
  }
}

// POST /api/rows - menyimpan baris ranking data
export default withCORS(async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    initDataFile();
    const body = req.body;

    if (!body) {
      res.status(400).json({ error: 'Body wajib ada' });
      return;
    }

    let rows: any[];
    if (body && typeof body === 'object' && Array.isArray(body.rows)) {
      // Banyak baris
      rows = body.rows;
    } else if (body && typeof body === 'object' && !Array.isArray(body)) {
      // Satu objek baris
      rows = [body];
    } else {
      res.status(400).json({ error: 'Format body tidak valid. Kirim { rows: [...] } atau objek tunggal.' });
      return;
    }

    if (!rows || rows.length === 0) {
      res.status(400).json({ error: 'Tidak ada data yang diterima' });
      return;
    }

    // Validasi dan normalisasi field
    const fieldMap: Record<string, string> = {
      nama_saham: 'symbol',
      harga_beli: 'buy_price',
      harga_jual: 'sell_price',
      skor: 'score',
      kekuatan_bukti: 'evidence_strength',
      status: 'status_kandidat',
      keakuratan: 'accuracy',
      activity: 'activity',
      prediksi: 'prediksi'
    };

    const normalizedRows = rows.map((row: any, idx: number) => {
      const normalized: Record<string, any> = {
        id: `row_${Date.now()}_${idx}`,
        timestamp: new Date().toISOString(),
      };

      for (const [inputField, internalField] of Object.entries(fieldMap)) {
        if (row[inputField] !== undefined && row[inputField] !== null) {
          normalized[internalField] = row[inputField];
        }
      }

      // Pastikan field wajib ada
      if (!normalized.symbol) {
        normalized.symbol = row.nama_saham || row.ticker || `unknown_${idx}`;
      }
      if (normalized.buy_price === undefined) {
        normalized.buy_price = row.harga_beli || 0;
      }
      if (normalized.sell_price === undefined) {
        normalized.sell_price = row.harga_jual || 0;
      }
      if (normalized.score === undefined) {
        normalized.score = row.skor ?? 0;
      }
      if (normalized.evidence_strength === undefined) {
        normalized.evidence_strength = row.kekuatan_bukti || 'TIDAK DITENTU';
      }
      if (normalized.status_kandidat === undefined) {
        normalized.status_kandidat = row.status || 'PENDING';
      }
      if (normalized.activity === undefined) {
        normalized.activity = body.activity || row.activity || 'Aktivitas OpenCode';
      }
      if (normalized.prediksi === undefined) {
        normalized.prediksi = row.prediksi || '';
      }
      if (normalized.accuracy === undefined) {
        normalized.accuracy = row.keakuratan ?? 0;
      }

      return normalized;
    });

    // Baca data exististing dan gabungkan
    const existingData = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    existingData.rows = [...(existingData.rows || []), ...normalizedRows];
    existingData.lastUpdated = new Date().toISOString();
    existingData.activity = normalizedRows[0]?.activity || existingData.activity || 'Aktivitas OpenCode';

    // Tulis kembali file
    fs.writeFileSync(DATA_FILE, JSON.stringify(existingData, null, 2));

    res.status(200).json({
      message: `${normalizedRows.length} baris data berhasil disimpan`,
      totalRows: existingData.rows.length,
      activity: existingData.activity,
      lastUpdated: existingData.lastUpdated
    });
  } catch (error) {
    console.error('[POST /api/rows] gagal menyimpan data:', error);
    res.status(500).json({ error: 'Gagal menyimpan data' });
  }
});

// POST /api/table - menyimpan data tabel (batch/ringkian)
export default withCORS(async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    initDataFile();
    const body = req.body;

    if (!body) {
      res.status(400).json({ error: 'Body wajib ada' });
      return;
    }

    // Data table biasanya berupa struktur yang lebih kompleks
    // dengan grouping per period/horizon
    const tableData = body.table || body.data || [];

    if (!tableData || !Array.isArray(tableData)) {
      res.status(400).json({ error: 'Format body tidak valid. Kirim { table: [...] } atau { data: [...] }' });
      return;
    }

    // Baca data exististing
    const existingData = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));

    // Gabungkan table data dengan existing rows
    // Setiap item table data memiliki struktur unik, jadi kita simpan dengan format khusus
    const tableRows = tableData.map((item: any, idx: number) => ({
      id: `table_row_${Date.now()}_${idx}`,
      timestamp: new Date().toISOString(),
      table_type: body.type || 'ranking',
      data: item,
      source: body.source || 'engine_output'
    }));

    existingData.rows = [...(existingData.rows || ...), ...tableRows];
    existingData.lastUpdated = new Date().toISOString();
    existingData.activity = body.activity || existingData.activity || 'Aktivitas OpenCode';

    // Tulis kembali file
    fs.writeFileSync(DATA_FILE, JSON.stringify(existingData, null, 2));

    res.status(200).json({
      message: `${tableData.length} baris data tabel berhasil disimpan`,
      totalRows: existingData.rows.length,
      activity: existingData.activity,
      lastUpdated: existingData.lastUpdated
    });
  } catch (error) {
    console.error('[POST /api/table] gagal menyimpan data:', error);
    res.status(500).json({ error: 'Gagal menyimpan data' });
  }
});

// POST /api/activity - memperbarui judul aktivitas saja (sudah ada di ingest.ts, tapi kita duplikasikan untuk clarity)
export default withCORS(async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    initDataFile();
    const body = req.body;

    if (!body || !body.activity || typeof body.activity !== 'string') {
      res.status(400).json({ error: 'Field activity wajib berisi string' });
      return;
    }

    const existingData = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    existingData.activity = body.activity.trim();
    existingData.lastUpdated = new Date().toISOString();

    fs.writeFileSync(DATA_FILE, JSON.stringify(existingData, null, 2));

    res.status(200).json({
      message: 'Judul aktivitas berhasil diperbarui',
      activity: existingData.activity,
      lastUpdated: existingData.activity
    });
  } catch (error) {
    console.error('[POST /api/activity] gagal update activity:', error);
    res.status(500).json({ error: 'Gagal memperbarui aktivitas' });
  }
});

// SSE handler export - will be routed by vercel.json
export const getMonitorStream = withCORS((req: VercelRequest, res: VercelResponse) => {
  // Set SSE headers
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no'); // Disable nginx buffering

  // Kirim event init
  res.write('data: {"type": "init", "status": "connected"}\n\n');

  // Set timeout for keep-alive (15 detik)
  const keepAliveTimeout = setTimeout(() => {
    try {
      res.write('data: {"type": "keep-alive", "timestamp": "' + new Date().toISOString() + '"}\n\n');
    } catch (e) {
      // Connection already closed
    }
  }, 15000);

  // Batas waktu koneksi SSE (30 menit)
  const connectionTimeout = setTimeout(() => {
    res.end();
  }, 30 * 60 * 1000);

  // Kirim data status saat ini saat koneksi dibuka
  try {
    initDataFile();
    const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    const rows = data.rows ? data.rows.slice(-20) : [];
    res.write('data: {"type": "status", "rowCount": ' + (data.rows ? data.rows.length : 0) + ', "latestRows": ' + JSON.stringify(rows) + '}\n\n');
  } catch (error) {
    console.error('[SSE] gagal baca data awal:', error);
    res.write('data: {"type": "status", "rowCount": 0}\n\n');
  }

  // Terima pesan dari klien (untuk request baru)
  req.on('data', (chunk) => {
    const message = chunk.toString();
    console.log('[SSE] received:', message.substring(0, 100));
  });

  // Tutup koneksi saat klien putus
  req.on('close', () => {
    clearTimeout(keepAliveTimeout);
    clearTimeout(connectionTimeout);
    console.log('[SSE] client disconnected');
  });

  // Kirim data terbaru setiap 5 detik (polling fallback interval)
  const pollInterval = setInterval(() => {
    try {
      initDataFile();
      const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
      const rows = data.rows ? data.rows.slice(-20) : []; // Kirim 20 terbaru
      if (rows.length > 0) {
        res.write('data: {"type": "update", "rows": ' + JSON.stringify(rows) + '}\n\n');
      } else {
        res.write('data: {"type": "no-data"}\n\n');
      }
    } catch (error) {
      console.error('[SSE] poll error:', error);
      try {
        res.write('data: {"type": "error", "message": "gagal baca data"}\n\n');
      } catch (e) {
        // Connection already closed
      }
    }
  }, 5000);

  // Tanggapi ketika koneksi ditutup (baik oleh client maupun timeout)
  res.on('finish', () => {
    clearInterval(pollInterval);
  });

  res.on('close', () => {
    clearInterval(pollInterval);
    clearTimeout(keepAliveTimeout);
    clearTimeout(connectionTimeout);
  });
});

// POST /api/clear - mengosongkan tabel kandidat
export default withCORS(async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    initDataFile();
    const existingData = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));

    // Kosongkan rows tapi simpan activity
    existingData.rows = [];
    existingData.lastUpdated = new Date().toISOString();
    existingData.activity = existingData.activity || 'Aktivitas OpenCode';

    fs.writeFileSync(DATA_FILE, JSON.stringify(existingData, null, 2));

    res.status(200).json({
      message: 'Tabel kandidat berhasil dikosongkan',
      totalRows: 0,
      activity: existingData.activity,
      lastUpdated: existingData.lastUpdated
    });
  } catch (error) {
    console.error('[POST /api/clear] gagal kosongkan tabel:', error);
    res.status(500).json({ error: 'Gagal membersihkan tabel' });
  }
});