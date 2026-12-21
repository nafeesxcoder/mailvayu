// MailVanta plans. The one place prices and limits live: the pricing page and the account limits both read it.
// Prices are in rupees per month, before GST.

export type PlanId = "trial" | "starter" | "pro" | "business";

export type Plan = {
  id: PlanId;
  name: string;
  monthly: number;
  /** 10 months' price for 12 months. */
  yearly: number;
  /** How many sending email IDs a workspace on this plan can connect. */
  maxAccounts: number;
  /** Highest daily limit one email ID may be set to on this plan, or null for the provider's own maximum. */
  maxDailyPerAccount: number | null;
  blurb: string;
};

export const PLANS: Record<PlanId, Plan> = {
  trial: { id: "trial", name: "Trial", monthly: 1, yearly: 0, maxAccounts: 3, maxDailyPerAccount: 50, blurb: "7 days for ₹1, then Pro." },
  starter: { id: "starter", name: "Starter", monthly: 499, yearly: 4990, maxAccounts: 10, maxDailyPerAccount: null, blurb: "For a small business starting out." },
  pro: { id: "pro", name: "Pro", monthly: 1499, yearly: 14990, maxAccounts: 100, maxDailyPerAccount: null, blurb: "For growing teams and agencies." },
  business: { id: "business", name: "Business", monthly: 2499, yearly: 24990, maxAccounts: 200, maxDailyPerAccount: null, blurb: "For high volume across many email IDs." },
};

/** The plans shown for sale, in order. The trial is offered separately. */
export const PAID_PLANS = [PLANS.starter, PLANS.pro, PLANS.business];
export const TRIAL_DAYS = 7;
