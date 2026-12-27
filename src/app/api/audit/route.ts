import {
  AuditError,
  cachedResult,
  freshAuditsToday,
  hashIp,
  ipUsage,
  isValidUsername,
  LIMITS,
  normalizeUsername,
  recordAudit,
  runAudit,
} from "@/lib/audit";

import { corsHeaders, isAllowedOrigin } from "./cors";

export const maxDuration = 45;

const clientIp = (request: Request) =>
  request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";

/** En local uniquement, tant que la migration n'est pas appliquée : l'audit marche sans cache ni limite. */
const devWithoutTable = (e: unknown) =>
  process.env.NODE_ENV !== "production" &&
  ((e as { code?: string })?.code === "42P01" || (e as { cause?: { code?: string } })?.cause?.code === "42P01");

export function OPTIONS(request: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

/** Audit Instagram gratuit, appelé par www.centuriegrowth.com/free-instagram-audit. */
export async function POST(request: Request) {
  const headers = corsHeaders(request);
  const reply = (status: number, body: unknown) => Response.json(body, { status, headers });
  if (!isAllowedOrigin(request)) return reply(403, { error: "forbidden" });

  const body = (await request.json().catch(() => null)) as { username?: unknown; website?: unknown } | null;
  // Champ piège invisible : un humain ne le remplit jamais.
  if (!body || typeof body.username !== "string" || (typeof body.website === "string" && body.website !== "")) {
    return reply(400, { error: "invalid", message: "Enter an Instagram username." });
  }
  const username = normalizeUsername(body.username);
  if (!isValidUsername(username)) return reply(400, { error: "invalid", message: "That doesn't look like an Instagram username." });

  const ipHash = hashIp(clientIp(request));
  let usage;
  try {
    usage = await ipUsage(ipHash);
  } catch (e) {
    if (!devWithoutTable(e)) throw e;
    const result = await runAudit(username).catch((err: unknown) => err);
    if (result instanceof AuditError) return reply(result.code === "not_found" ? 404 : 422, { error: result.code, message: result.message });
    if (result instanceof Error) throw result;
    return reply(200, { id: null, result });
  }
  if (usage.hour >= LIMITS.perIpHour || usage.day >= LIMITS.perIpDay) {
    return reply(429, { error: "rate_limited", message: "You've run a lot of audits. Please try again a bit later." });
  }

  const cached = await cachedResult(username);
  if (cached) {
    const id = await recordAudit({ username, ipHash, result: cached, cached: true });
    return reply(200, { id, result: cached });
  }

  if ((await freshAuditsToday()) >= LIMITS.freshPerDay) {
    return reply(503, { error: "busy", message: "The audit tool is very busy today. Please try again tomorrow, or book a free call." });
  }

  try {
    const result = await runAudit(username);
    const id = await recordAudit({ username, ipHash, result, cached: false });
    return reply(200, { id, result });
  } catch (error) {
    await recordAudit({ username, ipHash, result: null, cached: false });
    if (error instanceof AuditError && error.code === "not_found") return reply(404, { error: "not_found", message: error.message });
    if (error instanceof AuditError && error.code === "private") return reply(422, { error: "private", message: error.message });
    console.error("audit failed", username, error);
    return reply(502, { error: "unavailable", message: "We couldn't reach Instagram right now. Please try again in a minute." });
  }
}
