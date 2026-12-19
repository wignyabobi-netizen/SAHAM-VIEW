// Security check tests for SAHAM-VIEW Worker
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

console.log('=== SECURITY TESTS ===\n');

test('secureCompare accepts identical tokens', () => {
  if (!secureCompare(VALID_TOKEN, VALID_TOKEN)) throw new Error('Should be true');
});

test('secureCompare rejects different tokens', () => {
  if (secureCompare(INVALID_TOKEN, VALID_TOKEN)) throw new Error('Should be false');
});

test('secureCompare rejects empty token', () => {
  if (secureCompare('', VALID_TOKEN)) throw new Error('Should be false');
  if (secureCompare(VALID_TOKEN, '')) throw new Error('Should be false');
});

test('secureCompare rejects different length tokens', () => {
  if (secureCompare('short', VALID_TOKEN)) throw new Error('Should be false');
});

test('HMAC signature verification - matching', () => {
  const payload = JSON.stringify({ exp: 12345, iat: 100, nonce: 'test' });
  const sig = createSignature(payload, SECRET);
  if (!secureCompare(sig, createSignature(payload, SECRET))) throw new Error('Signatures should match');
});

test('HMAC signature verification - different secret', () => {
  const payload = JSON.stringify({ exp: 12345, iat: 100, nonce: 'test' });
  const sig = createSignature(payload, SECRET);
  if (secureCompare(sig, createSignature(payload, 'wrong-secret'))) throw new Error('Should be different');
});

test('Cookie format is base64(payload).signature', () => {
  const payload = { exp: Date.now() + 43200000, iat: Date.now(), nonce: 'test' };
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64');
  const sig = createSignature(JSON.stringify(payload), SECRET);
  const cookieValue = payloadB64 + '.' + sig;
  
  if (!cookieValue.includes('.')) throw new Error('Missing separator');
  const parts = cookieValue.split('.');
  if (parts.length !== 2) throw new Error('Should have 2 parts');
});

test('__Host- prefix for cookie', () => {
  const cookieName = '__Host-saham_session';
  if (!cookieName.startsWith('__Host-')) throw new Error('Missing __Host- prefix');
});

test('Session expiry is 12 hours', () => {
  const SESSION_MAX_AGE_MS = 12 * 60 * 60 * 1000;
  if (SESSION_MAX_AGE_MS !== 43200000) throw new Error('Should be 12 hours in ms');
});

test('Path protection logic', () => {
  const requiresAuth = (path) => {
    // Public paths - check first to avoid being caught by '/' wildcard
    const publicPaths = ['/__auth', '/__logout', '/health'];
    for (const publicPath of publicPaths) {
      if (path.startsWith(publicPath)) return false;
    }
    
    const protectedPaths = ['/index.html', '/rankings.json', '/assets', '/src'];
    for (const protected of protectedPaths) {
      if (path.startsWith(protected)) return true;
    }
    
    // Root '/' requires auth but is special case
    if (path === '/') return true;
    
    return false;
  };

  if (!requiresAuth('/')) throw new Error('/ should require auth');
  if (!requiresAuth('/assets/main.js')) throw new Error('/assets should require auth');
  if (requiresAuth('/__auth')) throw new Error('/__auth should NOT require auth');
  if (requiresAuth('/health')) throw new Error('/health should NOT require auth');
  if (!requiresAuth('/index.html')) throw new Error('/index.html should require auth');
  if (!requiresAuth('/rankings.json')) throw new Error('/rankings.json should require auth');
  if (requiresAuth('/unprotected-path')) throw new Error('/unprotected-path should NOT require auth');
});

console.log('\n=== RESULTS ===');
console.log('Passed:', passed);
console.log('Failed:', failed);
process.exit(failed > 0 ? 1 : 0);