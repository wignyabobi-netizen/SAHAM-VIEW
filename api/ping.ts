import type { VercelRequest, VercelResponse } from '@vercel/node';
import { withCORS } from './cors.js';
import { setNoStore } from './_lib/http.js';

export default withCORS(function handler(req: VercelRequest, res: VercelResponse) {
  setNoStore(res);
  res.setHeader('Content-Type', 'application/json');
  res.status(200).json({ pong: true, timestamp: new Date().toISOString() });
});