/** L'outil d'audit est affiché sur le site vitrine : seules ses origines peuvent appeler ces routes. */
const ALLOWED = new Set([
  "https://www.centuriegrowth.com",
  "https://centuriegrowth.com",
  ...(process.env.NODE_ENV === "production" ? [] : ["http://localhost:4321"]),
]);

export function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get("origin") ?? "";
  if (!ALLOWED.has(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

export const isAllowedOrigin = (request: Request) => ALLOWED.has(request.headers.get("origin") ?? "");
