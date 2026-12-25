"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { checkPayment, confirmCheckout, startCheckout } from "@/lib/billing/actions";

type RazorpayResponse = { razorpay_payment_id: string; razorpay_subscription_id: string; razorpay_signature: string };
declare global {
  interface Window { Razorpay?: new (options: Record<string, unknown>) => { open: () => void; on: (event: string, fn: (r: { error?: { description?: string } }) => void) => void } }
}

/** How long a checkout keeps asking whether it was paid, and how often. */
const WATCH_MS = 20 * 60_000;
const EVERY_MS = 4_000;
/** Remembers an open checkout for this tab, so a page the phone reloads while the customer pays keeps checking. */
const MARK = "mailvayu:checkout";

function mark(key: string | null) {
  try {
    if (key) sessionStorage.setItem(MARK, JSON.stringify({ key, at: Date.now() }));
    else sessionStorage.removeItem(MARK);
  } catch { /* storage switched off: the checkout still works, it just can't pick up after a reload */ }
}
function markedAt(key: string): number | null {
  try {
    const m = JSON.parse(sessionStorage.getItem(MARK) ?? "null") as { key?: string; at?: number } | null;
    return m?.key === key && m.at && Date.now() - m.at < WATCH_MS ? m.at : null;
  } catch {
    return null;
  }
}

/** Into the app once the payment is confirmed. A full page load also clears Razorpay's window, even one that froze. */
function goToApp(text: string) {
  mark(null);
  window.location.assign(`/dashboard?done=${encodeURIComponent(text)}`);
}

/** Loads Razorpay's checkout script once, only when someone starts paying. */
function loadScript() {
  return new Promise<void>((resolve, reject) => {
    if (window.Razorpay) return resolve();
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Couldn’t load Razorpay. Check your connection and try again."));
    document.body.appendChild(s);
  });
}

export function Checkout({ plan, trial, promo, label, className = "btn", enabled = true }: { plan: string; trial: boolean; promo?: string; label: string; className?: string; enabled?: boolean }) {
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ ok?: boolean; text: string } | null>(null);
  const [watching, setWatching] = useState(false);
  const [resumed, setResumed] = useState(false);
  const until = useRef(0);
  const key = trial ? "trial" : promo ? `${plan}:${promo}` : plan;

  // While a checkout is open, ask every few seconds whether it was paid, and at once when the customer comes back to
  // the page. On phones Razorpay's window can close or freeze while the customer approves the payment in their UPI
  // app, and then its own "paid" message never arrives.
  useEffect(() => {
    if (!watching) return;
    let busy = false;
    const check = async () => {
      if (busy || document.visibilityState !== "visible") return;
      if (Date.now() > until.current) {
        mark(null);
        setWatching(false);
        setResumed(false);
        return;
      }
      busy = true;
      const r = await checkPayment().catch(() => null);
      busy = false;
      if (r?.paid) goToApp(r.done);
    };
    const timer = window.setInterval(check, EVERY_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [watching]);

  // The phone reloaded the page in the middle of a checkout: carry on checking.
  useEffect(() => {
    const at = markedAt(key);
    if (!at) return;
    until.current = at + WATCH_MS;
    setResumed(true);
    setWatching(true);
    void checkPayment().then((r) => r.paid && goToApp(r.done), () => {});
  }, [key]);

  const pay = () => start(async () => {
    setMessage(null);
    const r = await startCheckout(plan, trial, promo);
    if ("error" in r && r.error) return setMessage({ text: r.error });
    // An earlier payment had already gone through.
    if ("paid" in r && r.paid) return goToApp(r.done);
    if (!("subscriptionId" in r) || !r.subscriptionId) return;
    try { await loadScript(); } catch (e) { return setMessage({ text: (e as Error).message }); }
    const checkout = new window.Razorpay!({
      key: r.keyId, subscription_id: r.subscriptionId, name: "MailVayu",
      image: new URL("/brand/icon-app-192.png", window.location.origin).href,
      description: r.description, prefill: { email: r.email, name: r.name }, theme: { color: "#0859EC" },
      handler: (res: RazorpayResponse) => start(async () => {
        const done = await confirmCheckout({ paymentId: res.razorpay_payment_id, subscriptionId: res.razorpay_subscription_id, signature: res.razorpay_signature });
        if (done.done) return goToApp(done.done);
        // Razorpay may still confirm it, so the checks carry on.
        setMessage({ text: done.error ?? "We couldn’t confirm this payment yet." });
      }),
      // Closed without paying, or paid in a way that finishes a little later: check for another minute and a half.
      modal: { ondismiss: () => { until.current = Math.min(until.current, Date.now() + 90_000); mark(null); } },
    });
    checkout.on("payment.failed", (f) => setMessage({ text: f.error?.description ?? "The payment didn’t go through. Nothing was charged." }));
    mark(key);
    until.current = Date.now() + WATCH_MS;
    setResumed(false);
    setWatching(true);
    checkout.open();
  });

  return (
    <div className="stack">
      <button className={className} onClick={pay} disabled={pending || !enabled} title={enabled ? undefined : "Online payments aren’t switched on yet"}>{pending ? "Opening payment…" : label}</button>
      {resumed && watching && !message && <p className="notice" role="status">Checking your payment with Razorpay. You’ll go to MailVayu as soon as it’s confirmed.</p>}
      {message && <p className={message.ok ? "notice ok" : "notice bad"} role="status">{message.text}</p>}
    </div>
  );
}
