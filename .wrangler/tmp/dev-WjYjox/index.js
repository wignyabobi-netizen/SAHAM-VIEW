var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });
var __commonJS = (cb, mod) => function __require() {
  return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// .wrangler/tmp/bundle-m6BCAu/checked-fetch.js
var require_checked_fetch = __commonJS({
  ".wrangler/tmp/bundle-m6BCAu/checked-fetch.js"() {
    var urls = /* @__PURE__ */ new Set();
    function checkURL(request, init) {
      const url = request instanceof URL ? request : new URL(
        (typeof request === "string" ? new Request(request, init) : request).url
      );
      if (url.port && url.port !== "443" && url.protocol === "https:") {
        if (!urls.has(url.toString())) {
          urls.add(url.toString());
          console.warn(
            `WARNING: known issue with \`fetch()\` requests to custom HTTPS ports in published Workers:
 - ${url.toString()} - the custom port will be ignored when the Worker is published using the \`wrangler deploy\` command.
`
          );
        }
      }
    }
    __name(checkURL, "checkURL");
    globalThis.fetch = new Proxy(globalThis.fetch, {
      apply(target, thisArg, argArray) {
        const [request, init] = argArray;
        checkURL(request, init);
        return Reflect.apply(target, thisArg, argArray);
      }
    });
  }
});

// .wrangler/tmp/bundle-m6BCAu/strip-cf-connecting-ip-header.js
var require_strip_cf_connecting_ip_header = __commonJS({
  ".wrangler/tmp/bundle-m6BCAu/strip-cf-connecting-ip-header.js"() {
    function stripCfConnectingIPHeader(input, init) {
      const request = new Request(input, init);
      request.headers.delete("CF-Connecting-IP");
      return request;
    }
    __name(stripCfConnectingIPHeader, "stripCfConnectingIPHeader");
    globalThis.fetch = new Proxy(globalThis.fetch, {
      apply(target, thisArg, argArray) {
        return Reflect.apply(target, thisArg, [
          stripCfConnectingIPHeader.apply(null, argArray)
        ]);
      }
    });
  }
});

// .wrangler/tmp/bundle-m6BCAu/middleware-loader.entry.ts
var import_checked_fetch7 = __toESM(require_checked_fetch());
var import_strip_cf_connecting_ip_header7 = __toESM(require_strip_cf_connecting_ip_header());

// wrangler-modules-watch:wrangler:modules-watch
var import_checked_fetch = __toESM(require_checked_fetch());
var import_strip_cf_connecting_ip_header = __toESM(require_strip_cf_connecting_ip_header());

// .wrangler/tmp/bundle-m6BCAu/middleware-insertion-facade.js
var import_checked_fetch5 = __toESM(require_checked_fetch());
var import_strip_cf_connecting_ip_header5 = __toESM(require_strip_cf_connecting_ip_header());

// worker/index.ts
var import_checked_fetch2 = __toESM(require_checked_fetch(), 1);
var import_strip_cf_connecting_ip_header2 = __toESM(require_strip_cf_connecting_ip_header(), 1);
var SESSION_COOKIE_NAME = "__Host-saham_session";
var SESSION_MAX_AGE_MS = 12 * 60 * 60 * 1e3;
function secureCompare(a, b) {
  if (a.length !== b.length) {
    return false;
  }
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
}
__name(secureCompare, "secureCompare");
function parseCookie(cookieHeader) {
  const result = {};
  if (!cookieHeader) {
    return result;
  }
  const cookies = cookieHeader.split(";");
  for (const cookie of cookies) {
    const trimmed = cookie.trim();
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx > 0) {
      const name = trimmed.substring(0, eqIdx);
      const value = trimmed.substring(eqIdx + 1);
      try {
        result[name] = decodeURIComponent(value);
      } catch {
        result[name] = value;
      }
    }
  }
  return result;
}
__name(parseCookie, "parseCookie");
async function verifySignature(payload, signature, secret) {
  try {
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );
    const data = encoder.encode(JSON.stringify(payload));
    const sigBuffer = Uint8Array.from(atob(signature), (c) => c.charCodeAt(0));
    return await crypto.subtle.verify("HMAC", key, sigBuffer, data);
  } catch {
    return false;
  }
}
__name(verifySignature, "verifySignature");
function parseSessionCookie(cookieHeader) {
  if (!cookieHeader) {
    return null;
  }
  const cookies = parseCookie(cookieHeader);
  const sessionValue = cookies[SESSION_COOKIE_NAME];
  if (!sessionValue) {
    return null;
  }
  try {
    const parts = sessionValue.split(".");
    if (parts.length !== 3) {
      return null;
    }
    const payload = JSON.parse(atob(parts[0]));
    const signature = parts[1];
    const nonce = parts[2];
    return { payload, signature, nonce };
  } catch {
    return null;
  }
}
__name(parseSessionCookie, "parseSessionCookie");
async function verifySession(session, secret) {
  const now = Date.now();
  if (session.payload.exp < now) {
    return false;
  }
  return await verifySignature(session.payload, session.signature, secret);
}
__name(verifySession, "verifySession");
async function checkSession(request, env) {
  const cookieHeader = request.headers.get("Cookie");
  const session = parseSessionCookie(cookieHeader);
  if (!session) {
    return false;
  }
  return await verifySession(session, env.SESSION_SIGNING_SECRET);
}
__name(checkSession, "checkSession");
async function loadRankingsData() {
  try {
    const rankingsText = ASSETS.get("/rankings.json")?.text();
    if (rankingsText) {
      return JSON.parse(rankingsText);
    }
    return [];
  } catch {
    return [];
  }
}
__name(loadRankingsData, "loadRankingsData");
function generateBootstrapPage() {
  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Referrer-Policy" content="no-referrer">
  <title>SAHAM-VIEW - Akses Dibutuhkan</title>
  <style>
    body {
      margin: 0;
      padding: 0;
      font-family: 'Geist', sans-serif;
      background: #000;
      color: #F4F4F5;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
    }
    .container {
      text-align: center;
      padding: 2rem;
    }
    h1 { color: #FF6B00; margin-bottom: 1rem; }
    p { color: #9CA3AF; max-width: 400px; margin: 0 auto; }
  </style>
</head>
<body>
  <div class="container">
    <h1>SAHAM-VIEW</h1>
    <p>Akses diterima melalui link rahasia.</p>
    <script>
      (function() {
        var hash = window.location.hash.substring(1);
        if (!hash) {
          document.title = 'SAHAM-VIEW - Akses Ditolak';
          document.querySelector('p').textContent = 'Link akses tidak ditemukan.';
          return;
        }
        window.history.replaceState('', document.title, window.location.pathname + window.location.search);
        fetch('/__auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: hash })
        }).then(function(r) {
          if (r.ok) {
            window.location.reload();
          } else {
            document.querySelector('p').textContent = 'Link akses tidak valid atau telah kedaluwarsa.';
          }
        }).catch(function() {
          document.querySelector('p').textContent = 'Gagal memverifikasi akses.';
        });
      })();
    <\/script>
  </div>
</body>
</html>`;
}
__name(generateBootstrapPage, "generateBootstrapPage");
async function handleAuth(request, env) {
  if (request.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }
  const origin = request.headers.get("Origin");
  const referer = request.headers.get("Referer");
  const url = new URL(request.url);
  const expectedOrigin = url.origin;
  if (origin && origin !== expectedOrigin) {
    if (referer && !referer.startsWith(expectedOrigin)) {
      return new Response("Forbidden", { status: 403 });
    }
  }
  let token;
  try {
    const body = await request.json();
    token = body.token ?? "";
  } catch {
    return new Response("Invalid request body", { status: 400 });
  }
  if (!token || typeof token !== "string") {
    return new Response("Invalid token", { status: 400 });
  }
  const expectedToken = env.ACCESS_LINK_TOKEN;
  if (!expectedToken || !secureCompare(token, expectedToken)) {
    return new Response("Authentication failed", { status: 401 });
  }
  const now = Date.now();
  const payload = {
    exp: now + SESSION_MAX_AGE_MS,
    iat: now,
    nonce: crypto.getRandomValues(new Uint8Array(16)).join("")
  };
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(env.SESSION_SIGNING_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const data = encoder.encode(JSON.stringify(payload));
  const signature = await crypto.subtle.sign("HMAC", key, data);
  const signatureB64 = btoa(String.fromCharCode(...new Uint8Array(signature)));
  const cookieValue = `${btoa(JSON.stringify(payload))}.${signatureB64}`;
  const headers = new Headers();
  headers.set("Location", "/");
  headers.set(
    "Set-Cookie",
    `${SESSION_COOKIE_NAME}=${cookieValue}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_MAX_AGE_MS}`
  );
  return new Response(null, { status: 302, headers });
}
__name(handleAuth, "handleAuth");
async function handleLogout() {
  const headers = new Headers();
  headers.set("Location", "/");
  headers.set(
    "Set-Cookie",
    `${SESSION_COOKIE_NAME}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`
  );
  return new Response(null, { status: 302, headers });
}
__name(handleLogout, "handleLogout");
function getMarketStatus() {
  const now = /* @__PURE__ */ new Date();
  const wib = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Jakarta" }));
  const day = wib.getDay();
  const hour = wib.getHours();
  const minute = wib.getMinutes();
  const isWeekend = day === 0 || day === 6;
  const isMarketHours = (hour > 9 || hour === 9 && minute >= 0) && (hour < 16 || hour === 15 && minute < 30);
  const isOpen = !isWeekend && isMarketHours;
  return {
    status: isOpen ? "OPEN" : "CLOSED",
    timestamp: wib.toISOString(),
    is_historical: !isOpen
  };
}
__name(getMarketStatus, "getMarketStatus");
async function getRankingResponse(rankings) {
  const wib = new Date((/* @__PURE__ */ new Date()).toLocaleString("en-US", { timeZone: "Asia/Jakarta" })).toISOString();
  return new Response(JSON.stringify({
    ranking: rankings,
    meta: {
      status: "STOPPED",
      market: getMarketStatus().status,
      data: "HISTORICAL",
      timestamp: wib,
      activeCandidates: rankings.length
    }
  }), {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "private, no-store"
    }
  });
}
__name(getRankingResponse, "getRankingResponse");
async function getSystemStatus() {
  const wib = new Date((/* @__PURE__ */ new Date()).toLocaleString("en-US", { timeZone: "Asia/Jakarta" })).toISOString();
  return new Response(JSON.stringify({
    status: "STOPPED",
    data_source_status: "DATABASE",
    last_update: wib
  }), {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "private, no-store"
    }
  });
}
__name(getSystemStatus, "getSystemStatus");
async function getMarketStatusResponse() {
  return new Response(JSON.stringify(getMarketStatus()), {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "private, no-store"
    }
  });
}
__name(getMarketStatusResponse, "getMarketStatusResponse");
async function getHealthResponse() {
  return new Response(JSON.stringify({ status: "ok" }), {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "private, no-store"
    }
  });
}
__name(getHealthResponse, "getHealthResponse");
async function getRankingStreamResponse(rankings) {
  const wib = new Date((/* @__PURE__ */ new Date()).toLocaleString("en-US", { timeZone: "Asia/Jakarta" })).toISOString();
  const data = JSON.stringify({
    ranking: rankings,
    meta: {
      status: "STOPPED",
      market: getMarketStatus().status,
      data: "HISTORICAL",
      timestamp: wib,
      activeCandidates: rankings.length
    }
  });
  return new Response(`data:${data}

`, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      "Connection": "keep-alive"
    }
  });
}
__name(getRankingStreamResponse, "getRankingStreamResponse");
function requiresAuth(path) {
  const publicPaths = ["/__auth", "/__logout", "/health"];
  for (const publicPath of publicPaths) {
    if (path.startsWith(publicPath)) {
      return false;
    }
  }
  const protectedPaths = [
    "/index.html",
    "/rankings.json",
    "/assets",
    "/src"
  ];
  if (path === "/" || path.startsWith("/index.html") || path.startsWith("/rankings.json") || path.startsWith("/assets") || path.startsWith("/src")) {
    return true;
  }
  return false;
}
__name(requiresAuth, "requiresAuth");
function isApiEndpoint(path) {
  const apiPaths = [
    "/api/ranking",
    "/api/rankings",
    "/api/system/status",
    "/api/market/status",
    "/api/ranking/stream",
    "/api/ranking/"
  ];
  for (const apiPath of apiPaths) {
    if (path === apiPath || path.startsWith(apiPath)) {
      return true;
    }
  }
  return false;
}
__name(isApiEndpoint, "isApiEndpoint");
var worker_default = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (path === "/__auth") {
      return handleAuth(request, env);
    }
    if (path === "/__logout") {
      return handleLogout();
    }
    if (path === "/health") {
      return getHealthResponse();
    }
    if (isApiEndpoint(path)) {
      const hasValidSession = await checkSession(request, env);
      if (!hasValidSession) {
        return new Response("Unauthorized", { status: 401, headers: { "Content-Type": "application/json" } });
      }
      const rankings = await loadRankingsData();
      if (path.startsWith("/api/ranking/")) {
        const symbol = path.split("/").pop();
        const symbolData = rankings.find((r) => r.symbol === symbol || r.ticker === symbol);
        if (!symbolData) {
          return new Response(JSON.stringify({ error: "Symbol not found" }), { status: 404 });
        }
        return new Response(JSON.stringify(symbolData), {
          headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store" }
        });
      }
      if (path === "/api/ranking" || path === "/api/rankings") {
        return getRankingResponse(rankings);
      }
      if (path === "/api/system/status") {
        return getSystemStatus();
      }
      if (path === "/api/market/status") {
        return getMarketStatusResponse();
      }
      if (path === "/api/ranking/stream") {
        return getRankingStreamResponse(rankings);
      }
    }
    if (requiresAuth(path)) {
      const hasValidSession = await checkSession(request, env);
      if (!hasValidSession) {
        return new Response(generateBootstrapPage(), {
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "private, no-store",
            "Referrer-Policy": "no-referrer"
          }
        });
      }
    }
    const asset = ASSETS.get(request);
    if (asset) {
      return asset;
    }
    if (path !== "/" && path !== "/index.html") {
      const indexAsset = ASSETS.get(new Request(new URL("/index.html", request.url), request));
      if (indexAsset) {
        return indexAsset;
      }
    }
    return new Response("Not Found", { status: 404 });
  }
};

// node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var import_checked_fetch3 = __toESM(require_checked_fetch());
var import_strip_cf_connecting_ip_header3 = __toESM(require_strip_cf_connecting_ip_header());
var drainBody = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;

// node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
var import_checked_fetch4 = __toESM(require_checked_fetch());
var import_strip_cf_connecting_ip_header4 = __toESM(require_strip_cf_connecting_ip_header());
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError(e);
    return Response.json(error, {
      status: 500,
      headers: { "MF-Experimental-Error-Stack": "true" }
    });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;

// .wrangler/tmp/bundle-m6BCAu/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = worker_default;

// node_modules/wrangler/templates/middleware/common.ts
var import_checked_fetch6 = __toESM(require_checked_fetch());
var import_strip_cf_connecting_ip_header6 = __toESM(require_strip_cf_connecting_ip_header());
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");

// .wrangler/tmp/bundle-m6BCAu/middleware-loader.entry.ts
var __Facade_ScheduledController__ = class {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof __Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
__name(__Facade_ScheduledController__, "__Facade_ScheduledController__");
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = (request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    };
    #dispatcher = (type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    };
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;
export {
  __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default as default
};
//# sourceMappingURL=index.js.map
