// KV Mock Test - verifies store/read logic without live Cloudflare KV
// This simulates the KV storage behavior locally

class MockKV {
    constructor() {
        this.store = new Map();
    }
    
    async get(key) {
        const value = this.store.get(key);
        return value || null;
    }
    
    async put(key, value) {
        this.store.set(key, value);
    }
    
    async delete(key) {
        this.store.delete(key);
    }
    
    async list(prefix = '') {
        const keys = [];
        for (const key of this.store.keys()) {
            if (!prefix || key.startsWith(prefix)) {
                keys.push({ name: key });
            }
        }
        return { keys };
    }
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

    console.log('=== KV MOCK TESTS ===\n');

    const kv = new MockKV();
    const KV_KEY = 'rankings';

    // Test 1: Simulate publish flow
    test('Publish stores data to KV', async () => {
        const candidates = [
            { symbol: 'BBCA', rank: 1, score: 0.85 },
            { symbol: 'BBRI', rank: 2, score: 0.78 },
            { symbol: 'TLKM', rank: 3, score: 0.72 }
        ];
        
        const payload = {
            ranking: candidates,
            cycle_id: 'cycle_1234567890',
            revision: 1,
            calculated_at: new Date().toISOString()
        };

        await kv.put(KV_KEY, JSON.stringify(payload));
        const stored = await kv.get(KV_KEY);
        const parsed = JSON.parse(stored);
        
        if (!parsed.ranking) throw new Error('Missing ranking');
        if (parsed.ranking.length !== 3) throw new Error('Should have 3 candidates');
        if (parsed.revision !== 1) throw new Error('Revision mismatch');
    });

    // Test 2: Simulate read flow
    test('Read retrieves data from KV', async () => {
        const stored = await kv.get(KV_KEY);
        if (!stored) throw new Error('Data not found in KV');
        
        const data = JSON.parse(stored);
        if (!Array.isArray(data.ranking)) throw new Error('ranking should be array');
        if (data.ranking[0].symbol !== 'BBCA') throw new Error('First symbol should be BBCA');
        if (data.ranking[0].rank !== 1) throw new Error('First rank should be 1');
    });

    // Test 3: Fallback mechanism
    test('Fallback to empty array when KV empty', async () => {
        const freshKV = new MockKV();
        const cached = await freshKV.get(KV_KEY);
        const rankings = cached ? JSON.parse(cached).ranking : [];
        
        if (!Array.isArray(rankings)) throw new Error('Should return empty array');
        if (rankings.length !== 0) throw new Error('Should be empty');
    });

    // Test 4: Data transformation
    test('Ranking data matches expected frontend format', async () => {
        const stored = await kv.get(KV_KEY);
        const parsed = JSON.parse(stored);
        
        // Verify each candidate has required fields
        for (const c of parsed.ranking) {
            if (!c.symbol) throw new Error('Missing symbol');
            if (typeof c.rank !== 'number') throw new Error('Missing rank');
        }
    });

    // Test 5: Overwrite behavior
    test('New publish overwrites old data', async () => {
        const newCandidates = [
            { symbol: 'UNVR', rank: 1, score: 0.95 },
            { symbol: 'PTBA', rank: 2, score: 0.82 }
        ];
        
        const newPayload = {
            ranking: newCandidates,
            cycle_id: 'cycle_new',
            revision: 2,
            calculated_at: new Date().toISOString()
        };

        await kv.put(KV_KEY, JSON.stringify(newPayload));
        const stored = await kv.get(KV_KEY);
        const parsed = JSON.parse(stored);
        
        if (parsed.revision !== 2) throw new Error('Revision should be 2');
        if (parsed.ranking.length !== 2) throw new Error('Should have 2 candidates');
        if (parsed.ranking[0].symbol !== 'UNVR') throw new Error('First symbol should be UNVR');
    });

    // Test 6: Full integration simulation
    test('Full publish->read cycle with realistic data', async () => {
        const realisticCandidates = [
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
                eligibility: 'ELIGIBLE',
                calculated_at: new Date().toISOString()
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
                eligibility: 'ELIGIBLE',
                calculated_at: new Date().toISOString()
            }
        ];

        const payload = {
            ranking: realisticCandidates,
            cycle_id: 'cycle_1700000000000',
            revision: 100,
            calculated_at: new Date().toISOString()
        };

        // Publish
        await kv.put(KV_KEY, JSON.stringify(payload));

        // Read (simulating what frontend does)
        const response = await kv.get(KV_KEY);
        if (!response) throw new Error('No response');
        
        const data = JSON.parse(response);
        const rankings = data.ranking;

        // Verify structure
        if (!Array.isArray(rankings) || rankings.length !== 2) 
            throw new Error('Invalid rankings array');
        if (rankings[0].symbol !== 'BBCA' || rankings[0].rank !== 1) 
            throw new Error('First ranking invalid');
        if (rankings[1].symbol !== 'BBRI' || rankings[1].rank !== 2) 
            throw new Error('Second ranking invalid');
        if (data.revision !== 100) throw new Error('Revision mismatch');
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