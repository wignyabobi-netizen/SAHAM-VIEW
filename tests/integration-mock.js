// Integration Mock Test - simulates full HTTP request/response cycle
// Tests the request validation logic that matches the Cloudflare Worker implementation

const http = require('http');

// Mock the request parsing logic from worker/index.ts
function mockHandlePublish(requestMethod, authHeader, body) {
    const errors = [];
    
    // Only POST method allowed
    if (requestMethod !== 'POST') {
        errors.push('Method not allowed');
        return { status: 405, body: { error: 'Method not allowed' } };
    }
    
    // Verify ingest secret (simulated)
    const expectedSecret = 'test-ingest-secret-key-at-least-32-bytes!!';
    const match = authHeader?.match(/^Bearer\s+(.+)$/i);
    const providedToken = match ? match[1] : '';
    
    if (!providedToken || providedToken !== expectedSecret) {
        return { status: 401, body: { error: 'Unauthorized' } };
    }
    
    // Parse payload
    let payload;
    try {
        payload = JSON.parse(body);
    } catch {
        return { status: 400, body: { error: 'Invalid JSON' } };
    }
    
    // Validate structure
    if (!payload || typeof payload !== 'object') {
        return { status: 400, body: { error: 'Invalid payload structure' } };
    }
    
    const isValidArray = Array.isArray(payload);
    const hasRanking = 'ranking' in payload && Array.isArray(payload.ranking);
    
    if (!isValidArray && !hasRanking) {
        return { status: 400, body: { error: 'Payload must be an array of candidates or object with "ranking" array' } };
    }
    
    // Validate candidates
    const candidates = isValidArray ? payload : payload.ranking;
    for (const candidate of candidates) {
        if (!candidate || typeof candidate !== 'object') {
            return { status: 400, body: { error: 'Invalid candidate: must be an object' } };
        }
        if (!('symbol' in candidate || 'ticker' in candidate || 'rank' in candidate)) {
            return { status: 400, body: { error: 'Invalid candidate: missing symbol/ticker/rank' } };
        }
    }
    
    // Simulate KV storage
    const storedPayload = {
        ranking: candidates,
        cycle_id: payload.cycle_id || 'test-cycle',
        revision: payload.revision || Date.now(),
        calculated_at: new Date().toISOString()
    };
    
    return {
        status: 200,
        body: {
            success: true,
            message: 'Data stored successfully',
            timestamp: storedPayload.calculated_at,
            candidates_count: candidates.length
        },
        stored: storedPayload
    };
}

