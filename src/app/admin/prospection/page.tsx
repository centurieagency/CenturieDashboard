import type { Metadata } from "next";
import Link from "next/link";

import styles from "@/app/academy/academy.module.css";
import table from "@/app/admin/academy/table.module.css";
import { SiteHeader } from "@/components/site-header";
import { requireAdmin } from "@/lib/admin";
import { listReviewActivity } from "@/lib/reviews";

export const metadata: Metadata = { title: "Prospecting · Admin · Centurie Growth" };

const when = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Suivi de la prospection par email : qui a lu sa page review, et qui a cliqué pour réserver un appel. */
export default async function AdminProspectingPage() {
  const session = await requireAdmin("/admin/prospection");
  const { ready, total, viewed } = await listReviewActivity();
  const booked = viewed.filter((v) => v.bookClickedAt).length;

  return (
    <div className={styles.page}>
      <SiteHeader email={session.user.email} admin />
      <main className={styles.main} style={{ maxWidth: 1180 }}>
        <Link href="/admin" className={styles.back}>
          ← All subscriptions
        </Link>
        <header>
          <span className={styles.eyebrow}>Admin · Prospecting</span>
          <h1 className={styles.title}>Review pages</h1>
          <p className={styles.lead}>
            {ready
              ? `${total} pages prepared · ${viewed.length} read · ${booked} clicked “Book a call”.`
              : "The review pages are not set up in the database yet."}
          </p>
        </header>

        <section className={styles.card}>
          <h2 className={styles.cardTitle}>Prospects who read their review</h2>
          <p className={styles.cardText}>
            A read is counted after 5 seconds on the page, so email security scanners don&rsquo;t count. Reply to these first:
            they looked.
          </p>
          {viewed.length === 0 ? (
            <p className={styles.cardText}>Nobody yet.</p>
          ) : (
            <div className={table.scroll}>
              <table className={table.table}>
                <thead>
                  <tr>
                    <th>Business</th>
                    <th>Followers</th>
                    <th>Reads</th>
                    <th>Last read</th>
                    <th>Book a call</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {viewed.map((v) => (
                    <tr key={v.code}>
                      <td>
                        <b>{v.data.business}</b>
                        <small>
                          <a href={`https://instagram.com/${v.data.username}`} target="_blank" rel="noopener">
                            @{v.data.username}
                          </a>
                          {v.data.city ? ` · ${v.data.city}` : ""}
                        </small>
                      </td>
                      <td>{v.data.followers.toLocaleString("en-US")}</td>
                      <td>{v.viewCount}</td>
                      <td className={table.muted}>{v.lastViewedAt ? when.format(v.lastViewedAt) : "–"}</td>
                      <td>{v.bookClickedAt ? <b>Clicked {when.format(v.bookClickedAt)}</b> : <span className={table.muted}>–</span>}</td>
                      <td>
                        <Link href={`/review/${v.code}`} target="_blank" className={styles.ghost}>
                          Open page
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
