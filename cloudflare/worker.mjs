// Keep SQLite, ffmpeg and provider credentials on the existing Aaj service.
const API_ORIGIN = "https://arm.kingfisher-typhon.ts.net";
const NAVIGATION = new Set(["/", "/index.html", "/landing", "/landing.html"]);
const API_HEADERS = [
  "accept", "content-type", "x-device-id", "x-sarvam-api-key",
  "x-aaj-call-token", "x-aaj-webhook-secret",
];
const POLICY = [
  "default-src 'self'",
  "style-src 'self' https://fonts.googleapis.com 'unsafe-inline'",
  "font-src 'self' https://fonts.gstatic.com", "img-src 'self' data: blob:",
  "media-src 'self' data: blob:", "connect-src 'self'", "object-src 'none'",
  "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'",
].join("; ");

async function proxy(request, url) {
  const headers = new Headers();
  for (const name of API_HEADERS) {
    if (request.headers.has(name)) headers.set(name, request.headers.get(name));
  }
  const ip = request.headers.get("cf-connecting-ip");
  if (ip) headers.set("x-forwarded-for", ip);

  try {
    const upstream = await fetch(API_ORIGIN + url.pathname + url.search, {
      method: request.method,
      headers,
      body: request.body,
      redirect: "manual",
      cache: "no-store",
    });
    // Never redirect a diary request or its credentials to a different host.
    if (upstream.status < 300 || upstream.status >= 400) {
      const response = new Response(upstream.body, upstream);
      response.headers.set("cache-control", "no-store");
      response.headers.delete("set-cookie");
      return response;
    }
  } catch {
    // Leave retry decisions to the app's offline queue.
  }
  return Response.json({ detail: "Diary service unavailable. Please try again." }, {
    status: 502, headers: { "cache-control": "no-store" },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.protocol === "http:") {
      url.protocol = "https:";
      return Response.redirect(url, 308);
    }
    const path = url.pathname;
    if (path === "/health" || path === "/api" || path.startsWith("/api/")) {
      return proxy(request, url);
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
    }
    if (NAVIGATION.has(path)) url.pathname = "/index.html";
    const asset = await env.ASSETS.fetch(new Request(url, { method: request.method }));
    const response = new Response(asset.body, asset);
    // Cloudflare uses the response nonce for its inline browser check.
    // Keep the app's script policy restricted to same-origin code otherwise.
    const nonce = NAVIGATION.has(path)
      ? " 'nonce-" + btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))) + "'"
      : "";
    response.headers.set("content-security-policy", POLICY + "; script-src 'self'" + nonce);
    response.headers.set("permissions-policy", "camera=(self), geolocation=(), microphone=(self)");
    response.headers.set("x-frame-options", "DENY");
    response.headers.set("x-content-type-options", "nosniff");
    response.headers.set("referrer-policy", "strict-origin-when-cross-origin");
    response.headers.set("cache-control", NAVIGATION.has(path) ? "private, no-cache" : "no-cache");
    return response;
  },
};
