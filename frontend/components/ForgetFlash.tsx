"use client";
import { useEffect } from "react";

/**
 * Takes a one-time message like ?done=… out of the address once it has been shown, so a refresh, or a page that
 * updates itself, doesn't show it again later when it may no longer be true.
 */
export function ForgetFlash({ param = "done" }: { param?: string }) {
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(param)) return;
    url.searchParams.delete(param);
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  }, [param]);
  return null;
}
