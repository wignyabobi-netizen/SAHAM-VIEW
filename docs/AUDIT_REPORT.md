# Audit Laporan: SAHAM-VIEW Cloudflare Workers Deployment

**Tanggal:** 19 Desember 2026  
**Status:** Siap untuk deployment (TIDAK melakukan deploy)

## Ringkasan

SAHAM-VIEW telah dikonfigurasi untuk di-deploy ke Cloudflare Workers dengan sistem autentikasi berbasis token rahasia dan penyimpanan data dinamis menggunakan Cloudflare KV.

---

## File yang Dibuat/Diubah

### Konfigurasi

| File | Status | Perubahan |
|------|--------|-----------|
| `wrangler.jsonc` | Diperbarui | Tambahan KV namespace `SAHAM_KV` dan secrets `INGEST_API_SECRET` |
| `worker/index.ts` | Diperbarui | Endpoint `/api/publish`, integrasi KV, tipe Env yang lengkap |
| `vite.config.ts` | Dipertahankan | Output ke `dist/` di root repository |

### Dokumentasi

| File | Status |
|------|--------|
| `docs/CLOUDFLARE_SETUP.md` | Diperbarui dengan dokumentasi lengkap |
| `docs/AUDIT_REPORT.md` | Baru - laporan ini |

### Test

| File | Status |
|------|--------|
| `tests/worker-validation.js` | Diperbarui dengan pemeriksaan tambahan |
| `tests/publish-endpoint.test.js` | Baru - tes endpoint publish |
| `tests/integration-test.js` | Baru - integrasi end-to-end |

---

## Arsitektur Transfer Data

### Flow Autentikasi Pengunjung

```
1. Pengunjung buka: https://saham-view.#TOKEN
   └─ Fragment token ditonjolkan di browser

2. Bootstrap page mengambil token dari hash
   └─ window.location.hash -> token

3. Bootstrap kirim POST ke /__auth dengan token
   └─ fetch('/__auth', { method: 'POST', body: { token: hash } })

4. Worker verifikasi token dengan ACCESS_LINK_TOKEN
   └─ secureCompare(token, env.ACCESS_LINK_TOKEN)

5. Jika valid, buat session cookie:
   └─ __Host-saham_session=<base64(payload)>.<signature>
   └─ Payload: { exp: timestamp+12h, iat: now, nonce: random }
   └─ Signature: HMAC-SHA256(payload, SESSION_SIGNING_SECRET)

6. Browser redirect ke / dengan cookie sesi
   └─ window.location.reload() setelah auth berhasil

7. Semua request selanjutnya meliputi cookie sesi
```

### Flow Publish Data dari OpenCode

```
1. OpenCode kirim data ke /api/publish
   └─ POST https://saham-view/api/publish
   └─ Header: Authorization: Bearer <INGEST_API_SECRET>
   └─ Body: { ranking: [...], meta: {...} }

2. Worker verifikasi secret
   └─ secureCompare(auth_header, env.INGEST_API_SECRET)

3. Worker validasi payload
   └─ Harus berupa array atau object dengan field "ranking"
   └─ Setiap candidate harus punya symbol/ticker/rank

4. Data disimpan ke KV
   └─ SAHAM_KV.put('rankings', JSON.stringify(payload))
   └─ Tambahkan timestamp dan revision

5. Respons sukses
   └─ { success: true, message: "Data stored successfully", timestamp: "..." }
```

### Flow Pengambilan Data untuk Website

```
1. Frontend memanggil /api/rankings
   └─ GET /api/rankings (dengan cookie sesi)

2. Worker verifikasi sesi
   └─ checkSession(request, env)
   └─ Verifikasi payload, signature, expiry

3. Jika sesi valid, muat data
   └─ Rankings dari KV: env.SAHAM_KV.get('rankings')
   └─ Fallback ke static file: ASSETS.fetch('/rankings.json')

4. Worker kirim data ke frontend
   └─ Response JSON dengan ranking dan meta
```

---

## Cloudflare Secrets yang Diperlukan

| Secret | Panjang Minimum | Fungsi |
|--------|-----------------|--------|
| `ACCESS_LINK_TOKEN` | 32 karakter | Token untuk link akses pengunjung |
| `SESSION_SIGNING_SECRET` | 32 karakter | HMAC-SHA256 untuk tanda tangan cookie sesi |
| `INGEST_API_SECRET` | 32 karakter | Autentikasi endpoint Publish dari OpenCode |

**Cara Setting:**
```bash
npx wrangler secret put ACCESS_LINK_TOKEN
npx wrangler secret put SESSION_SIGNING_SECRET
npx wrangler secret put INGEST_API_SECRET
```

---

## Cloudflare KV Namespace

| Binding | Key | Tipe | Keterangan |
|---------|-----|------|------------|
| `SAHAM_KV` | `rankings` | JSON | Data ranking terbaru (runtime) |

**Catatan:** KV akan diisi oleh endpoint `/api/publish`. Jika KV kosong, system fallback ke file static `rankings.json`.

---

## Endpoint API

| Endpoint | Method | Auth | Fungsi |
|----------|--------|------|--------|
| `/__auth` | POST | Tidak | Verifikasi token, buat session cookie |
| `/__logout` | - | Tidak | Hapus session cookie, redirect ke `/` |
| `/health` | GET | Tidak | Health check |
| `/api/publish` | POST | Bearer Token (INGEST_API_SECRET) | Terima data dari OpenCode |
| `/api/rankings` | GET | Sesi | Dapatkan semua ranking |
| `/api/ranking/:symbol` | GET | Sesi | Dapatkan detail satu saham |
| `/api/system/status` | GET | Sesi | Status sistem |
| `/api/market/status` | GET | Sesi | Status pasar (BUBJ) |
| `/api/ranking/stream` | GET | Sesi | SSE stream (static response, 30s polling fallback) |

