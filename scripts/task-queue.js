#!/usr/bin/env node
/**
 * Event-driven Task Queue - minimal version
 * Uses EventEmitter + Promise waiter for no-polling wake
 */
const EventEmitter = require('events');
const crypto = require('crypto');

class TaskQueue extends EventEmitter {
    constructor() {
        super();
        this.queue = [];
        this.pending = null;  // Promise resolve function
        this.running = true;
        this.handlers = new Map();
        this.seenIds = new Set();  // Deduplication
    }

    /** Generate ID for deduplication */
    _getId(task, opts) {
        if (opts?.idempotencyKey) return opts.idempotencyKey;
        if (task.id) return task.id;
        return crypto.createHash('sha256').update(JSON.stringify({
            type: task.type,
            payload: task.payload,
            ts: task.createdAt || Date.now()
        })).digest('hex').substring(0, 16);
    }

    /** Add task - wakes worker immediately via event */
    enqueue(task, opts = {}) {
        if (!this.running) return false;

        const id = this._getId(task, opts);
        
        // Deduplication check
        if (this.seenIds.has(id)) {
            this.emit('task:duplicated', { id });
            return true;
        }

        const t = {
            id,
            type: task.type,
            payload: task.payload,
            createdAt: Date.now(),
            retries: 0,
            maxRetries: task.maxRetries || 3,
            ...opts
        };

        this.seenIds.add(id);
        this.queue.push(t);
        this.emit('task:enqueued', t);
        
        // Wake waiting worker
        if (this.pending) {
            const resolve = this.pending;
            this.pending = null;
            resolve(t);
        }

        return t;
    }

    /** Register handler and set up event listener */
    registerTaskHandler(taskType, handler) {
        this.handlers.set(taskType, handler);
    }

    /** Get next task - event-driven, no polling */
    async dequeue() {
        if (this.queue.length > 0) {
            const t = this.queue.shift();
            return t;
        }

        if (!this.running) return null;

        return new Promise(resolve => {
            this.pending = resolve;
            
            // Timeout after 30s for safety
            setTimeout(() => {
                if (this.pending === resolve) {
                    this.pending = null;
                    resolve(null);
                }
            }, 30000);
        });
    }

    /** Run worker loop */
    async runWorker() {
        while (this.running) {
            const task = await this.dequeue();
            if (!task) {
                if (!this.running) break;
                continue;
            }

            const handler = this.handlers.get(task.type) || task.handler;
            if (!handler) {
                this.emit('task:failed', { task, error: `No handler for ${task.type}` });
                continue;
            }

            try {
                const result = await handler(task);
                // Mark as completed (keep in seenIds for dedup)
                this.emit('task:completed', { task, result });
            } catch (e) {
                const currentRetries = task.retries + 1;
                if (currentRetries <= task.maxRetries) {
                    task.retries = currentRetries;
                    this.queue.push(task);  // Re-queue at end
                    this.emit('task:retry', { task, attempt: currentRetries });
                } else {
                    this.emit('task:failed', { task, error: e.message });
                }
            }
        }
        this.emit('queue:drained');
    }

    /** Graceful close - no new tasks */
    close() {
        this.running = false;
        if (this.pending) {
            this.pending(null);
            this.pending = null;
        }
        this.emit('supervisor:shutdown');
    }

    /** Get current status */
    getStatus() {
        return {
            queueLength: this.queue.length,
            handlers: Array.from(this.handlers.keys()),
            running: this.running
        };
    }
}

module.exports = TaskQueue;