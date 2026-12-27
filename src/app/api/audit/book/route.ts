import { recordAuditBookClick } from "@/lib/audit";

import { corsHeaders, isAllowedOrigin } from "../cors";

export function OPTIONS(request: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

/** Clic sur « Book a call » depuis un résultat d'audit. */
export async function POST(request: Request) {
  const headers = corsHeaders(request);
  if (!isAllowedOrigin(request)) return new Response(null, { status: 403, headers });
  const id = (await request.text()).trim();
  await recordAuditBookClick(id);
  return new Response(null, { status: 204, headers });
}
