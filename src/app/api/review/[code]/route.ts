import { recordReviewBookClick, recordReviewView } from "@/lib/reviews";

/** Signal envoyé par la page /review/{code} : lecture réelle (« view ») ou clic sur la prise de rendez-vous (« book »). */
export async function POST(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const event = await request.text();
  if (event === "view") await recordReviewView(code);
  else if (event === "book") await recordReviewBookClick(code);
  return new Response(null, { status: 204 });
}
