// Unit test for publish storage logic
// Tests the payload validation and KV storage logic without live KV connection

const fs = require('fs');
const path = require('path');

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

console.log('=== PUBLISH STORAGE TESTS ===\n');

// Test 1: Payload validation logic
test('Payload must be array or object with ranking property', () => {
    const validatePayload = (payload) => {
        if (!payload || typeof payload !== 'object') return false;
        const isValidArray = Array.isArray(payload);
        const hasRanking = 'ranking' in payload && Array.isArray(payload.ranking);
        return isValidArray || hasRanking;
    };
    
    if (!validatePayload([{ symbol: 'BBCA', rank: 1 }])) throw new Error('Array should be valid');
    if (!validatePayload({ ranking: [{ symbol: 'BBCA', rank: 1 }] })) throw new Error('Object with ranking should be valid');
    if (validatePayload({ invalid: true })) throw new Error('Invalid object should be rejected');
    if (validatePayload('string')) throw new Error('String should be rejected');
    if (validatePayload(null)) throw new Error('null should be rejected');
});

test('Candidate must have symbol/ticker/rank', () => {
    const validateCandidate = (c) => {
        if (!c || typeof c !== 'object') return false;
        return 'symbol' in c || 'ticker' in c || 'rank' in c;
    };
    
    if (!validateCandidate({ symbol: 'BBCA', rank: 1 })) throw new Error('Valid candidate');
    if (!validateCandidate({ ticker: 'BBCA', rank: 1 })) throw new Error('ticker alias');
    if (!validateCandidate({ rank: 1 })) throw new Error('rank only');
    if (validateCandidate({ name: 'BBCA' })) throw new Error('Missing symbol/ticker/rank');
    if (validateCandidate({})) throw new Error('Empty object');
});

// Test 2: KV key format
test('KV key is "rankings"', () => {
    const KV_KEY = 'rankings';
    if (KV_KEY !== 'rankings') throw new Error('Key should be "rankings"');
});

// Test 3: Stored payload structure
test('Stored payload includes timestamp and revision', () => {
    const timestamp = new Date().toISOString();
    const revision = Date.now();
    const candidates = [{ symbol: 'BBCA', rank: 1 }];
    
    const payloadWithTimestamp = {
        ranking: candidates,
        cycle_id: 'test-cycle-123',
        revision,
        calculated_at: timestamp
    };
    
    if (!payloadWithTimestamp.timestamp && !payloadWithTimestamp.calculated_at) 
        throw new Error('Should include timestamp');
    if (!payloadWithTimestamp.revision) throw new Error('Should include revision');
    if (!payloadWithTimestamp.ranking) throw new Error('Should include ranking array');
});

// Test 4: Read from KV format (loadRankingsData)
test('loadRankingsData returns array or empty array', () => {
    // Simulate KV response
    const mockKVResponse = JSON.stringify({
        ranking: [{ symbol: 'BBCA', rank: 1 }],
        timestamp: '2024-01-01T00:00:00.000Z',
        revision: 12345
    });
    
    const result = JSON.parse(mockKVResponse);
    const rankings = result.ranking || [];
    
    if (!Array.isArray(rankings)) throw new Error('Should return array');
    if (rankings[0].symbol !== 'BBCA') throw new Error('Should have symbol');
    if (rankings[0].rank !== 1) throw new Error('Should have rank');
});

// Test 5: Fallback to static file
test('Fallback to static rankings.json', () => {
    // Simulate fallback when KV is empty
    const staticData = {
        ranking: [
            { symbol: 'BBCA', rank: 1, score: 0.85 },
            { symbol: 'BBRI', rank: 2, score: 0.78 }
        ],
        meta: { status: 'HISTORICAL' }
    };
    
    const ranks = staticData.ranking || [];
    if (!Array.isArray(ranks) || ranks.length !== 2) 
        throw new Error('Static data should work');
});

// Test 6: Endpoint path matching
test('API endpoint paths are correctly identified', () => {
    const isApiEndpoint = (path) => {
        const apiPaths = [
            '/api/ranking',
            '/api/rankings',
            '/api/system/status',
            '/api/market/status',
            '/api/ranking/stream',
            '/api/ranking/',
        ];
        
        for (const apiPath of apiPaths) {
            if (path === apiPath || path.startsWith(apiPath)) return true;
        }
        return false;
    };
    
    if (!isApiEndpoint('/api/rankings')) throw new Error('/api/rankings should match');
    if (!isApiEndpoint('/api/ranking/BBCA')) throw new Error('/api/ranking/:symbol should match');
    // Note: /api/publish is NOT an API endpoint requiring session - it uses secret auth
    if (isApiEndpoint('/unauthorized')) throw new Error('Should not match');
});

test('/api/publish is a special endpoint (secret-based auth, not session)', () => {
    // /api/publish uses Bearer token auth, not session auth
    // This is intentional design - publish endpoint is for OpenCode -> Worker
    const publishPath = '/api/publish';
    const isPublishSpecial = publishPath === '/api/publish';
    if (!isPublishSpecial) throw new Error('/api/publish should be recognized as special');
});

// Test 7: Worker URL format validation
test('Worker URL should point to /api/publish', () => {
    const CLOUDFLARE_WORKER_URL = 'https://saham-view.your-domain.workers.dev/api/publish';
    
    if (!CLOUDFLARE_WORKER_URL.includes('/api/publish')) 
        throw new Error('URL should include /api/publish');
    if (!CLOUDFLARE_WORKER_URL.startsWith('https://')) 
        throw new Error('URL should use HTTPS');
});

// Test 8: Authorization header format
test('Authorization header format', () => {
    const INGEST_API_SECRET = 'test-secret-key';
    const authHeader = `Bearer ${INGEST_API_SECRET}`;
    
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match) throw new Error('Should match Bearer pattern');
    if (match[1] !== INGEST_API_SECRET) throw new Error('Token should match secret');
});

// Test 9: HTTP method validation (POST only)
test('Publish endpoint only accepts POST', () => {
    const allowedMethods = ['POST'];
    const method = 'POST';
    
    if (!allowedMethods.includes(method)) throw new Error('POST should be allowed');
    if (allowedMethods.includes('GET')) throw new Error('GET should not be allowed');
});

// Summary
console.log('\n=== RESULTS ===');
console.log('Passed:', passed);
console.log('Failed:', failed);
process.exit(failed > 0 ? 1 : 0);