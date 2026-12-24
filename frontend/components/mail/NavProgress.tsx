"use client";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

/** Menus that open a page with router.push (the folder and email ID menus) say so with this event. */
export const NAVIGATING = "mailvayu:navigating";
export const startNavigating = () => window.dispatchEvent(new Event(NAVIGATING));

/**
 * From the moment a link is clicked until the next page shows: a thin moving bar along the top, and the mail a
 * little faded. A folder or tab can take the mail server a few seconds, and this way it never looks stuck.
 */
export function NavProgress() {
  const here = `${usePathname()}?${useSearchParams()}`;
  const [state, setState] = useState({ here, busy: false });
  // The next page has arrived.
  if (state.here !== here) setState({ here, busy: false });

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const start = () => {
      setState((s) => ({ ...s, busy: true }));
      // If the page never arrives (a network problem), stop after a while rather than spinning forever.
      clearTimeout(timer);
      timer = setTimeout(() => setState((s) => ({ ...s, busy: false })), 20_000);
    };
    const click = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || !a.href || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const to = new URL(a.href, location.href);
      if (to.origin !== location.origin || (to.pathname === location.pathname && to.search === location.search)) return;
      start();
    };
    // Search boxes are GET forms; forms that change mail show their own "Working…".
    const submit = (e: SubmitEvent) => {
      const form = e.target as HTMLFormElement | null;
      if (form?.getAttribute("method")?.toLowerCase() !== "post" && typeof form?.getAttribute("action") === "string" && form.getAttribute("action")!.startsWith("/")) start();
    };
    // Capture: Next.js's links stop the click before it bubbles up here.
    document.addEventListener("click", click, true);
    document.addEventListener("submit", submit, true);
    window.addEventListener(NAVIGATING, start);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("click", click, true);
      document.removeEventListener("submit", submit, true);
      window.removeEventListener(NAVIGATING, start);
    };
  }, []);

  return <div className="nav-progress" data-busy={state.busy} aria-hidden="true" />;
}
