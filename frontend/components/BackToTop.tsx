"use client";

import { useSyncExternalStore } from "react";
import { Icon } from "./Icon";

function subscribeToScroll(onScroll: () => void) {
  window.addEventListener("scroll", onScroll, { passive: true });
  return () => window.removeEventListener("scroll", onScroll);
}

function scrollToTop() {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top: 0, behavior: reducedMotion ? "instant" : "smooth" });
}

export function BackToTop() {
  const visible = useSyncExternalStore(subscribeToScroll, () => window.scrollY > 0, () => false);
  if (!visible) return null;

  return (
    <button type="button" className="btn back-to-top" onClick={scrollToTop} aria-label="Back to top" title="Back to top">
      <Icon name="arrow" size={21} />
    </button>
  );
}
