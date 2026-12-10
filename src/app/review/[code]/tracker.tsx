"use client";

import { useEffect } from "react";

/** Les visites en local (relecture, démos) ne comptent pas dans le suivi des prospects. */
const isLocal = () => ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);

const send = (code: string, event: "view" | "book") => {
  if (isLocal()) return;
  navigator.sendBeacon?.(`/api/review/${code}`, new Blob([event], { type: "text/plain" }));
};

/** Compte une lecture seulement après 5 s d'affichage : les antivirus d'email qui ouvrent les liens ne restent pas. */
export function ReviewTracker({ code }: { code: string }) {
  useEffect(() => {
    let shown = 0;
    let since = document.visibilityState === "visible" ? Date.now() : 0;
    let sent = false;
    const tick = () => {
      if (sent) return;
      const total = shown + (since ? Date.now() - since : 0);
      if (total >= 5000) {
        sent = true;
        send(code, "view");
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") since = Date.now();
      else if (since) {
        shown += Date.now() - since;
        since = 0;
      }
    };
    const timer = setInterval(tick, 1000);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [code]);
  return null;
}

/** Lien de prise de rendez-vous qui signale le clic avant d'ouvrir l'agenda. */
export function BookLink({ code, href, className, children }: { code: string; href: string; className?: string; children: React.ReactNode }) {
  return (
    <a href={href} className={className} target="_blank" rel="noopener" onClick={() => send(code, "book")}>
      {children}
    </a>
  );
}
