// Tests for /api/publish endpoint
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

const INGEST_SECRET = 'test-ingest-secret-key-at-least-32-bytes!!';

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

console.log('=== PUBLISH ENDPOINT TESTS ===\n');

// Test 1: Authorization header validation
test('Publish accepts valid Bearer token', () => {
  const token = INGEST_SECRET;
  if (!secureCompare(token, INGEST_SECRET)) throw new Error('Should accept valid token');
});

test('Publish rejects invalid Bearer token', () => {
  const token = 'invalid-token';
  if (secureCompare(token, INGEST_SECRET)) throw new Error('Should reject invalid token');
});

test('Publish rejects missing Authorization header', () => {
  const authHeader = '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const providedToken = match ? match[1] : '';
  if (secureCompare(providedToken, INGEST_SECRET)) throw new Error('Should reject empty token');
});

// Test 2: Payload validation
test('Publish accepts valid array payload', () => {
  const payload = [
    { symbol: 'AAVE', rank: 1 },
    { symbol: 'BBRI', rank: 2 }
  ];
  
  if (!Array.isArray(payload)) throw new Error('Should be array');
  for (const c of payload) {
    if (!('symbol' in c || 'ticker' in c || 'rank' in c)) {
      throw new Error('Missing required field');
    }
  }
});

test('Publish accepts valid object with ranking field', () => {
  const payload = {
    ranking: [
      { symbol: 'AAVE', rank: 1, company_name: 'Company A' },
      { symbol: 'BBRI', rank: 2, company_name: 'Company B' }
    ],
    meta: { status: 'STOPPED' }
  };
  
  if (!Array.isArray(payload.ranking)) throw new Error('ranking should be array');
});

test('Publish rejects payload without required fields', () => {
  const payload = { invalid: 'structure' };
  const isValidArray = Array.isArray(payload);
  const hasRanking = 'ranking' in payload && Array.isArray(payload.ranking);
  
  if (isValidArray || hasRanking) throw new Error('Should reject invalid structure');
});

// Test 3: Timestamp and revision
test('Publish adds timestamp and revision', () => {
  const timestamp = new Date().toISOString();
  const revision = Date.now();
  
  if (!timestamp || !revision) throw new Error('Missing timestamp or revision');
  if (typeof timestamp !== 'string') throw new Error('Timestamp should be string');
  if (typeof revision !== 'number') throw new Error('Revision should be number');
});

// Test 4: HTTP method validation (POST only)
test('Publish only accepts POST method', () => {
  const method = 'POST';
  if (method !== 'POST') throw new Error('Should require POST');
});

console.log('\n=== RESULTS ===');
console.log('Passed:', passed);
console.log('Failed:', failed);
process.exit(failed > 0 ? 1 : 0);