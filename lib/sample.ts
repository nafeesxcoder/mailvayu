// Sample data for the interface. Replace with real queries once the backend exists.
export type Status = "Sent" | "Sending" | "Scheduled" | "Draft";
export type Campaign = { name: string; list: string; status: Status; sent: number; opened: number; clicked: number; when: string };

export const campaigns: Campaign[] = [
  { name: "December product update", list: "All customers", status: "Sending", sent: 3120, opened: 1186, clicked: 212, when: "Today, 10:00" },
  { name: "Trial ending reminder", list: "Active trials", status: "Sent", sent: 1480, opened: 814, clicked: 238, when: "18 Dec" },
  { name: "Winter webinar invite", list: "Newsletter", status: "Sent", sent: 5200, opened: 1976, clicked: 364, when: "15 Dec" },
  { name: "New year offer", list: "All customers", status: "Scheduled", sent: 0, opened: 0, clicked: 0, when: "1 Jan, 09:00" },
  { name: "Win back inactive users", list: "Inactive 90 days", status: "Draft", sent: 0, opened: 0, clicked: 0, when: "Edited 20 Dec" },
];

export const accounts = [
  { email: "hello@example.com", provider: "Google Workspace", used: 1840, limit: 2000, state: "Connected" },
  { email: "news@example.com", provider: "Microsoft 365", used: 1280, limit: 1500, state: "Connected" },
  { email: "offers@example.com", provider: "Custom SMTP", used: 0, limit: 500, state: "Needs attention" },
];

export const week = [
  { day: "Wed", sent: 940 }, { day: "Thu", sent: 860 }, { day: "Fri", sent: 1480 }, { day: "Sat", sent: 320 },
  { day: "Sun", sent: 260 }, { day: "Mon", sent: 1720 }, { day: "Tue", sent: 3120 },
];

export const workspaces = [
  { name: "Northwind Studio", plan: "Growth", seats: 5, sent: 41200, state: "Active" },
  { name: "Fabrikam Retail", plan: "Scale", seats: 24, sent: 186500, state: "Active" },
  { name: "Contoso Labs", plan: "Starter", seats: 1, sent: 3900, state: "Trial" },
  { name: "Tailspin Travel", plan: "Growth", seats: 4, sent: 0, state: "Paused" },
];

// Placeholder pricing: confirm before launch.
export const plans = [
  { name: "Starter", price: 19, blurb: "For a first list and a regular newsletter.", items: ["5,000 emails a month", "1 sending account", "Campaign builder", "Open and click reports"] },
  { name: "Growth", price: 49, blurb: "For teams that send every week.", items: ["50,000 emails a month", "5 sending accounts", "Scheduling and follow-ups", "5 team members"], featured: true },
  { name: "Scale", price: 129, blurb: "For high volume across several brands.", items: ["250,000 emails a month", "Unlimited sending accounts", "Roles and approvals", "Priority support"] },
];

export const num = (n: number) => n.toLocaleString("en-US");
export const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "–");
