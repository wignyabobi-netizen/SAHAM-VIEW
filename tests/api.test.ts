import assert from 'node:assert/strict';
import test from 'node:test';
import rankingHandler from '../api/ranking.ts';
import rankingDetailHandler from '../api/ranking_detail.ts';
import healthHandler from '../api/health.ts';
import systemStatusHandler from '../api/system_status.ts';
import marketStatusHandler from '../api/market_status.ts';
import streamHandler from '../api/ranking_stream.ts';

interface CapturedResponse {
  status: number;
  body: unknown;
  headers: Record<string, string>;
  ended: boolean;
}

function makeRes(): { res: any; out: CapturedResponse } {
  const out: CapturedResponse = { status: 0, body: undefined, headers: {}, ended: false };
  const res: any = {
    status(code: number) {
      out.status = code;
      return res;
    },
    json(payload: unknown) {
      out.body = payload;
      return res;
    },
    setHeader(name: string, value: string) {
      out.headers[name.toLowerCase()] = value;
    },
    end() {
      out.ended = true;
      return res;
    },
  };
  return { res, out };
}

function makeReq(overrides: Record<string, unknown> = {}): any {
  return {
    method: 'GET',
    headers: {},
    query: {},
    ...overrides,
  };
}

test('API /api/ranking production: 503 UNAVAILABLE jujur + no-store + tanpa seed', async () => {
  const { res, out } = makeRes();
  await rankingHandler(
    makeReq({ headers: { origin: 'https://saham-view-phf6.vercel.app' } }),
    res
  );
  assert.equal(out.status, 503);
  assert.equal(out.headers['cache-control'], 'no-store');
  assert.equal(out.headers['access-control-allow-origin'], 'https://saham-view-phf6.vercel.app');
  const body = out.body as any;
  assert.equal(body.meta.data_status, 'UNAVAILABLE');
  assert.equal(body.meta.coverage.status, 'UNAVAILABLE');
  assert.match(String(body.meta.last_error), /tidak ada sumber/i);
  assert.deepEqual(body.ranking, []);
  assert.deepEqual(body.ranking_by_period, { '1D': [], '1W': [], '1M': [], '1Y': [] });
});

test('API /api/ranking?limit=24&offset=24 dan cursor diteruskan ke coverage', async () => {
  const r1 = makeRes();
  await rankingHandler(makeReq({ query: { limit: '24', offset: '24' } }), r1.res);
  assert.equal(r1.out.status, 503);
  const cov1 = (r1.out.body as any).meta.coverage;
  assert.equal(cov1.offset, 24);
  assert.equal(cov1.limit, 24);

  const r2 = makeRes();
  await rankingHandler(makeReq({ query: { limit: '24', cursor: 'offset:48' } }), r2.res);
  assert.equal(r2.out.status, 503);
  const cov2 = (r2.out.body as any).meta.coverage;
  assert.equal(cov2.offset, 48);

  const r3 = makeRes();
  await rankingHandler(makeReq({ query: { limit: '24', offset: '0' } }), r3.res);
  assert.equal(r3.out.status, 503);
  assert.equal((r3.out.body as any).meta.coverage.offset, 0);
});

test('API /api/ranking parameter invalid: 400 bukan data karangan', async () => {
  for (const query of [{ limit: '0' }, { limit: '41' }, { limit: 'abc' }, { offset: '-1' }, { cursor: 'salah' }]) {
    const { res, out } = makeRes();
    await rankingHandler(makeReq({ query }), res);
    assert.equal(out.status, 400, JSON.stringify(query));
    assert.equal((out.body as any).meta.coverage.error_code, 'INVALID_PAGINATION_PARAMS');
    assert.equal(out.headers['cache-control'], 'no-store');
  }
});

test('API /api/ranking method selain GET ditolak 405', async () => {
  const { res, out } = makeRes();
  await rankingHandler(makeReq({ method: 'POST' }), res);
  assert.equal(out.status, 405);
  assert.equal(out.headers['cache-control'], 'no-store');
});

test('API detail: BBRI valid -> 503 UNAVAILABLE jujur, simbol invalid -> 400', async () => {
  const r1 = makeRes();
  await rankingDetailHandler(makeReq({ query: { symbol: 'bbri' } }), r1.res);
  assert.equal(r1.out.status, 503);
  assert.equal(r1.out.headers['cache-control'], 'no-store');
  const body = r1.out.body as any;
  assert.equal(body.symbol, 'BBRI');
  assert.equal(body.candidate, null);
  assert.equal(body.meta.data_status, 'UNAVAILABLE');

  for (const bad of ['INVALID_SYMBOL', 'A', 'BBRI!', '']) {
    const r2 = makeRes();
    await rankingDetailHandler(makeReq({ query: { symbol: bad } }), r2.res);
    assert.equal(r2.out.status, 400, bad);
    assert.equal((r2.out.body as any).error, 'Simbol tidak valid');
  }
});

test('API status/health/market/stream: kode, isi, no-store, CORS preflight', async () => {
  const h = makeRes();
  healthHandler(makeReq(), h.res);
  assert.equal(h.out.status, 200);
  assert.equal((h.out.body as any).status, 'OK');
  assert.equal((h.out.body as any).data_policy, 'NO_STORE_EPHEMERAL');
  assert.equal(h.out.headers['cache-control'], 'no-store');

  const s = makeRes();
  systemStatusHandler(makeReq(), s.res);
  assert.equal(s.out.status, 200);
  assert.equal((s.out.body as any).mode, 'ON_DEMAND');
  assert.equal((s.out.body as any).data_status, 'UNAVAILABLE');
  assert.equal((s.out.body as any).supervisor_status, 'STANDBY');
  assert.equal(s.out.headers['cache-control'], 'no-store');

  const m = makeRes();
  marketStatusHandler(makeReq(), m.res);
  assert.equal(m.out.status, 200);
  assert.ok(['OPEN', 'CLOSED', 'PRE_OPEN', 'PRE_CLOSE'].includes((m.out.body as any).market_status));
  assert.equal((m.out.body as any).timezone, 'Asia/Jakarta');
  assert.equal(m.out.headers['cache-control'], 'no-store');

  const st = makeRes();
  streamHandler(makeReq(), st.res);
  assert.equal(st.out.status, 410);
  assert.match(String((st.out.body as any).error), /SSE dinonaktifkan/);
  assert.equal(st.out.headers['cache-control'], 'no-store');

  const pre = makeRes();
  await rankingHandler(
    makeReq({ method: 'OPTIONS', headers: { origin: 'https://saham-view-phf6.vercel.app' } }),
    pre.res
  );
  assert.equal(pre.out.status, 204);
  assert.equal(pre.out.ended, true);
  assert.equal(pre.out.headers['access-control-allow-origin'], 'https://saham-view-phf6.vercel.app');
  assert.match(pre.out.headers['access-control-allow-methods'], /GET/);
});

test('CORS: origin tidak dikenal tidak mendapat Access-Control-Allow-Origin', () => {
  const { res, out } = makeRes();
  healthHandler(makeReq({ headers: { origin: 'https://evil.example' } }), res);
  assert.equal(out.status, 200);
  assert.equal(out.headers['access-control-allow-origin'], undefined);
});
