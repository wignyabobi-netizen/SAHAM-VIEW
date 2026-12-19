// Worker syntax validation
const fs = require('fs');
const path = require('path');

const workerPath = path.join(__dirname, '..', 'worker', 'index.ts');
const content = fs.readFileSync(workerPath, 'utf8');

let errors = [];

// Check for key components
const checks = [
  { name: 'global ASSETS declaration', test: /declare const ASSETS/ },
  { name: 'secureCompare function', test: /function secureCompare/ },
  { name: 'verifySignature function', test: /function verifySignature/ },
  { name: 'checkSession function', test: /function checkSession/ },
  { name: 'handleAuth function', test: /function handleAuth/ },
  { name: 'handlePublish function', test: /function handlePublish/ },
  { name: 'requiresAuth function', test: /function requiresAuth/ },
  { name: 'isApiEndpoint function', test: /function isApiEndpoint/ },
  { name: 'ASSETS.fetch usage', test: /ASSETS\.fetch/ },
  { name: 'KV namespace SAHAM_KV', test: /SAHAM_KV/ },
  { name: '__Host- cookie prefix', test: /__Host-saham_session/ },
  { name: '12 hour expiry', test: /SESSION_MAX_AGE_MS.*12.*60.*60.*1000/ },
  { name: 'public paths', test: /\/__auth.*\/__logout.*\/health/s },
  { name: 'INGEST_API_SECRET check', test: /INGEST_API_SECRET/ },
  { name: 'api/publish endpoint', test: /\/api\/publish/ },
];

console.log('=== WORKER VALIDATION ===\n');

for (const check of checks) {
  if (check.test.test(content)) {
    console.log('PASS:', check.name);
  } else {
    console.log('FAIL:', check.name);
    errors.push(check.name);
  }
}

console.log('\n=== RESULTS ===');
console.log('Passed:', checks.length - errors.length);
console.log('Failed:', errors.length);

if (errors.length > 0) {
  console.log('\nMissing:');
  for (const e of errors) console.log('  -', e);
  process.exit(1);
}