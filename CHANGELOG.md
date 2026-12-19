# Changelog

## [1.0.0] - 2026-12-19

### Added
- Cloudflare Worker implementation (`worker/index.ts`)
- KV Store integration with namespace `03f312ce9c05484e9e12fa751e2fb5f6`
- Link token authentication flow
- Session-based access control
- `POST /api/publish` endpoint for ranking ingestion from OpenCode
- `GET /api/rankings` endpoint for frontend data retrieval
- Static asset serving with SPA fallback
- Security hardening (timing-safe comparison, __Host- cookie prefix)

### Security
- Bearer token authentication for publish endpoint
- HMAC-SHA256 session cookies
- 12-hour session expiry
- Protected all paths by default

### Testing
- Added worker validation tests
- Added security check tests
- Added KV mock tests
- Added integration mock tests

### Documentation
- Updated CLOUDFLARE_SETUP.md with auto-publish configuration
- Added README.md with deployment instructions