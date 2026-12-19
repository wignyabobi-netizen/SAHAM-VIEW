/// <reference types="@cloudflare/workers-types" />

declare const ASSETS: {
  fetch: (url: string | Request | URL) => Promise<Response>;
};

interface Env {
  ACCESS_LINK_TOKEN: string;
  SESSION_SIGNING_SECRET: string;
  INGEST_API_SECRET: string;
  SAHAM_KV: KVNamespace;
}

const SESSION_COOKIE_NAME = '__Host-saham_session';
const SESSION_MAX_AGE_MS = 12 * 60 * 60 * 1000; // 12 hours

interface SessionPayload {
  exp: number;
  iat: number;
  nonce: string;
}

// Constant-time comparison to prevent timing attacks
function secureCompare(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
}

// Parse cookie header manually (no external dependencies)
function parseCookie(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) {
    return result;
  }
  
  const cookies = cookieHeader.split(';');
  for (const cookie of cookies) {
    const trimmed = cookie.trim();
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx > 0) {
      const name = trimmed.substring(0, eqIdx);
      const value = trimmed.substring(eqIdx + 1);
      // Handle URL-encoded values
      try {
        result[name] = decodeURIComponent(value);
      } catch {
        result[name] = value;
      }
    }
  }
  return result;
}

// Generate HMAC-SHA256 signature
async function signPayload(payload: SessionPayload, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const data = encoder.encode(JSON.stringify(payload));
  const signature = await crypto.subtle.sign('HMAC', key, data);
  return btoa(String.fromCharCode(...new Uint8Array(signature)));
}

// Verify HMAC-SHA256 signature
async function verifySignature(payload: SessionPayload, signature: string, secret: string): Promise<boolean> {
  try {
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const data = encoder.encode(JSON.stringify(payload));
    const sigBuffer = Uint8Array.from(atob(signature), (c) => c.charCodeAt(0));
    return await crypto.subtle.verify('HMAC', key, sigBuffer, data);
  } catch {
    return false;
  }
}

// Parse session cookie
function parseSessionCookie(cookieHeader: string | undefined): { payload: SessionPayload; signature: string; nonce: string } | null {
  if (!cookieHeader) {
    return null;
  }
  const cookies = parseCookie(cookieHeader);
  const sessionValue = cookies[SESSION_COOKIE_NAME];
  if (!sessionValue) {
    return null;
  }

  try {
    const parts = sessionValue.split('.');
    if (parts.length !== 3) {
      return null;
    }
    const payload: SessionPayload = JSON.parse(atob(parts[0]));
    const signature = parts[1];
    const nonce = parts[2];
    return { payload, signature, nonce };
  } catch {
    return null;
  }
}

// Verify session
async function verifySession(session: { payload: SessionPayload; signature: string }, secret: string): Promise<boolean> {
  const now = Date.now();
  if (session.payload.exp < now) {
    return false;
  }
  return await verifySignature(session.payload, session.signature, secret);
}

// Check if request has valid session
async function checkSession(request: Request, env: Env): Promise<boolean> {
  const cookieHeader = request.headers.get('Cookie') ?? undefined;
  const session = parseSessionCookie(cookieHeader);
  if (!session) {
    return false;
  }
  return await verifySession(session, env.SESSION_SIGNING_SECRET);
}

// Load rankings data from KV (if available), fallback to static file
async function loadRankingsData(env: Env): Promise<any[]> {
  try {
    const cached = await env.SAHAM_KV.get('rankings');
    if (cached) {
      return JSON.parse(cached);
    }
  } catch {
    /* KV not available or empty */
  }

  // Fallback to static file
  try {
    const response = await ASSETS.fetch('/rankings.json');
    if (response.ok) {
      const text = await response.text();
      return JSON.parse(text);
    }
  } catch {
    /* static file not available */
  }
  return [];
}

