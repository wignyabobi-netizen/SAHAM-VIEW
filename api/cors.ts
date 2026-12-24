import type { VercelRequest, VercelResponse } from '@vercel/node';

// Allowed origins for CORS
const ALLOWED_ORIGINS = [
  'https://saham-view-bobi-m2m99psyf-bobi25.vercel.app',
  'https://saham-view.vercel.app',
  'http://localhost:5173',
  'http://localhost:3000',
];

export function withCORS(handler: (req: VercelRequest, res: VercelResponse) => void) {
  return (req: VercelRequest, res: VercelResponse) => {
    const origin = req.headers.origin || '';
    
    // Check if origin is allowed
    const isAllowedOrigin = ALLOWED_ORIGINS.some(allowed => 
      origin === allowed || origin.startsWith(allowed.replace('*', ''))
    );
    
    if (isAllowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
    }
    
    // Handle preflight requests
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Max-Age', '86400');
      res.status(204).end();
      return;
    }
    
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    
    return handler(req, res);
  };
}