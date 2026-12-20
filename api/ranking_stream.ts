import type { VercelRequest, VercelResponse } from '@vercel/node';
import { withCORS } from './cors.js';
import { setNoStore } from './_lib/http.js';

// SSE stream sengaja dinonaktifkan: Vercel Functions tidak boleh memegang koneksi/loop tanpa batas.
// Frontend memakai polling terkontrol ke /api/ranking saat halaman terbuka.
export default withCORS(function handler(_req: VercelRequest, res: VercelResponse) {
  setNoStore(res);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.status(410).json({
    error: 'SSE dinonaktifkan. Gunakan polling terkontrol ke /api/ranking.',
  });
});