// Generate bootstrap HTML page (minimal, no external assets)
function generateBootstrapPage(): string {
  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Referrer-Policy" content="no-referrer">
  <title>SAHAM-VIEW - Akses Dibutuhkan</title>
  <style>
    body {
      margin: 0;
      padding: 0;
      font-family: 'Geist', sans-serif;
      background: #000;
      color: #F4F4F5;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
    }
    .container {
      text-align: center;
      padding: 2rem;
    }
    h1 { color: #FF6B00; margin-bottom: 1rem; }
    p { color: #9CA3AF; max-width: 400px; margin: 0 auto; }
  </style>
</head>
<body>
  <div class="container">
    <h1>SAHAM-VIEW</h1>
    <p>Akses diterima melalui link rahasia.</p>
    <script>
      (function() {
        var hash = window.location.hash.substring(1);
        if (!hash) {
          document.title = 'SAHAM-VIEW - Akses Ditolak';
          document.querySelector('p').textContent = 'Link akses tidak ditemukan.';
          return;
        }
        window.history.replaceState('', document.title, window.location.pathname + window.location.search);
        fetch('/__auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: hash })
        }).then(function(r) {
          if (r.ok) {
            window.location.reload();
          } else {
            document.querySelector('p').textContent = 'Link akses tidak valid atau telah kedaluwarsa.';
          }
        }).catch(function() {
          document.querySelector('p').textContent = 'Gagal memverifikasi akses.';
        });
      })();
    </script>
  </div>
</body>
</html>`;
}

// Handle authentication request
async function handleAuth(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 });
  }

  const origin = request.headers.get('Origin');
  const referer = request.headers.get('Referer');
  const url = new URL(request.url);
  const expectedOrigin = url.origin;

  if (origin && origin !== expectedOrigin) {
    if (referer && !referer.startsWith(expectedOrigin)) {
      return new Response('Forbidden', { status: 403 });
    }
  }

  let token: string;
  try {
    const body = await request.json() as { token?: string };
    token = body.token ?? '';
  } catch {
    return new Response('Invalid request body', { status: 400 });
  }

  if (!token || typeof token !== 'string') {
    return new Response('Invalid token', { status: 400 });
  }

  const expectedToken = env.ACCESS_LINK_TOKEN;
  if (!expectedToken || !secureCompare(token, expectedToken)) {
    return new Response('Authentication failed', { status: 401 });
  }

  // Token is valid - create session
  const now = Date.now();
  const payload: SessionPayload = {
    exp: now + SESSION_MAX_AGE_MS,
    iat: now,
    nonce: crypto.getRandomValues(new Uint8Array(16)).join(''),
  };

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(env.SESSION_SIGNING_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const data = encoder.encode(JSON.stringify(payload));
  const signature = await crypto.subtle.sign('HMAC', key, data);
  const signatureB64 = btoa(String.fromCharCode(...new Uint8Array(signature)));

  const cookieValue = `${btoa(JSON.stringify(payload))}.${signatureB64}`;

  const headers = new Headers();
  headers.set('Location', '/');
  headers.set(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${cookieValue}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_MAX_AGE_MS}`
  );

  return new Response(null, { status: 302, headers });
}

