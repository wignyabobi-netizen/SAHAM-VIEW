#!/usr/bin/env node
/**
 * TaskQueue Unit Tests - Event-driven verification
 */

const TaskQueue = require('../scripts/task-queue');

const PASS = '�s PASS';
const FAIL = '❌ FAIL';

let tests = 0;
let passed = 0;
let failed = 0;

function test(name, fn) {
    tests++;
    try {
        const result = fn();
        if (result) {
            console.log(`${PASS}: ${name}`);
            passed++;
            return true;
        } else {
            console.log(`${FAIL}: ${name}`);
            failed++;
            return false;
        }
    } catch (e) {
        console.log(`${FAIL}: ${name} - ${e.message}`);
        failed++;
        return false;
    }
}

async function asyncTest(name, fn) {
    tests++;
    try {
        const result = await fn();
        if (result) {
            console.log(`${PASS}: ${name}`);
            passed++;
            return true;
        } else {
            console.log(`${FAIL}: ${name}`);
            failed++;
            return false;
        }
    } catch (e) {
        console.log(`${FAIL}: ${name} - ${e.message}`);
        failed++;
        return false;
    }
}

async function runTests() {
    console.log('\n=== TASKQUEUE UNIT TESTS ===\n');

    // Test 1: Basic enqueue/dequeue
    await asyncTest('Basic enqueue and dequeue', async () => {
        const queue = new TaskQueue();
        queue.enqueue({ type: 'test', payload: { data: 1 } });
        
        const task = await queue.dequeue();
        return task && task.type === 'test';
    });

    // Test 2: Worker wake on task
    await asyncTest('Worker wakes on new task', async () => {
        const queue = new TaskQueue();
        let processed = false;
        queue.registerTaskHandler('test', async () => { processed = true; });

        // Give time for worker to start
        setTimeout(() => queue.runWorker(), 10);
        
        // Enqueue after delay
        setTimeout(() => queue.enqueue({ type: 'test', payload: {} }), 50);

        await new Promise(r => setTimeout(r, 200));
        return processed;
    });

    // Test 3: Deduplication
    await asyncTest('Duplicate task detection', async () => {
        const queue = new TaskQueue();
        let count = 0;
        
        // Register handler with SAME name as task type
        queue.registerTaskHandler('dupe-test', async () => { count++; });

        queue.enqueue({ type: 'dupe-test', id: 'task1' }, { idempotencyKey: 'same-key' });
        queue.enqueue({ type: 'dupe-test', id: 'task2' }, { idempotencyKey: 'same-key' });

        setTimeout(() => queue.runWorker(), 10);
        await new Promise(r => setTimeout(r, 200));

        return count === 1;
    });

    // Test 4: Graceful shutdown
    await asyncTest('Graceful shutdown', async () => {
        const queue = new TaskQueue();
        queue.close();
        return !queue.running;
    });

    // Test 5: Status reporting
    await asyncTest('Status reporting works', async () => {
        const queue = new TaskQueue();
        queue.enqueue({ type: 'status-test' });
        queue.registerTaskHandler('status-test', async () => {});
        
        const status = queue.getStatus();
        return status.queueLength === 1 && status.handlers.includes('status-test');
    });

    // Test 6: Closed queue rejects tasks
    await asyncTest('Closed queue rejects tasks', async () => {
        const queue = new TaskQueue();
        queue.close();
        const result = queue.enqueue({ type: 'test' });
        return result === false;
    });

    // Test 7: Queue order preserved (FIFO)
    await asyncTest('Queue order preserved', async () => {
        const queue = new TaskQueue();
        const results = [];

        queue.registerTaskHandler('order-test', async (t) => { results.push(t.id); });

        // Enqueue 3 tasks
        queue.enqueue({ type: 'order-test', id: 'a' });
        queue.enqueue({ type: 'order-test', id: 'b' });
        queue.enqueue({ type: 'order-test', id: 'c' });

        // Start worker and wait for drain event
        await new Promise((resolve) => {
            queue.on('queue:drained', resolve);
            queue.runWorker();
        });

        return results.length === 3 && results[0] === 'a' && results[1] === 'b' && results[2] === 'c';
    });

    // Test 8: Failed task retry
    await asyncTest('Failed task retries', async () => {
        const queue = new TaskQueue();
        let attempts = 0;
        
        queue.registerTaskHandler('retry-test', async () => {
            attempts++;
            if (attempts < 2) throw new Error('fail');
            return 'ok';
        });

        queue.enqueue({ type: 'retry-test', id: 'retry-task' });

        // Wait for drain event (retry completes)
        await new Promise((resolve) => {
            queue.on('queue:drained', resolve);
            queue.runWorker();
        });

        return attempts === 2;
    });

    // Test 9: Event emission
    await asyncTest('Events emitted correctly', async () => {
        const queue = new TaskQueue();
        const events = [];

        queue.on('task:enqueued', (t) => events.push('enqueued'));
        queue.on('task:completed', (r) => events.push('completed'));
        queue.on('task:failed', (r) => events.push('failed'));

        queue.registerTaskHandler('evt-test', async () => { return 'done'; });
        queue.enqueue({ type: 'evt-test' });

        // Wait for drain event
        await new Promise((resolve) => {
            queue.on('queue:drained', resolve);
            queue.runWorker();
        });

        return events.includes('enqueued') && events.includes('completed');
    });

    // Summary
    console.log('\n=== TEST SUMMARY ===');
    console.log(`Total: ${tests}`);
    console.log(`${PASS}: ${passed}`);
    console.log(`${FAIL}: ${failed}`);

    if (failed > 0) {
        console.log('\n❌ SOME TESTS FAILED');
        process.exit(1);
    } else {
        console.log('\n✅ ALL TESTS PASSED');
    }
}

runTests().catch(e => {
    console.error('Test error:', e);
    process.exit(1);
});