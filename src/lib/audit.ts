import "server-only";

import { createHash } from "node:crypto";

import { and, count, desc, eq, gte, isNotNull, sql } from "drizzle-orm";
import { after } from "next/server";

import { db } from "@/db";
import { instagramAudits } from "@/db/schema";
import { env } from "@/lib/env";

/**
 * Audit Instagram gratuit du site vitrine : lit le profil public et les 12 dernières publications,
 * note le compte sur 100 selon des critères simples et vérifiables, et propose des comptes similaires.
 * Aucun chiffre inventé : chaque point de la note correspond à une donnée lue sur le profil.
 */

const BASE_URL = "https://api.centuriegrowth.com";
const USERNAME = /^[a-z0-9._]{1,30}$/;

export const normalizeUsername = (raw: string) =>
  raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/(www\.)?instagram\.com\//, "")
    .replace(/^@/, "")
    .replace(/[/?#].*$/, "");

export const isValidUsername = (u: string) => USERNAME.test(u) && !u.startsWith(".") && !u.endsWith(".");

// ---------------------------------------------------------------- types du résultat

export type CheckStatus = "good" | "ok" | "fix";
export type AuditCheck = { id: string; label: string; status: CheckStatus; points: number; max: number; detail: string; tip?: string };
export type AuditSection = { id: string; title: string; points: number; max: number; checks: AuditCheck[] };
export type SimilarAccount = { username: string; fullName: string | null; category: string | null };

export type AuditResult = {
  username: string;
  fullName: string | null;
  biography: string | null;
  category: string | null;
  followers: number;
  following: number;
  posts: number;
  isVerified: boolean;
  score: number;
  verdict: string;
  sections: AuditSection[];
  stats: {
    postsLast30: number | null;
    daysSinceLastPost: number | null;
    engagementRate: number | null;
    avgReelViews: number | null;
    reelShare: number | null;
    analyzedPosts: number;
  };
  similar: SimilarAccount[];
  checkedAt: string;
};

export class AuditError extends Error {
  constructor(
    readonly code: "not_found" | "private" | "unavailable",
    message: string,
  ) {
    super(message);
  }
}

// ---------------------------------------------------------------- lecture Instagram

type RawUser = {
  pk?: number | string;
  username?: string;
  full_name?: string | null;
  biography?: string | null;
  external_url?: string | null;
  bio_links?: unknown[] | null;
  category?: string | null;
  category_name?: string | null;
  account_type?: number | null;
  is_business?: boolean | null;
  is_private?: boolean | null;
  is_verified?: boolean | null;
  follower_count?: number | null;
  following_count?: number | null;
  media_count?: number | null;
  public_email?: string | null;
  contact_phone_number?: string | null;
  public_phone_number?: string | null;
  address_street?: string | null;
  city_name?: string | null;
  has_anonymous_profile_picture?: boolean | null;
};

type RawMedia = {
  taken_at?: number;
  media_type?: number;
  product_type?: string;
  like_count?: number | null;
  comment_count?: number | null;
  play_count?: number | null;
  ig_play_count?: number | null;
  like_and_view_counts_disabled?: boolean | null;
  timeline_pinned_user_ids?: unknown[] | null;
};

async function api<T>(path: string, timeoutMs: number): Promise<T> {
  const res = await fetch(BASE_URL + path, {
    headers: { Authorization: `Bearer ${env.CENTURIE_API_TOKEN}` },
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  if (res.status === 404) throw new AuditError("not_found", "We couldn't find this Instagram account.");
  if (!res.ok) throw new AuditError("unavailable", `Instagram lookup failed (${res.status})`);
  return (await res.json()) as T;
}

async function fetchUser(username: string): Promise<RawUser> {
  // Rapide (~0,5 s) ; le profil complet du proxy en repli si la réponse est vide (certains gros comptes).
  const quick = await api<RawUser>(`/instagram/user/by/username?username=${encodeURIComponent(username)}`, 8000);
  if (quick?.username) return quick;
  const full = await api<{ user?: RawUser } & RawUser>(`/HR/v2/user/by/username?username=${encodeURIComponent(username)}`, 10000);
  const u = full.user ?? full;
  if (!u?.username) throw new AuditError("not_found", "We couldn't find this Instagram account.");
  return u;
}

async function fetchMedias(pk: string): Promise<RawMedia[]> {
  const data = await api<{ response?: { items?: RawMedia[] } }>(`/HR/v2/user/medias?user_id=${encodeURIComponent(pk)}`, 12000);
  return data.response?.items ?? [];
}

async function fetchSimilar(pk: string, self: string): Promise<SimilarAccount[]> {
  try {
    const data = await api<{ items?: { user?: { username?: string; full_name?: string | null; category?: string | null; is_private?: boolean } }[] }>(
      `/instagram/smart_targets_business?user_id=${encodeURIComponent(pk)}`,
      9000,
    );
    return (data.items ?? [])
      .map((i) => i.user)
      .filter((u): u is NonNullable<typeof u> & { username: string } => !!u?.username && !u.is_private && u.username !== self)
      .slice(0, 6)
      .map((u) => ({ username: u.username, fullName: u.full_name || null, category: u.category || null }));
  } catch {
    return []; // Instagram ne répond pas toujours à cette demande : l'audit reste valable sans.
  }
}

// ---------------------------------------------------------------- notation

const STATES =
  /\b(AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC)\b|Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming|📍/;
const CTA = /\b(book|booking|appointments?|reserve|reservations?|order|shop|call|text|dm|visit|walk-?ins?|schedule|link below|tap|click|sign up|join|get your|free consult)\b|👇|⬇️|🔗/i;

const pct = (n: number) => `${(n * 100).toFixed(n < 0.1 ? 1 : 0)}%`;
/** Taux d'engagement : souvent sous 1 %, donc deux décimales. */
const pctEng = (n: number) => `${(n * 100).toFixed(n < 0.01 ? 2 : 1)}%`;
const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const fmt = (n: number) => new Intl.NumberFormat("en-US").format(Math.round(n));

function check(id: string, label: string, max: number, points: number, detail: string, tip?: string): AuditCheck {
  const status: CheckStatus = points >= max ? "good" : points > 0 ? "ok" : "fix";
  return { id, label, max, points, status, detail, ...(status !== "good" && tip ? { tip } : {}) };
}

/**
 * Seuils d'engagement par taille, tirés de notre étude de 1 148 comptes locaux US (marketing/study/bands.mjs) :
 * ok = quart le plus bas, mid = médiane, good = quart le plus haut. Mêmes valeurs que assets/tools.js sur le site.
 */
function engagementBands(followers: number) {
  if (followers < 1_000) return { ok: 0.0045, mid: 0.011, good: 0.022 };
  if (followers < 5_000) return { ok: 0.002, mid: 0.005, good: 0.011 };
  if (followers < 20_000) return { ok: 0.001, mid: 0.002, good: 0.0035 };
  return { ok: 0.0007, mid: 0.0014, good: 0.0025 };
}

export function scoreAccount(u: RawUser, medias: RawMedia[], similar: SimilarAccount[], now = Date.now()): AuditResult {
  const followers = u.follower_count ?? 0;
  const following = u.following_count ?? 0;
  const posts = u.media_count ?? 0;
  const bio = (u.biography ?? "").trim();
  const hasLink = !!u.external_url || (Array.isArray(u.bio_links) && u.bio_links.length > 0);
  const category = u.category || u.category_name || null;
  const isPro = u.is_business === true || u.account_type === 2 || u.account_type === 3;
  const hasContact = !!(u.public_email || u.contact_phone_number || u.public_phone_number || u.address_street);
  const hasLocation = !!(u.address_street || u.city_name) || STATES.test(bio) || STATES.test(u.full_name ?? "");

  // ---- Profil (35)
  const profile: AuditCheck[] = [
    check("bio", "Clear bio", 7, bio.length >= 60 ? 7 : bio.length >= 25 ? 4 : 0,
      bio ? `Your bio is ${bio.length} characters long.` : "Your bio is empty.",
      "In two short lines, say what you do, who it's for and where. That's what people check before they follow."),
    check("cta", "Call to action", 5, CTA.test(bio) ? 5 : 0,
      CTA.test(bio) ? "Your bio tells people what to do next." : "Your bio doesn't tell visitors what to do next.",
      "End your bio with one clear next step: \"Book below\", \"Walk-ins welcome\", \"DM to order\"."),
    check("link", "Link in bio", 7, hasLink ? 7 : 0,
      hasLink ? "You have a link in your bio." : "There's no link in your bio.",
      "Add a direct link to book, order or contact you. Every visitor who wants to buy needs a way to do it."),
    check("location", "Location visible", 6, hasLocation ? 6 : 0,
      hasLocation ? "Visitors can tell where you are." : "We couldn't see your city or address on the profile.",
      "Add your city to your bio or name, or show your address. Local customers want to know you're nearby."),
    check("pro", "Professional account", 5, isPro ? 5 : 0,
      isPro ? "You're using a business or creator account." : "This looks like a personal account.",
      "Switch to a free professional account to get insights, contact buttons and a category."),
    check("contact", "Contact options", 5, hasContact ? 5 : 0,
      hasContact ? "People can contact you straight from your profile." : "No email, phone or address button is visible.",
      "Turn on the email, call or directions buttons in your profile settings."),
  ];

  // ---- Publications
  const sorted = medias
    .filter((m) => typeof m.taken_at === "number")
    .sort((a, b) => (b.taken_at ?? 0) - (a.taken_at ?? 0));
  const recent = sorted.filter((m) => !(m.timeline_pinned_user_ids && m.timeline_pinned_user_ids.length)).slice(0, 12);
  const day = 86_400_000;
  const last = sorted[0]?.taken_at ? sorted[0].taken_at * 1000 : null;
  const daysSinceLastPost = last ? Math.max(0, Math.floor((now - last) / day)) : null;
  const postsLast30 = sorted.length ? sorted.filter((m) => (m.taken_at ?? 0) * 1000 >= now - 30 * day).length : posts === 0 ? 0 : null;

  // ---- Activité (25)
  const recency = daysSinceLastPost === null ? 0 : daysSinceLastPost <= 7 ? 12 : daysSinceLastPost <= 14 ? 8 : daysSinceLastPost <= 30 ? 4 : 0;
  const freq = postsLast30 === null ? 0 : postsLast30 >= 8 ? 13 : postsLast30 >= 4 ? 9 : postsLast30 >= 1 ? 4 : 0;
  const activity: AuditCheck[] = [
    check("recency", "Recent posting", 12, recency,
      daysSinceLastPost === null ? "We couldn't read your recent posts." : daysSinceLastPost === 0 ? "You posted today." : `Your last post was ${daysSinceLastPost} day${daysSinceLastPost === 1 ? "" : "s"} ago.`,
      "A profile whose last post is weeks old looks closed. Post at least once a week."),
    check("frequency", "Posting frequency", 13, freq,
      postsLast30 === null ? "We couldn't count your recent posts." : `${postsLast30} post${postsLast30 === 1 ? "" : "s"} in the last 30 days${postsLast30 >= 12 ? "+" : ""}.`,
      "Aim for 2 to 3 posts a week, plus stories in between. Consistency beats volume."),
  ];

  // ---- Engagement (25)
  const visibleLikes = recent.filter((m) => !m.like_and_view_counts_disabled);
  const engSample = visibleLikes.length >= 3 ? visibleLikes : [];
  const engagementRate =
    followers > 0 && engSample.length
      ? median(engSample.map((m) => (m.like_count ?? 0) + (m.comment_count ?? 0))) / followers
      : null;
  const bands = engagementBands(followers);
  const likesHidden = recent.length >= 3 && !engSample.length;
  const engPoints = engagementRate === null ? (likesHidden ? 8 : 0) : engagementRate >= bands.good ? 15 : engagementRate >= bands.ok ? 8 : 3;
  const reels = recent.filter((m) => m.media_type === 2 || m.product_type === "clips");
  const reelShare = recent.length ? reels.length / recent.length : null;
  const reelViews = reels.map((m) => m.play_count ?? m.ig_play_count ?? 0).filter((v) => v > 0);
  const avgReelViews = reelViews.length ? reelViews.reduce((a, b) => a + b, 0) / reelViews.length : null;
  const reach = avgReelViews !== null && followers > 0 ? avgReelViews / followers : null;

  const engagement: AuditCheck[] = [
    check("engagement", "Engagement rate", 15, engPoints,
      engagementRate === null
        ? recent.length && !engSample.length
          ? "Like counts are hidden on most of your posts, so we couldn't measure it. We gave this a neutral score."
          : "Not enough recent posts to measure it."
        : `A typical post gets likes and comments from ${pctEng(engagementRate)} of your followers. For local businesses your size, ${pctEng(bands.mid)} is typical and ${pctEng(bands.good)}+ is strong.`,
      "Reply to every comment, ask a question in your captions and post when your audience is online."),
    check("reels", "Reels", 5, reelShare === null ? 0 : reels.length >= 4 ? 5 : reels.length >= 2 ? 3 : 0,
      reelShare === null ? "No recent posts to check." : `${reels.length} of your last ${recent.length} posts are reels.`,
      "Reels are shown to people who don't follow you yet. Make at least one in three posts a short reel."),
    check("reach", "Reel reach", 5, reach === null ? 0 : reach >= 0.3 ? 5 : reach >= 0.1 ? 3 : 1,
      reach === null || avgReelViews === null
        ? "No recent reel views to measure."
        : `Your reels get ${fmt(avgReelViews)} views on average, about ${pct(reach)} of your follower count.`,
      "Hook viewers in the first second, keep reels short and add on-screen text."),
  ];

  // ---- Audience (15)
  const ratio = followers > 0 ? following / followers : following > 0 ? 99 : 0;
  const audience: AuditCheck[] = [
    check("ratio", "Followers vs following", 5, ratio <= 1 ? 5 : ratio <= 2 ? 3 : 0,
      `You follow ${fmt(following)} accounts and ${fmt(followers)} follow you.`,
      "Following far more accounts than follow you can look like follow-for-follow. Unfollow inactive accounts gradually."),
    check("grid", "Established grid", 5, posts >= 30 ? 5 : posts >= 9 ? 3 : 0,
      `${fmt(posts)} posts on your profile.`,
      "New visitors scroll your grid before following. Aim for at least 9 to 12 strong posts that show your work."),
    check("photo", "Profile picture", 5, u.has_anonymous_profile_picture ? 0 : 5,
      u.has_anonymous_profile_picture ? "You don't have a profile picture." : "You have a profile picture.",
      "Use your logo or a clear photo that works at a tiny size."),
  ];

  const sections: AuditSection[] = [
    { id: "profile", title: "Profile", checks: profile },
    { id: "activity", title: "Activity", checks: activity },
    { id: "engagement", title: "Engagement", checks: engagement },
    { id: "audience", title: "Audience", checks: audience },
  ].map((s) => ({ ...s, points: s.checks.reduce((a, c) => a + c.points, 0), max: s.checks.reduce((a, c) => a + c.max, 0) }));

  const score = Math.round(sections.reduce((a, s) => a + s.points, 0));
  const verdict =
    score >= 80
      ? "Strong account. You're ready to reach more of the right people."
      : score >= 60
        ? "Good foundation, with a few quick fixes that will make new visitors follow."
        : score >= 40
          ? "Needs work. Fix the basics below before trying to grow."
          : "Your profile is losing visitors. Start with the red items below.";

  return {
    username: (u.username ?? "").toLowerCase(),
    fullName: u.full_name || null,
    biography: bio || null,
    category,
    followers,
    following,
    posts,
    isVerified: !!u.is_verified,
    score,
    verdict,
    sections,
    stats: {
      postsLast30,
      daysSinceLastPost,
      engagementRate,
      avgReelViews,
      reelShare,
      analyzedPosts: recent.length,
    },
    similar,
    checkedAt: new Date(now).toISOString(),
  };
}

export async function runAudit(username: string): Promise<AuditResult> {
  const u = await fetchUser(username);
  if (u.is_private) throw new AuditError("private", "This account is private, so we can't see its posts.");
  const pk = String(u.pk ?? "");
  if (!pk) throw new AuditError("unavailable", "Instagram lookup returned no ID");
  const [medias, similar] = await Promise.all([fetchMedias(pk).catch(() => [] as RawMedia[]), fetchSimilar(pk, username)]);
  // Préchauffe les photos de profil des comptes similaires (lentes au premier appel), affichées juste après.
  after(() =>
    Promise.allSettled(
      similar.map((s) => fetch(`${BASE_URL}/instagram/pdp/${encodeURIComponent(s.username)}`, { method: "HEAD", signal: AbortSignal.timeout(15000) })),
    ),
  );
  return scoreAccount(u, medias, similar);
}

// ---------------------------------------------------------------- limites, cache et suivi

export const LIMITS = { perIpHour: 6, perIpDay: 20, freshPerDay: 300, cacheHours: 24 };

export const hashIp = (ip: string) => createHash("sha256").update(`${env.NEXTAUTH_SECRET}:audit:${ip}`).digest("hex").slice(0, 32);

export async function ipUsage(ipHash: string) {
  const [hour] = await db
    .select({ n: count() })
    .from(instagramAudits)
    .where(and(eq(instagramAudits.ipHash, ipHash), gte(instagramAudits.createdAt, sql`now() - interval '1 hour'`)));
  const [dayRow] = await db
    .select({ n: count() })
    .from(instagramAudits)
    .where(and(eq(instagramAudits.ipHash, ipHash), gte(instagramAudits.createdAt, sql`now() - interval '1 day'`)));
  return { hour: hour?.n ?? 0, day: dayRow?.n ?? 0 };
}

export async function freshAuditsToday() {
  const [row] = await db
    .select({ n: count() })
    .from(instagramAudits)
    .where(and(eq(instagramAudits.cached, false), gte(instagramAudits.createdAt, sql`now() - interval '1 day'`)));
  return row?.n ?? 0;
}

export async function cachedResult(username: string): Promise<AuditResult | null> {
  const [row] = await db
    .select({ result: instagramAudits.result })
    .from(instagramAudits)
    .where(
      and(
        eq(instagramAudits.username, username),
        isNotNull(instagramAudits.result),
        gte(instagramAudits.createdAt, sql`now() - make_interval(hours => ${LIMITS.cacheHours})`),
      ),
    )
    .orderBy(desc(instagramAudits.createdAt))
    .limit(1);
  return (row?.result as AuditResult | undefined) ?? null;
}

export async function recordAudit(input: { username: string; ipHash: string; result: AuditResult | null; cached: boolean }) {
  const [row] = await db
    .insert(instagramAudits)
    .values({ username: input.username, ipHash: input.ipHash, result: input.result, score: input.result?.score ?? null, cached: input.cached })
    .returning({ id: instagramAudits.id });
  return row?.id ?? null;
}

export async function recordAuditBookClick(id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return;
  await db.update(instagramAudits).set({ bookClickedAt: sql`coalesce(${instagramAudits.bookClickedAt}, now())` }).where(eq(instagramAudits.id, id));
}

/** Pour l'admin : derniers comptes audités (un par compte, le plus récent). */
export async function listRecentAudits(limit = 100) {
  const rows = await db
    .select({
      username: instagramAudits.username,
      score: instagramAudits.score,
      result: instagramAudits.result,
      createdAt: instagramAudits.createdAt,
      bookClickedAt: instagramAudits.bookClickedAt,
    })
    .from(instagramAudits)
    .where(isNotNull(instagramAudits.result))
    .orderBy(desc(instagramAudits.createdAt))
    .limit(limit * 3);
  const seen = new Map<string, (typeof rows)[number] & { runs: number; booked: boolean }>();
  for (const r of rows) {
    const prev = seen.get(r.username);
    if (prev) {
      prev.runs += 1;
      prev.booked ||= !!r.bookClickedAt;
    } else seen.set(r.username, { ...r, runs: 1, booked: !!r.bookClickedAt });
  }
  return [...seen.values()].slice(0, limit).map((r) => {
    const res = r.result as AuditResult;
    return { username: r.username, score: r.score, followers: res.followers, category: res.category, lastAt: r.createdAt, runs: r.runs, booked: r.booked };
  });
}
