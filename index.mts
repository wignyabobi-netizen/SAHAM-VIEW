// Main entry point for Vercel deployment
// This file re-exports all API handlers from the api/monitor.ts module

import monitorHandler from './api/monitor.ts';

// Export default for Vercel serverless function
export default monitorHandler;

// Named exports for Vercel route mapping (if needed)
export { getMonitorStream, postMonitorStream, rowsHandler, tableHandler, activityHandler, clearHandler } from './api/monitor.ts';