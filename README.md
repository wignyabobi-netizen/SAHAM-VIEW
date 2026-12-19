# SAHAM-VIEW - Cloudflare Worker

Cloudflare Worker + Static Assets untuk menampilkan ranking saham Indonesia.

## Deployment

```bash
npm run build
npx wrangler deploy
```

## Configuration

### Secrets (set via `npx wrangler secret put`)
- `ACCESS_LINK_TOKEN` - Token untuk link akses rahasia
- `SESSION_SIGNING_SECRET` - Secret untuk tanda tangan sesi (min 32 karakter)
- `INGEST_API_SECRET` - Secret untuk endpoint /api/publish (min 32 karakter)

### KV Namespace
- `SAHAM_KV` - Namespace untuk menyimpan ranking data

### Bindings
- `ASSETS` - Static assets dari folder `dist/`
- `SAHAM_KV` - KV namespace binding

## Architecture

```
dist/                    # Static assets (Vite build)
  ├─ index.html          # SPA entry point
  ├─ rankings.json       # Fallback rankings data
  └─ assets/             # JS/CSS bundles

worker/index.ts          # Worker entrypoint
  ├─ Auth flow          # Link token → session cookie
  ├─ KV storage         # Publish rankings (POST /api/publish)
  ├─ KV read            # Get rankings (GET /api/rankings)
  └─ Asset serving      # SPA fallback
```

## Endpoints

| Path | Method | Auth | Description |
|------|--------|------|-------------|
| `/` | GET | Session | SPA entry (protected) |
| `/__auth` | POST | None | Authenticate via link token |
| `/api/publish` | POST | Bearer | Publish rankings from OpenCode |
| `/api/rankings` | GET | Session | Get all rankings |
| `/api/ranking/:symbol` | GET | Session | Get single symbol |
| `/health` | GET | None | Health check |

## Data Flow

1. OpenCode publishes rankings:
   ```
   POST /api/publish
   Bearer: <INGEST_API_SECRET>
   { ranking: [...] }
   ```

2. Worker stores to KV with key `rankings`

3. Frontend reads from KV (fallback to `rankings.json`)

## Local Development

```bash
npm install
npm run build:frontend  # Build static assets
npx wrangler dev        # Start local worker
```

Set secrets locally:
```bash
export ACCESS_LINK_TOKEN="dev-token"
export INGEST_API_SECRET="dev-ingest-secret-key-at-least-32-chars"
export SESSION_SIGNING_SECRET="dev-signing-secret-key-at-least-32-chars"
```