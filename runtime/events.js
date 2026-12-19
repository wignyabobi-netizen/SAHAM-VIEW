#!/usr/bin/env node
/**
 * Shared Event Bus for SAHAM-Intelligence
 * Used for event-driven SSE updates in dashboard
 * 
 * NOTE: This works for same-process communication.
 * For cross-process, use database change detection or the /api/ranking endpoint.
 */
const EventEmitter = require('events');

const eventBus = new EventEmitter();

// Event names
const EVENTS = {
    RANKING_UPDATED: 'ranking:updated',
    SUPERVISOR_STARTED: 'supervisor:started',
    SUPERVISOR_STOPPED: 'supervisor:stopped',
    CYCLE_COMPLETED: 'cycle:completed',
    DATA_RECEIVED: 'data:received'
};

module.exports = {
    eventBus,
    EVENTS
};