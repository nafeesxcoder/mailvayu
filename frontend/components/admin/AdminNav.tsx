// Shared labels and date formats for the admin pages. The menu itself is components/admin/AdminSidebar.tsx.

export const billingLabel: Record<string, string> = { none: "No plan yet", trialing: "Trial", active: "Paying", past_due: "Payment failed", cancelled: "Cancelled", manual: "Free (given by admin)" };
export const dateTime = (d: Date | string | null) => (d ? new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(d)) : "–");
export const dateOnly = (d: Date | string | null) => (d ? new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(new Date(d)) : "–");
