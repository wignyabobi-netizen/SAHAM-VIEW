# Setup Cloudflare Workers untuk SAHAM-VIEW

Dokumentasi untuk meng-deploy SAHAM-VIEW ke Cloudflare Workers dengan proteksi link rahasia.

## Prasyarat

1. Akun Cloudflare
2. Domain (opsional, bisa gunakan subdomain Cloudflare)
3. Node.js >= 18.0.0
4. npm

## Langkah-langkah Setup

### 1. Install Dependencies

```bash
npm ci
```

### 2. Login ke Cloudflare

```bash
npx wrangler login
```

### 3. Buat Worker baru dan KV Namespace

Di Cloudflare dashboard:

1. Pilih "Workers & Pages"
2. Klik "Create Application"
3. Pilih "Workers"
4. Beri nama: `saham-view`

#### Setup KV Namespace

Di dashboard Workers:
1. Buka "KV" di sidebar kiri
2. Klik "Create Namespace"
3. Beri nama: `saham-view-kv`
4. Copy namespace ID
5. Di file `wrangler.jsonc`, sesuaikan binding `SAHAM_KV`

### 4. Konfigurasi Secret

```bash
# Generate token acak untuk link akses
# Contoh: gunakan `openssl rand -hex 32` atau generator acak lain

# Set ACCESS_LINK_TOKEN (token untuk link rahasia)
npx wrangler secret put ACCESS_LINK_TOKEN

# Masukkan token yang sudah di-generate (contoh: 64 karakter hex)
# Token ini akan menjadi link akses: https://saham-view.your-domain.workers.dev/#TOKEN

# Set SESSION_SIGNING_SECRET (secret untuk tanda tangan sesi)
npx wrangler secret put SESSION_SIGNING_SECRET

# Masukkan secret acak (minimal 32 karakter)

# Set INGEST_API_SECRET (secret untuk OpenCode mengirim data)
npx wrangler secret put INGEST_API_SECRET

# Masukkan secret acak (minimal 32 karakter)
```

### 5. Konfigurasi Routes (Opsional)

Jika ingin menggunakan domain kustom:

1. Di Cloudflare dashboard, buka "Routing" -> "Routes"
2. Tambahkan route: `your-domain.com/*` -> `saham-view`

### 6. Deploy

```bash
npm run build
npx wrangler deploy
```

## Cara Membuat Link Akses Rahasia

1. Dapatkan token yang sudah diatur di `ACCESS_LINK_TOKEN`
2. Buat link: `https://DOMAIN-WORKER/#TOKEN`
3. Berikan link kepada pengguna yang diizinkan

Contoh:
```
https://saham-view.your-domain.workers.dev/#a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0u1v2w3x4y5z6
```

## Cara Mengirim Data dari OpenCode

Gunakan endpoint `/api/publish` dengan Bearer token `INGEST_API_SECRET`:

```bash
curl -X POST \
  https://saham-view.your-domain.workers.dev/api/publish \
  -H "Authorization: Bearer YOUR_INGEST_SECRET" \
  -H "Content-Type: application/json" \
  -d '{
    "ranking": [
      {"symbol": "AAVE", "rank": 1, "company_name": "Company A"},
      {"symbol": "BBRI", "rank": 2, "company_name": "Company B"}
    ],
    "meta": {"status": "STOPPED", "timestamp": "2024-01-01T00:00:00Z"}
  }'
```

Respons berhasil:
```json
{
  "success": true,
  "message": "Data stored successfully",
  "timestamp": "2024-01-01T12:00:00.000Z"
}
```

## Cara Mencabut Link

1. Buat token baru
2. Set secret baru: `npx wrangler secret put ACCESS_LINK_TOKEN`
3. Link lama tidak akan berfungsi lagi

## Testing Deployment

Setelah deploy, uji:

1. Buka URL tanpa token - harus menampilkan halaman bootstrap
2. Masukkan token di fragment URL - browser harus mengarahkan ke website
3. Periksa bahwa semua endpoint API memerlukan sesi

