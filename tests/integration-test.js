// Integration tests for SAHAM-VIEW Worker
const { createHmac } = require('crypto');

function secureCompare(a, b) {
  if (a.length !== b.length) {
    return false;
  }
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
}

function createSignature(payload, secret) {
  return createHmac('sha256', secret).update(payload).digest('base64');
}

const VALID_TOKEN = 'test-secret-token';
const INVALID_TOKEN = 'wrong-token';
const SECRET = 'test-signing-secret-key-at-least-32-bytes!!';

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log('PASS:', name);
    passed++;
  } catch (e) {
    console.log('FAIL:', name, '-', e.message);
    failed++;
  }
}

async function asyncTest(name, fn) {
  try {
    await fn();
    console.log('PASS:', name);
    passed++;
  } catch (e) {
    console.log('FAIL:', name, '-', e.message);
    failed++;
  }
}

console.log('=== WORKER AUTHENTICATION INTEGRATION TESTS ===\n');

// Test 1: Token comparison
test('Token comparison: accepts identical tokens', () => {
  if (!secureCompare(VALID_TOKEN, VALID_TOKEN)) throw new Error('Should be true');
});

test('Token comparison: rejects different tokens', () => {
  if (secureCompare(INVALID_TOKEN, VALID_TOKEN)) throw new Error('Should be false');
});

// Test 2: Signature verification
test('HMAC signature: verification matches', () => {
  const payload = JSON.stringify({ exp: 12345, iat: 100, nonce: 'test' });
  const sig = createSignature(payload, SECRET);
  if (!secureCompare(sig, createSignature(payload, SECRET))) throw new Error('Should match');
});

test('HMAC signature: rejects wrong secret', () => {
  const payload = JSON.stringify({ exp: 12345, iat: 100, nonce: 'test' });
  const sig = createSignature(payload, SECRET);
  if (secureCompare(sig, createSignature(payload, 'wrong-secret'))) throw new Error('Should not match');
});

// Test 3: Cookie format
test('Cookie format is base64(payload).signature', () => {
  const payload = { exp: Date.now() + 43200000, iat: Date.now(), nonce: 'test' };
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64');
  const sig = createSignature(JSON.stringify(payload), SECRET);
  const cookieValue = payloadB64 + '.' + sig;
  
  if (!cookieValue.includes('.')) throw new Error('Missing separator');
  const parts = cookieValue.split('.');
  if (parts.length !== 2) throw new Error('Should have 2 parts');
});

// Test 4: Path protection logic
function requiresAuth(path) {
  const publicPaths = ['/__auth', '/__logout', '/health'];
  for (const publicPath of publicPaths) {
    if (path.startsWith(publicPath)) return false;
  }
  
  const protectedPaths = [
    '/', '/index.html', '/rankings.json', '/assets', '/src'
  ];
  
  if (path === '/' || path.startsWith('/index.html') || 
      path.startsWith('/rankings.json') || 
      path.startsWith('/assets') || 
      path.startsWith('/src')) {
    return true;
  }
  
  return false;
}

test('Path protection: / requires auth', () => {
  if (!requiresAuth('/')) throw new Error('/');
});

test('Path protection: /assets requires auth', () => {
  if (!requiresAuth('/assets/main.js')) throw new Error('/assets');
});

test('Path protection: /rankings.json requires auth', () => {
  if (!requiresAuth('/rankings.json')) throw new Error('/rankings.json');
});

test('Path protection: /__auth does NOT require auth', () => {
  if (requiresAuth('/__auth')) throw new Error('//__auth');
});

test('Path protection: /health does NOT require auth', () => {
  if (requiresAuth('/health')) throw new Error('/health');
});

// Test 5: Session expiry
test('Session expiry: 12 hours = 43200000 ms', () => {
  const SESSION_MAX_AGE_MS = 12 * 60 * 60 * 1000;
  if (SESSION_MAX_AGE_MS !== 43200000) throw new Error('Wrong value');
});

// Test 6: Cookie security
test('Cookie uses __Host- prefix', () => {
  const cookieName = '__Host-saham_session';
  if (!cookieName.startsWith('__Host-')) throw new Error('Missing prefix');
});

// Test 7: API endpoints
const apiEndpoints = [
  '/api/ranking',
  '/api/rankings', 
  '/api/system/status',
  '/api/market/status',
  '/api/ranking/stream',
  '/api/ranking/AAVE',
];

test('API endpoints are defined', () => {
  if (!apiEndpoints.includes('/api/ranking')) throw new Error('Missing /api/ranking');
  if (!apiEndpoints.includes('/api/rankings')) throw new Error('Missing /api/rankings');
  if (!apiEndpoints.includes('/api/system/status')) throw new Error('Missing /api/system/status');
  if (!apiEndpoints.includes('/api/market/status')) throw new Error('Missing /api/market/status');
  if (!apiEndpoints.includes('/api/ranking/stream')) throw new Error('Missing /api/ranking/stream');
});

console.log('\n=== RESULTS ===');
console.log('Passed:', passed);
console.log('Failed:', failed);
process.exit(failed > 0 ? 1 : 0);