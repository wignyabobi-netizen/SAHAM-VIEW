// Vercel serverless function entry point
// This file re-exports all API handlers from api/monitor.ts

import monitorHandler from './api/monitor.ts';

export default monitorHandler;

// Named exports for Vercel route mapping
export { getMonitorStream, postMonitorStream, rowsHandler, tableHandler, activityHandler, clearHandler } from './api/monitor.ts';