## Struktur File

```
saham-intelligence/
├── wrangler.jsonc          # Konfigurasi Worker
├── worker/
│   └── index.ts            # Kode Worker utama
├── dist/                   # Output build Vite (di-generate)
├── frontend/
│   ├── vite.config.ts      # Vite config (output ke ../dist)
│   └── src/                # Source React
├── docs/
│   └── CLOUDFLARE_SETUP.md # Dokumentasi ini
└── tests/
    ├── worker-validation.js # Validasi sintaks worker
    ├── security-check.js    # Tes keamanan
    └── publish-endpoint.test.js # Tes endpoint publish
```

## Environment Variables

| Name | Type | Description |
|------|------|-------------|
| `ACCESS_LINK_TOKEN` | Secret | Token untuk link akses (fragment URL) |
| `SESSION_SIGNING_SECRET` | Secret | Secret HMAC untuk tanda tangan cookie sesi |
| `INGEST_API_SECRET` | Secret | Secret untuk autentikasi endpoint Publish |

## KV Namespace

| Binding | Description |
|---------|-------------|
| `SAHAM_KV` | Penyimpanan untuk rankings data (runtime) |

Key di KV:
- `rankings` - Data ranking terbaru (JSON)

## Cookie Session Configuration

| Attribute | Value |
|-----------|-------|
| Name | `__Host-saham_session` |
| HttpOnly | Ya |
| Secure | Ya |
| SameSite | Lax |
| Path | / |
| Prefix | __Host- |
| Max-Age | 43200 (12 jam) |

## Security Notes

- Token tidak pernah disimpan di source code
- Session cookie tidak bisa dipalsukan tanpa `SESSION_SIGNING_SECRET`
- Semua endpoint dilindungi dengan fail-closed
- `rankings.json` tidak bisa diakses tanpa sesi valid
- SSE streaming di-ganti dengan polling via Worker (response statis)
- Data ranking disimpan di KV untuk update runtime
- Endpoint `/api/publish` hanya menerima request dari OpenCode dengan secret valid

## Troubleshooting

### Error: "Authentication failed"
Pastikan token diakses dengan benar dan cocok dengan `ACCESS_LINK_TOKEN`

### Error: "Unauthorized" pada /api/publish
Pastikan `INGEST_API_SECRET` sudah diatur dan Bearer token dikirim dengan benar

### Error: "Secret not configured"
Jalankan `npx wrangler secret put ACCESS_LINK_TOKEN`, `SESSION_SIGNING_SECRET`, dan `INGEST_API_SECRET`

### Build error
Pastikan semua dependencies terinstall: `npm ci`

## Rollback

Untuk rollback ke Vercel sebelumnya:
1. Jangan hapus file Vercel konfigurasi
2. Karena ini hanya persiapan kode lokal, deployment Cloudflare belum dilakukan

## Otomatisasi Sinkronisasi Ranking

SAHAM-Intelligence dapat mengirim ranking ke Cloudflare Worker secara otomatis setelah setiap siklus ranking.

### Konfigurasi Environment

Tambahkan environment variables berikut di mesin SAHAM-Intelligence:

```bash
# URL endpoint Cloudflare Worker untuk publish
export CLOUDFLARE_WORKER_URL="https://your-worker.your-account.workers.dev/api/publish"

# Secret yang sama dengan INGEST_API_SECRET di Cloudflare
export INGEST_API_SECRET="your-ingest-secret-key"
```

### Cara Kerja

1. Setelah `updateRanking()` selesai di `stock-supervisor.js`, sistem akan otomatis memanggil `_publishToCloudflare()`
2. Ranking disimpan ke KV Store Cloudflare dengan kunci `rankings`
3. SAHAM-VIEW mengambil data dari KV (fallback ke `rankings.json` jika KV tidak tersedia)

### Testing Auto-Publish

```bash
# Jalankan satu siklus untuk testing
node scripts/saham-cli.js nyala
# Lihat log: [SUPERVISOR] Successfully published X candidates to Cloudflare Worker
```