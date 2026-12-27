import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";

import { BrandLockup } from "@/components/brand/brand-lockup";
import { profilePictureUrl } from "@/lib/centurie-api";
import type { ProspectReviewData } from "@/db/schema";
import { getReview } from "@/lib/reviews";

import styles from "./review.module.css";
import { BookLink, ReviewTracker } from "./tracker";

const BOOKING_URL = "https://calendly.com/centurie-agency/30min";

const SECTOR_NOUN: Record<string, string> = {
  boutique: "boutiques",
  medspa: "med spas and aesthetic clinics",
  restaurant: "restaurants",
  realestate: "real estate agents",
  fitness: "studios and gyms",
};

type PageProps = { params: Promise<{ code: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const review = await getReview((await params).code);
  return {
    title: review ? `Instagram review for ${review.business} · Centurie Growth` : "Centurie Growth",
    robots: { index: false, follow: false },
  };
}

const n = (v: number) => v.toLocaleString("en-US");
const short = (v: number) => (v >= 10000 ? `${Math.round(v / 1000)}k` : v >= 1000 ? `${(v / 1000).toFixed(1).replace(/\.0$/, "")}k` : String(v));
/** « The Golden Hanger’s », mais « Skin and Tox Aesthetics’ ». */
const possessive = (name: string) => (/s$/i.test(name) ? `${name}’` : `${name}’s`);
const miles = (km: number) => Math.max(1, Math.round(km * 0.621));

/** Page « review » personnalisée envoyée par email à un prospect : données publiques, sans argumentaire de vente. */
export default async function ReviewPage({ params }: PageProps) {
  const { code } = await params;
  const review = await getReview(code);
  if (!review || review.audiences.length === 0) notFound();

  const { business, username, city, audiences } = review;
  const total = audiences.reduce((s, a) => s + a.followers, 0);
  const town = city?.split(",")[0]?.trim() || null;
  const near = audiences.every((a) => a.distanceKm !== null && a.distanceKm <= 80);
  const [first, second] = audiences as [ProspectReviewData["audiences"][number], ...ProspectReviewData["audiences"]];
  const prepared = new Date(review.preparedAt).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

  return (
    <div className={styles.page}>
      <ReviewTracker code={code} />
      <main className={styles.main}>
        <header className={styles.top}>
          <BrandLockup tone="dark" />
          <span className={styles.prepared}>Prepared {prepared}</span>
        </header>

        <section className={styles.hero}>
          <div className={styles.identity}>
            <Image src={profilePictureUrl(username)} alt="" width={72} height={72} className={styles.avatar} priority />
            <div>
              <p className={styles.handle}>@{username}</p>
              <p className={styles.meta}>{[town, review.category].filter(Boolean).join(" · ")}</p>
            </div>
          </div>
          <h1 className={styles.title}>A quick look at {possessive(business)} Instagram</h1>
          <p className={styles.lead}>
            Built from public Instagram data only. We never logged into your account and nothing here needs your password.
          </p>
          <dl className={styles.stats}>
            <div>
              <dt>Followers today</dt>
              <dd>{n(review.followers)}</dd>
            </div>
            <div>
              <dt>Posts</dt>
              <dd>{n(review.posts)}</dd>
            </div>
            <div>
              <dt>Audience around you</dt>
              <dd>{short(total)}</dd>
            </div>
          </dl>
        </section>

        <section className={styles.card}>
          <h2 className={styles.h2}>The audience already around you</h2>
          <p className={styles.text}>
            These {audiences.length} accounts are {SECTOR_NOUN[review.sector] ?? "businesses like yours"}
            {near && town ? ` near ${town}` : ""}. Together they have <strong>{n(total)} followers</strong>: people who already
            care about what you sell. Most of them have probably never seen your account.
          </p>
          <ul className={styles.list}>
            {audiences.map((a) => (
              <li key={a.username} className={styles.row}>
                <Image src={profilePictureUrl(a.username)} alt="" width={44} height={44} className={styles.rowAvatar} />
                <div className={styles.rowMain}>
                  <span className={styles.rowHandle}>@{a.username}</span>
                  <span className={styles.rowSub}>
                    {a.name}
                    {a.distanceKm !== null ? ` · ${miles(a.distanceKm)} mi away` : a.city ? ` · ${a.city.split(",")[0]}` : ""}
                  </span>
                </div>
                <span className={styles.rowCount}>{short(a.followers)}</span>
              </li>
            ))}
          </ul>
          <p className={styles.note}>Some people follow more than one of these accounts, so the number of unique people is lower.</p>
        </section>

        <section className={styles.card}>
          <h2 className={styles.h2}>What we&rsquo;d do first</h2>
          <ol className={styles.steps}>
            <li>
              <h3>
                Start with @{first.username}
                {second ? ` and @${second.username}` : ""}
              </h3>
              <p>
                Every day, from your own account, we&rsquo;d follow, like and view the stories of real people who follow them.
                Nothing automated pretends to be you in comments or messages.
              </p>
            </li>
            <li>
              <h3>Let your profile do the convincing</h3>
              <p>They notice you, visit your profile and decide for themselves. No bought followers, no fake accounts, no ads.</p>
            </li>
            <li>
              <h3>You see every result</h3>
              <p>A private dashboard shows each new follower and which of these audiences they came from.</p>
            </li>
          </ol>
        </section>

        <section className={styles.card}>
          <h2 className={styles.h2}>Is your profile ready for them?</h2>
          <p className={styles.text}>
            We bring the right people to your profile; your profile convinces them. Our free audit scores @{review.username} out of
            100 and lists the quick fixes, in a few seconds.
          </p>
          <p className={styles.note}>
            <a href={`https://www.centuriegrowth.com/free-instagram-audit?u=${encodeURIComponent(review.username)}`} target="_blank" rel="noopener">
              <strong>See my free audit →</strong>
            </a>
          </p>
        </section>

        <section className={styles.card}>
          <h2 className={styles.h2}>What to expect, honestly</h2>
          <ul className={styles.honest}>
            <li>
              Most accounts gain <strong>10 to 70 new followers a day</strong>. We never guarantee a number: it depends on your niche
              and on your profile.
            </li>
            <li>No one can promise zero risk on Instagram. We stay within careful daily limits, and a real person on our team watches your account.</li>
            <li>You connect your account yourself, with two-factor authentication. We never ask for your password.</li>
          </ul>
        </section>

        <section className={styles.cta}>
          <h2 className={styles.ctaTitle}>Want me to walk you through it?</h2>
          <p className={styles.ctaText}>
            A short call, no pressure. I&rsquo;ll show you exactly who we&rsquo;d target for {business} and answer every question.
          </p>
          <BookLink code={code} href={BOOKING_URL} className={styles.button}>
            Book a call
          </BookLink>
          <p className={styles.ctaSmall}>Not for you? Just reply &ldquo;no&rdquo; to my email and I won&rsquo;t write again. &mdash; Marco</p>
        </section>

        <footer className={styles.footer}>
          <a href="https://www.centuriegrowth.com">centuriegrowth.com</a>
          <span>Centurie Services LLC · 1309 Coffeen Avenue STE 1200, Sheridan, WY 82801</span>
        </footer>
      </main>
    </div>
  );
}
