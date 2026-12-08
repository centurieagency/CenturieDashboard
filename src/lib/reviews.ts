import "server-only";

import { readFile } from "node:fs/promises";

import { eq, sql } from "drizzle-orm";
import { cache } from "react";

import { db } from "@/db";
import { prospectReviews, type ProspectReviewData } from "@/db/schema";

/** Codes générés par marketing/outreach/build.mjs : 10 caractères sans ambiguïté (pas de 0/O, 1/l/I). */
const CODE = /^[a-hj-km-np-z2-9]{10}$/;

/**
 * En local seulement, tant que la table n'existe pas encore en base : lecture du fichier généré par
 * marketing/outreach/build.mjs, pour pouvoir relire les pages avant toute mise en ligne.
 */
async function localPreview(code: string): Promise<ProspectReviewData | null> {
  if (process.env.NODE_ENV === "production") return null;
  try {
    const all = JSON.parse(await readFile("marketing/outreach/reviews.json", "utf8")) as Record<string, ProspectReviewData>;
    return all[code] ?? null;
  } catch {
    return null;
  }
}

const isMissingTable = (e: unknown) => (e as { code?: string; cause?: { code?: string } })?.cause?.code === "42P01" || (e as { code?: string })?.code === "42P01";

export const getReview = cache(async (code: string): Promise<ProspectReviewData | null> => {
  if (!CODE.test(code)) return null;
  try {
    const [row] = await db.select({ data: prospectReviews.data }).from(prospectReviews).where(eq(prospectReviews.code, code)).limit(1);
    return row?.data ?? (await localPreview(code));
  } catch (e) {
    if (isMissingTable(e)) return localPreview(code);
    throw e;
  }
});

/** Lecture réelle de la page (signal envoyé par le navigateur après quelques secondes à l'écran). */
export async function recordReviewView(code: string) {
  if (!CODE.test(code)) return;
  await db
    .update(prospectReviews)
    .set({
      viewCount: sql`${prospectReviews.viewCount} + 1`,
      firstViewedAt: sql`coalesce(${prospectReviews.firstViewedAt}, now())`,
      lastViewedAt: sql`now()`,
    })
    .where(eq(prospectReviews.code, code))
    .catch((e) => {
      if (!isMissingTable(e)) throw e;
    });
}

export async function recordReviewBookClick(code: string) {
  if (!CODE.test(code)) return;
  await db
    .update(prospectReviews)
    .set({ bookClickedAt: sql`coalesce(${prospectReviews.bookClickedAt}, now())` })
    .where(eq(prospectReviews.code, code))
    .catch((e) => {
      if (!isMissingTable(e)) throw e;
    });
}

export type ReviewActivity = {
  code: string;
  data: ProspectReviewData;
  viewCount: number;
  firstViewedAt: Date | null;
  lastViewedAt: Date | null;
  bookClickedAt: Date | null;
};

/** Admin : pages review déjà lues (prospects chauds), les plus récentes d'abord, et le total envoyé. */
export async function listReviewActivity(): Promise<{ ready: boolean; total: number; viewed: ReviewActivity[] }> {
  try {
    const [count] = await db.select({ total: sql<number>`count(*)::int` }).from(prospectReviews);
    const total = count?.total ?? 0;
    const viewed = await db
      .select({
        code: prospectReviews.code,
        data: prospectReviews.data,
        viewCount: prospectReviews.viewCount,
        firstViewedAt: prospectReviews.firstViewedAt,
        lastViewedAt: prospectReviews.lastViewedAt,
        bookClickedAt: prospectReviews.bookClickedAt,
      })
      .from(prospectReviews)
      .where(sql`${prospectReviews.viewCount} > 0 or ${prospectReviews.bookClickedAt} is not null`)
      .orderBy(sql`${prospectReviews.lastViewedAt} desc nulls last`)
      .limit(300);
    return { ready: true, total, viewed };
  } catch (e) {
    if (isMissingTable(e)) return { ready: false, total: 0, viewed: [] };
    throw e;
  }
}