// Handle logout request
async function handleLogout(): Promise<Response> {
  const headers = new Headers();
  headers.set('Location', '/');
  headers.set(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`
  );
  return new Response(null, { status: 302, headers });
}

// Generate API responses
interface MarketStatus {
  status: string;
  timestamp: string;
  is_historical: boolean;
}

function getMarketStatus(): MarketStatus {
  const now = new Date();
  const wib = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Jakarta" }));
  const day = wib.getDay();
  const hour = wib.getHours();
  const minute = wib.getMinutes();
  const isWeekend = day === 0 || day === 6;
  const isMarketHours = (hour > 9 || (hour === 9 && minute >= 0)) && (hour < 16 || (hour === 15 && minute < 30));
  const isOpen = !isWeekend && isMarketHours;

  return {
    status: isOpen ? 'OPEN' : 'CLOSED',
    timestamp: wib.toISOString(),
    is_historical: !isOpen
  };
}

async function getRankingResponse(rankings: any[]): Promise<Response> {
  const wib = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Jakarta" })).toISOString();
  
  return new Response(JSON.stringify({
    ranking: rankings,
    meta: {
      status: 'STOPPED',
      market: getMarketStatus().status,
      data: 'HISTORICAL',
      timestamp: wib,
      activeCandidates: rankings.length,
    }
  }), {
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'private, no-store',
    },
  });
}

async function getSystemStatus(): Promise<Response> {
  const wib = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Jakarta" })).toISOString();
  return new Response(JSON.stringify({
    status: 'STOPPED',
    data_source_status: 'DATABASE',
    last_update: wib
  }), {
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'private, no-store',
    },
  });
}

async function getMarketStatusResponse(): Promise<Response> {
  return new Response(JSON.stringify(getMarketStatus()), {
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'private, no-store',
    },
  });
}

async function getHealthResponse(): Promise<Response> {
  return new Response(JSON.stringify({ status: 'ok' }), {
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'private, no-store',
    },
  });
}

async function getRankingStreamResponse(rankings: any[]): Promise<Response> {
  const wib = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Jakarta" })).toISOString();
  
  const data = JSON.stringify({
    ranking: rankings,
    meta: {
      status: 'STOPPED',
      market: getMarketStatus().status,
      data: 'HISTORICAL',
      timestamp: wib,
      activeCandidates: rankings.length,
    }
  });

  return new Response(`data:${data}\n\n`, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    },
  });
}

// Handle data publish from OpenCode - validates and stores to KV
async function handlePublish(request: Request, env: Env): Promise<Response> {
  // Only POST method allowed
  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), { 
      status: 405, 
      headers: { 'Content-Type': 'application/json' } 
    });
  }

  // Verify ingest secret
  const ingestSecret = env.INGEST_API_SECRET;
  if (!ingestSecret) {
    return new Response(JSON.stringify({ error: 'Server misconfiguration' }), { 
      status: 500, 
      headers: { 'Content-Type': 'application/json' } 
    });
  }

  // Get authorization header
  const authHeader = request.headers.get('Authorization') ?? '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const providedToken = match ? match[1] : '';

  if (!secureCompare(providedToken, ingestSecret)) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { 
      status: 401, 
      headers: { 'Content-Type': 'application/json' } 
    });
  }

  // Parse and validate payload
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON' }), { 
      status: 400, 
      headers: { 'Content-Type': 'application/json' } 
    });
  }

  // Validate structure - must have either array or object with ranking property
  if (!payload || typeof payload !== 'object') {
    return new Response(JSON.stringify({ error: 'Invalid payload structure' }), { 
      status: 400, 
      headers: { 'Content-Type': 'application/json' } 
    });
  }

  const record = payload as Record<string, unknown>;
  
  // Accept array directly, or object with ranking field
  const isValidArray = Array.isArray(payload);
  const hasRanking = 'ranking' in record && Array.isArray(record.ranking);
  
  if (!isValidArray && !hasRanking) {
    return new Response(JSON.stringify({ 
      error: 'Payload must be an array of candidates or object with "ranking" array' 
    }), { 
      status: 400, 
      headers: { 'Content-Type': 'application/json' } 
    });
  }

  // Validate each candidate has at least one required field
  const validPayload = isValidArray 
    ? payload 
    : (hasRanking ? (record as { ranking: unknown[] }).ranking : null);

  if (isValidArray) {
    const candidates = payload as unknown[];
    for (const candidate of candidates) {
      if (!candidate || typeof candidate !== 'object') {
        return new Response(JSON.stringify({ 
          error: 'Invalid candidate: must be an object' 
        }), { 
          status: 400, 
          headers: { 'Content-Type': 'application/json' } 
        });
      }
      const c = candidate as Record<string, unknown>;
      if (!('symbol' in c || 'ticker' in c || 'rank' in c)) {
        return new Response(JSON.stringify({ 
          error: 'Invalid candidate: missing symbol/ticker/rank' 
        }), { 
          status: 400, 
          headers: { 'Content-Type': 'application/json' } 
        });
      }
    }
  }

  // Sanitize timestamp
  const timestamp = new Date().toISOString();
  const payloadWithTimestamp = isValidArray
    ? { ...record, timestamp, revision: Date.now() }
    : { ranking: validPayload, timestamp, revision: Date.now() };

  // Store in KV
  try {
    await env.SAHAM_KV.put('rankings', JSON.stringify(payloadWithTimestamp));
  } catch {
    return new Response(JSON.stringify({ 
      error: 'Failed to store data',
      retry: true 
    }), { 
      status: 500, 
      headers: { 'Content-Type': 'application/json' } 
    });
  }

  return new Response(JSON.stringify({ 
    success: true,
    message: 'Data stored successfully',
    timestamp 
  }), { 
    status: 200, 
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } 
  });
}

// Check if path requires authentication
// All paths require auth by default except explicitly public endpoints
function requiresAuth(path: string): boolean {
  // Public paths that don't require authentication
  const publicPaths = ['/__auth', '/__logout', '/health'];
  for (const publicPath of publicPaths) {
    if (path === publicPath || path.startsWith(publicPath)) {
      return false;
    }
  }

  // By default, all other paths require authentication
  // This includes: /, /index.html, /assets/*, /src/*, and any other paths
  return true;
}

// Check if path is an API endpoint
function isApiEndpoint(path: string): boolean {
  const apiPaths = [
    '/api/ranking',
    '/api/rankings',
    '/api/system/status',
    '/api/market/status',
    '/api/ranking/stream',
    '/api/ranking/',
  ];
  
  for (const apiPath of apiPaths) {
    if (path === apiPath || path.startsWith(apiPath)) {
      return true;
    }
  }
  return false;
}

// Main request handler
export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    // Handle auth endpoint
    if (path === '/__auth') {
      return handleAuth(request, env);
    }

    // Handle logout endpoint
    if (path === '/__logout') {
      return handleLogout();
    }

    // Health check endpoint (no auth required)
    if (path === '/health') {
      return getHealthResponse();
    }

    // Handle publish endpoint for OpenCode (secret-based, no session auth)
    if (path === '/api/publish') {
      return handlePublish(request, env);
    }

    // Handle API endpoints requiring session
    if (isApiEndpoint(path)) {
      const hasValidSession = await checkSession(request, env);
      if (!hasValidSession) {
        return new Response('Unauthorized', { status: 401, headers: { 'Content-Type': 'application/json' } });
      }

      const rankings = await loadRankingsData(env);

      // /api/ranking/:symbol - detail for individual symbol
      if (path.startsWith('/api/ranking/')) {
        const symbol = path.split('/').pop();
        const symbolData = rankings.find(r => r.symbol === symbol || r.ticker === symbol);
        if (!symbolData) {
          return new Response(JSON.stringify({ error: 'Symbol not found' }), { status: 404 });
        }
        return new Response(JSON.stringify(symbolData), {
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' }
        });
      }

      if (path === '/api/ranking' || path === '/api/rankings') {
        return getRankingResponse(rankings);
      }

      if (path === '/api/system/status') {
        return getSystemStatus();
      }

      if (path === '/api/market/status') {
        return getMarketStatusResponse();
      }

      if (path === '/api/ranking/stream') {
        return getRankingStreamResponse(rankings);
      }
    }

    // Check if path requires authentication for assets
    if (requiresAuth(path)) {
      const hasValidSession = await checkSession(request, env);

      if (!hasValidSession) {
        return new Response(generateBootstrapPage(), {
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'private, no-store',
            'Referrer-Policy': 'no-referrer',
          },
        });
      }
    }

    // Serve static assets from ASSETS binding
    const assetResponse = await ASSETS.fetch(request);
    if (assetResponse) {
      return assetResponse;
    }

    // For SPA routes, try index.html
    if (path !== '/' && path !== '/index.html') {
      const indexRequest = new Request(new URL('/index.html', request.url), request);
      const indexAsset = await ASSETS.fetch(indexRequest);
      if (indexAsset) {
        return indexAsset;
      }
    }

    return new Response('Not Found', { status: 404 });
  },
};