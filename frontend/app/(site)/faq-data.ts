import { PAID_PLANS, PLANS, TRIAL_DAYS, TRIAL_PLAN } from "@mailvanta/backend/plans";

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;
/** Questions shown on the FAQ page; the home page shows the ones listed in homeFaq. */
export const faqGroups: [string, [string, string][]][] = [
  ["Getting started", [
    ["What do I need to start?", "An email address to send from (Gmail, Google Workspace, Microsoft 365, Zoho or any provider with SMTP), a list of contacts as a CSV file, and your company’s postal address for the bottom of each email."],
    ["How do I connect a Gmail address?", "Turn on 2-Step Verification in your Google account, create an App Password, and paste it into MailVayu. Where sign-in with Google is switched on, you can use that instead and skip the App Password."],
    ["What should my CSV file look like?", "The first row holds column names and one of them is “Email”. “First name”, “Last name”, “Name” and “Company” are read too. In Excel use Save As → CSV UTF-8; in Google Sheets use File → Download → CSV."],
  ]],
  ["Sending", [
    ["How many emails can I send a day?", "MailVayu keeps every email ID within a safe daily limit so it stays out of spam: about 100 a day from Gmail, 80 from Outlook and Yahoo, and up to 300 from business email. New email IDs start lower and build up over two weeks. Connect more IDs to send more; a campaign is shared between them."],
    ["Will my emails land in spam?", "MailVayu spaces emails out, stops at your limits, skips bounced and unsubscribed addresses and adds proper unsubscribe headers. Start new email IDs low (50 to 100 a day) and raise slowly, set up SPF, DKIM and DMARC on your domain, and send to people who expect to hear from you."],
    ["Can I email anyone I like?", "Send only to people who agreed to hear from you or who have a real business reason to. Every email carries your address and an unsubscribe link, and people who unsubscribe are never emailed again. Laws differ by country; in Canada, for example, you need consent first."],
    ["What happens if someone replies?", "If the email ID has IMAP (Gmail, Workspace, Microsoft 365 and Zoho do), the reply appears in MailVayu’s Inbox a few minutes later, under the email you sent."],
  ]],
  ["Plans and billing", [
    ["How much does it cost?", `${PAID_PLANS.map((p) => `${p.name} ${inr(p.monthly)} a month for ${p.maxAccounts.toLocaleString("en-IN")} email IDs`).join(", ")}. That is the full price, with no hidden charges.`],
    ["How does the ₹1 trial work?", `You pay ₹1 and set up auto-pay with your card or UPI. For ${TRIAL_DAYS} days you can use ${PLANS.trial.maxAccounts} email IDs at up to ${PLANS.trial.maxDailyPerAccount} emails a day each. After ${TRIAL_DAYS} days ${PLANS[TRIAL_PLAN].name} starts at ${inr(PLANS[TRIAL_PLAN].monthly)} a month unless you cancel. You get a reminder before every charge.`],
    ["How do I cancel?", "Open Support in the app and choose Cancel my plan. Cancel within 24 hours of a payment and we refund it in full. Otherwise, during the trial nothing more is charged, and a paid plan keeps working until the end of the month you paid for."],
    ["Do you give refunds?", "See our refund policy for the details."],
  ]],
  ["Security and data", [
    ["Are my email passwords safe?", "They are encrypted before they are stored and are never shown again, not even to our team in the app."],
    ["Who can see my contacts?", "Only people in your workspace. Every request is limited to your own workspace."],
    ["Can I delete my data?", "Yes. Delete contacts and campaigns yourself, or ask us to delete your account and everything in it."],
  ]],
];

const pick = ["How many emails can I send a day?", "Will my emails land in spam?", "How does the ₹1 trial work?", "What happens if someone replies?", "Are my email passwords safe?"];
export const homeFaq = pick.map((q) => faqGroups.flatMap(([, items]) => items).find(([question]) => question === q)!);
