import type { VercelRequest, VercelResponse } from '@vercel/node';
import { withCORS } from './cors.js';
import { setNoStore } from './_lib/http.js';
import { buildSystemStatusBody } from './_lib/status.js';

export default withCORS(function handler(_req: VercelRequest, res: VercelResponse) {
  setNoStore(res);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.status(200).json(buildSystemStatusBody(new Date()));
});
