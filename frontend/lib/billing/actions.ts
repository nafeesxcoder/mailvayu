"use server";
import * as billing from "@mailvanta/backend/billing";
import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { requireUser } from "@/lib/auth/session";

/** Only the owner or an admin of the workspace handles money. */
async function manager() {
  const user = await requireUser();
  if (user.role === "member") throw Object.assign(new Error("forbidden"), { code: "FORBIDDEN" });
  return user;
}
function failure(e: unknown) {
  unstable_rethrow(e);
  const err = e as { code?: string; message?: string; name?: string };
  if (err.code === "FORBIDDEN") return "Only the workspace owner or an admin can manage billing.";
  console.error("Billing failed:", err.code ?? err.name ?? "unknown");
  return err.code === "RAZORPAY" ? `Razorpay said: ${err.message}` : "Something went wrong on our side. Nothing was charged.";
}

export async function startCheckout(plan: string, trial: boolean, promo?: string) {
  try {
    const user = await manager();
    const r = await billing.startCheckout(user.workspace.id, plan, trial, promo);
    return { ...r, email: user.email, name: user.name };
  } catch (e) {
    return { error: failure(e) };
  }
}

export async function confirmCheckout(input: { paymentId: string; subscriptionId: string; signature: string }) {
  try {
    const user = await manager();
    const r = await billing.confirmCheckout(user.workspace.id, input);
    revalidatePath("/", "layout");
    return r;
  } catch (e) {
    return { error: failure(e) };
  }
}

/**
 * Asks Razorpay whether the open checkout has been paid. The checkout asks every few seconds, because on phones
 * Razorpay's window can close while the customer approves the payment in their UPI app, and then never reports back.
 */
export async function checkPayment(): Promise<{ paid: false } | { paid: true; done: string }> {
  try {
    const user = await manager();
    await billing.syncFromRazorpay(user.workspace.id);
    const done = billing.paidMessage((await billing.summary(user.workspace.id)).status);
    return done ? { paid: true, done } : { paid: false };
  } catch (e) {
    unstable_rethrow(e);
    return { paid: false };
  }
}

/** Runs a billing change and shows its result on the Billing page: green when it worked, red when it didn't. */
async function act(work: (workspaceId: string) => Promise<billing.Result>) {
  let text: string, problem = false;
  try {
    const user = await manager();
    const r = await work(user.workspace.id);
    text = r.error ?? r.done ?? "";
    problem = Boolean(r.error);
  } catch (e) {
    text = failure(e);
    problem = true;
  }
  revalidatePath("/", "layout");
  redirect(`/billing?${problem ? "problem" : "done"}=${encodeURIComponent(text)}`);
}

export async function cancelPlan() {
  await act((ws) => billing.cancel(ws));
}

export async function changePlan(form: FormData) {
  await act((ws) => billing.changePlan(ws, form.get("plan")));
}
