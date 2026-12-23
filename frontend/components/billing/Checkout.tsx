"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { confirmCheckout, startCheckout } from "@/lib/billing/actions";

type RazorpayResponse = { razorpay_payment_id: string; razorpay_subscription_id: string; razorpay_signature: string };
declare global {
  interface Window { Razorpay?: new (options: Record<string, unknown>) => { open: () => void; on: (event: string, fn: (r: { error?: { description?: string } }) => void) => void } }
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

export function Checkout({ plan, trial, label, className = "btn", enabled = true }: { plan: string; trial: boolean; label: string; className?: string; enabled?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ ok?: boolean; text: string } | null>(null);

  const pay = () => start(async () => {
    setMessage(null);
    const r = await startCheckout(plan, trial);
    if ("error" in r && r.error) return setMessage({ text: r.error });
    if (!("subscriptionId" in r) || !r.subscriptionId) return;
    try { await loadScript(); } catch (e) { return setMessage({ text: (e as Error).message }); }
    const checkout = new window.Razorpay!({
      key: r.keyId, subscription_id: r.subscriptionId, name: "MailVayu",
      image: new URL("/brand/icon-app-192.png", window.location.origin).href,
      description: trial ? "7-day trial for ₹1, then Pro monthly" : `${plan[0].toUpperCase()}${plan.slice(1)} plan, monthly`,
      prefill: { email: r.email, name: r.name }, theme: { color: "#0859EC" },
      handler: (res: RazorpayResponse) => start(async () => {
        const done = await confirmCheckout({ paymentId: res.razorpay_payment_id, subscriptionId: res.razorpay_subscription_id, signature: res.razorpay_signature });
        setMessage(done.error ? { text: done.error } : { ok: true, text: done.done ?? "Done." });
        router.refresh();
      }),
    });
    checkout.on("payment.failed", (f) => setMessage({ text: f.error?.description ?? "The payment didn’t go through. Nothing was charged." }));
    checkout.open();
  });

  return (
    <div className="stack">
      <button className={className} onClick={pay} disabled={pending || !enabled} title={enabled ? undefined : "Online payments aren’t switched on yet"}>{pending ? "Opening payment…" : label}</button>
      {message && <p className={message.ok ? "notice ok" : "notice bad"} role="status">{message.text}</p>}
    </div>
  );
}
