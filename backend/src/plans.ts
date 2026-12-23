// MailVayu plans. The one place prices and limits live: the pricing page, billing and the account limits all read it.
// Prices are in rupees per month. No GST is charged.

export type PlanId = "trial" | "starter" | "growth" | "pro" | "max" | "business";

export type Plan = {
  id: PlanId;
  name: string;
  monthly: number;
  /** How many sending email IDs a workspace on this plan can connect. */
  maxAccounts: number;
  /** Highest daily limit one email ID may be set to on this plan, or null for the email ID's own safe maximum. */
  maxDailyPerAccount: number | null;
  blurb: string;
};

export const PLANS: Record<PlanId, Plan> = {
  trial: { id: "trial", name: "Trial", monthly: 1, maxAccounts: 10, maxDailyPerAccount: 50, blurb: "7 days for ₹1, then Starter." },
  starter: { id: "starter", name: "Starter", monthly: 299, maxAccounts: 100, maxDailyPerAccount: null, blurb: "For getting started with up to 100 email IDs." },
  growth: { id: "growth", name: "Growth", monthly: 699, maxAccounts: 300, maxDailyPerAccount: null, blurb: "For teams sending from hundreds of email IDs." },
  pro: { id: "pro", name: "Pro", monthly: 1199, maxAccounts: 600, maxDailyPerAccount: null, blurb: "For agencies with large sending volume." },
  max: { id: "max", name: "Max", monthly: 1999, maxAccounts: 1000, maxDailyPerAccount: null, blurb: "For the biggest senders, up to 1,000 email IDs." },
  // Older plan id kept so existing workspaces keep working; same limits as Max, no longer sold.
  business: { id: "business", name: "Max", monthly: 1999, maxAccounts: 1000, maxDailyPerAccount: null, blurb: "For the biggest senders, up to 1,000 email IDs." },
};

/** The plans for sale, in order. The trial is offered separately. */
export const SALE_PLAN_IDS = ["starter", "growth", "pro", "max"] as const;
export type SalePlanId = (typeof SALE_PLAN_IDS)[number];
export const PAID_PLANS = SALE_PLAN_IDS.map((id) => PLANS[id]);
/** The plan highlighted on the pricing page. */
export const FEATURED_PLAN: SalePlanId = "growth";
/** The plan a ₹1 trial turns into. */
export const TRIAL_PLAN: SalePlanId = "starter";
export const TRIAL_DAYS = 7;

/** About how many emails a day one Gmail, Outlook or Yahoo ID sends once warmed up, for the pricing copy. */
export const PER_ID_DAILY = 90;