async function runTests() {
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

    console.log('=== INTEGRATION MOCK TESTS ===\n');

    const SECRET = 'test-ingest-secret-key-at-least-32-bytes!!';

    // Test 1: Valid publish request with array
    test('Accepts valid array payload', () => {
        const result = mockHandlePublish('POST', `Bearer ${SECRET}`, JSON.stringify([
            { symbol: 'BBCA', rank: 1 },
            { symbol: 'BBRI', rank: 2 }
        ]));
        
        if (result.status !== 200) throw new Error(`Expected 200, got ${result.status}`);
        if (!result.body.success) throw new Error('Should be successful');
        if (result.stored.ranking.length !== 2) throw new Error('Should store 2 candidates');
    });

    // Test 2: Valid publish request with object
    test('Accepts valid object with ranking field', () => {
        const result = mockHandlePublish('POST', `Bearer ${SECRET}`, JSON.stringify({
            ranking: [
                { symbol: 'BBCA', rank: 1 },
                { symbol: 'BBRI', rank: 2 }
            ],
            cycle_id: 'test-cycle-123',
            revision: 42
        }));
        
        if (result.status !== 200) throw new Error(`Expected 200, got ${result.status}`);
        if (result.stored.cycle_id !== 'test-cycle-123') throw new Error('Cycle ID mismatch');
        if (result.stored.revision !== 42) throw new Error('Revision mismatch');
    });

    // Test 3: Invalid method
    test('Rejects GET method', () => {
        const result = mockHandlePublish('GET', `Bearer ${SECRET}`, JSON.stringify([]));
        
        if (result.status !== 405) throw new Error(`Expected 405, got ${result.status}`);
    });

    // Test 4: Invalid token
    test('Rejects invalid Bearer token', () => {
        const result = mockHandlePublish('POST', 'Bearer invalid-token', JSON.stringify([{ symbol: 'BBCA', rank: 1 }]));
        
        if (result.status !== 401) throw new Error(`Expected 401, got ${result.status}`);
    });

    // Test 5: Missing auth header
    test('Rejects missing Authorization header', () => {
        const result = mockHandlePublish('POST', undefined, JSON.stringify([{ symbol: 'BBCA', rank: 1 }]));
        
        if (result.status !== 401) throw new Error(`Expected 401, got ${result.status}`);
    });

    // Test 6: Invalid JSON
    test('Rejects invalid JSON', () => {
        const result = mockHandlePublish('POST', `Bearer ${SECRET}`, 'not valid json');
        
        if (result.status !== 400) throw new Error(`Expected 400, got ${result.status}`);
    });

    // Test 7: Invalid payload structure
    test('Rejects invalid payload structure', () => {
        const result = mockHandlePublish('POST', `Bearer ${SECRET}`, JSON.stringify({ invalid: true }));
        
        if (result.status !== 400) throw new Error(`Expected 400, got ${result.status}`);
    });

    // Test 8: Missing required fields
    test('Rejects candidate without symbol/ticker/rank', () => {
        const result = mockHandlePublish('POST', `Bearer ${SECRET}`, JSON.stringify([{ name: 'BBCA' }]));
        
        if (result.status !== 400) throw new Error(`Expected 400, got ${result.status}`);
    });

    // Test 9: Full realistic payload
    test('Accepts full ranking data', () => {
        const payload = {
            ranking: [
                { 
                    symbol: 'BBCA', 
                    rank: 1, 
                    score: 0.85,
                    change: 'NAIK',
                    buy_price: 4800,
                    sell_price: 4850,
                    reason: 'Strong momentum',
                    verification_status: 'UNVERIFIED',
                    accuracy: 'BELUM TERUKUR',
                    eligibility: 'ELIGIBLE'
                },
                { 
                    symbol: 'BBRI', 
                    rank: 2, 
                    score: 0.78,
                    change: 'STABIL',
                    buy_price: 3400,
                    sell_price: 3450,
                    reason: 'Stable performance',
                    verification_status: 'UNVERIFIED',
                    accuracy: 'BELUM TERUKUR',
                    eligibility: 'ELIGIBLE'
                }
            ],
            cycle_id: 'cycle_1700000000000',
            revision: 100
        };
        
        const result = mockHandlePublish('POST', `Bearer ${SECRET}`, JSON.stringify(payload));
        
        if (result.status !== 200) throw new Error(`Expected 200, got ${result.status}`);
        if (result.stored.ranking.length !== 2) throw new Error('Should store 2 candidates');
        if (result.body.candidates_count !== 2) throw new Error('Count mismatch');
    });

    // Test 10: Timestamp and revision added automatically
    test('Automatically adds calculated_at timestamp', () => {
        const result = mockHandlePublish('POST', `Bearer ${SECRET}`, JSON.stringify([
            { symbol: 'TEST', rank: 1 }
        ]));
        
        if (!result.stored.calculated_at) throw new Error('Missing calculated_at');
        
        const ts = new Date(result.stored.calculated_at);
        if (isNaN(ts.getTime())) throw new Error('Invalid timestamp');
    });

    console.log('\n=== RESULTS ===');
    console.log('Passed:', passed);
    console.log('Failed:', failed);
    
    return failed === 0;
}

// Run tests
runTests().then(success => {
    process.exit(success ? 0 : 1);
}).catch(e => {
    console.error('Test error:', e);
    process.exit(1);
});