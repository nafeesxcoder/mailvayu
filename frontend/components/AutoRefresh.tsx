"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Keeps a page up to date while something is changing on the server, like a campaign that is sending.
 * It waits while the tab is hidden and catches up as soon as it's shown again.
 */
export function AutoRefresh({ seconds = 5 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const update = () => { if (document.visibilityState === "visible") router.refresh(); };
    const timer = setInterval(update, seconds * 1000);
    document.addEventListener("visibilitychange", update);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", update); };
  }, [router, seconds]);
  return null;
}
