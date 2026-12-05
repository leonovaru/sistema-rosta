const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function isCrossOriginMutation(request) {
  if (!MUTATING_METHODS.has(request.method.toUpperCase())) return false;
  const origin = request.headers.get("Origin");
  const fetchSite = request.headers.get("Sec-Fetch-Site");
  const requestOrigin = new URL(request.url).origin;
  if (origin === "null" || (origin && origin !== requestOrigin)) return true;
  if (fetchSite === "cross-site") return true;
  return false;
}

export async function onRequest({ request, next }) {
  if (isCrossOriginMutation(request)) {
    return new Response(JSON.stringify({ error: "Cross-origin request blocked" }), {
      status: 403,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
    });
  }

  const response = await next();
  const headers = new Headers(response.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "camera=(), microphone=(self), geolocation=()");
  headers.set("Content-Security-Policy", "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