---

## Hasil Pengujian

### Security Tests (10/10 PASS)
```
✓ secureCompare accepts identical tokens
✓ secureCompare rejects different tokens
✓ secureCompare rejects empty token
✓ secureCompare rejects different length tokens
✓ HMAC signature verification - matching
✓ HMAC signature verification - different secret
✓ Cookie format is base64(payload).signature
✓ __Host- prefix for cookie
✓ Session expiry is 12 hours
✓ Path protection logic
```

### Worker Validation (15/15 PASS)
```
✓ global ASSETS declaration
✓ secureCompare function
✓ verifySignature function
✓ checkSession function
✓ handleAuth function
✓ handlePublish function
✓ requiresAuth function
✓ isApiEndpoint function
✓ ASSETS.fetch usage
✓ KV namespace SAHAM_KV
✓ __Host- cookie prefix
✓ 12 hour expiry
✓ public paths
✓ INGEST_API_SECRET check
✓ api/publish endpoint
```

### Integration Tests (13/13 PASS)
```
✓ Token comparison: accepts identical tokens
✓ Token comparison: rejects different tokens
✓ HMAC signature: verification matches
✓ HMAC signature: rejects wrong secret
✓ Cookie format is base64(payload).signature
✓ Path protection: / requires auth
✓ Path protection: /assets requires auth
✓ Path protection: /rankings.json requires auth
✓ Path protection: /__auth does NOT require auth
✓ Path protection: /health does NOT require auth
✓ Session expiry: 12 hours = 43200000 ms
✓ Cookie uses __Host- prefix
✓ API endpoints are defined
```

### Publish Endpoint Tests (8/8 PASS)
```
✓ Publish accepts valid Bearer token
✓ Publish rejects invalid Bearer token
✓ Publish rejects missing Authorization header
✓ Publish accepts valid array payload
✓ Publish accepts valid object with ranking field
✓ Publish rejects payload without required fields
✓ Publish adds timestamp and revision
✓ Publish only accepts POST method
```

**Total: 46/46 semua tes PASS**

---

## Keamanan

### Proteksi yang Diterapkan

1. **Timing Attack Prevention**
   - `secureCompare()` menggunakan konstanta-waktu comparison
   - Tidak ada perbedaan waktu antara token yang sama dan tidak

2. **Cookie Session yang Aman**
   - Nama cookie: `__Host-saham_session` (prefix __Host- untuk keamanan tambahan)
   - HttpOnly: Ya (tidak bisa diakses JavaScript)
   - Secure: Ya (hanya HTTPS)
   - SameSite: Lax
   - Max-Age: 12 jam

3. **Token Tidak Bocor**
   - Token dikirim via POST body, bukan query string
   - Bootstrap page menghapus fragment setelah verifikasi: `history.replaceState()`
   - Tidak ada token di log atau respons

4. **Fail-Closed Security**
   - Semua path yang tidak dikenal akan menampilkan bootstrap page
   - Semua API endpoint memerlukan sesi valid
   - Jika KV tidak tersedia, fallback ke static file

5. **Payload Validation**
   - `/api/publish` memvalidasi struktur JSON
   - Setiap candidate harus punya minimal 1 field identitas

---

## Langkah Selanjutnya untuk Deployment

### 1. Buat KV Namespace

Di Cloudflare Dashboard:
1. Workers & Pages -> KV -> Create Namespace
2. Nama: `saham-view-kv`
3. Salin namespace ID

Update `wrangler.jsonc`:
```json
"kv_namespaces": [
  { "binding": "SAHAM_KV", "id": "YOUR_NAMESPACE_ID" }
]
```

### 2. Set Secrets

```bash
# Generate token acak (gunakan openssl rand -hex 32)
npx wrangler secret put ACCESS_LINK_TOKEN
npx wrangler secret put SESSION_SIGNING_SECRET
npx wrangler secret put INGEST_API_SECRET
```

### 3. Build & Deploy

```bash
npm run build
npx wrangler deploy
```

### 4. Verifikasi Deployment

Setelah deploy:
1. Buka `https://saham-view.your-domain.workers.dev` tanpa token
2. Harus menampilkan halaman bootstrap
3. Buka dengan token: `https://saham-view.your-domain.workers.dev/#TOKEN`
4. Harus langsung redirect ke website utama

---

## Catatan untuk OpenCode

Agar OpenCode dapat mengirim data ke endpoint `/api/publish`:

```bash
# Dapatkan INGEST_API_SECRET dari environment
export INGEST_API_SECRET="your-secret-key"

# Kirim data
curl -X POST \
  https://saham-view.your-domain.workers.dev/api/publish \
  -H "Authorization: Bearer $INGEST_API_SECRET" \
  -H "Content-Type: application/json" \
  -d @snapshot.json
```

---

## Tidak Dilakukan ( sesuai requirement)

- ❌ Deployment ke Cloudflare
- ❌ Commit atau push ke GitHub
- ❌ Git init
- ❌ Modifikasi konfigurasi FreeLLMAPI

---

## Risiko yang Perlu Diperhatikan

1. **KV Namespace ID** harus diisi dengan benar di `wrangler.jsonc` sebelum deploy
2. **Secrets** tidak bisa dilihat kembali setelah di-set - simpan dengan aman
3. **Token akses** harus di-generasi dengan keamanan (minimal 32 byte acak)
4. **Frontend bootstrap** menghapus fragment token untuk mencegah kebocoran di browser history