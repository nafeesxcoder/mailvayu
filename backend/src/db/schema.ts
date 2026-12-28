import { sql } from "drizzle-orm";
import { boolean, check, customType, date, foreignKey, jsonb, index, integer, pgEnum, pgTable, primaryKey, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";

const at = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => at("created_at").notNull().defaultNow();
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

export const memberRole = pgEnum("member_role", ["owner", "admin", "member"]);
export const workspaceStatus = pgEnum("workspace_status", ["active", "paused"]);
// "business" is the old name of Max, kept so existing rows stay valid.
export const planId = pgEnum("plan_id", ["trial", "starter", "pro", "business", "growth", "max"]);
export const billingStatus = pgEnum("billing_status", ["none", "trialing", "active", "past_due", "cancelled", "manual"]);
export const tokenPurpose = pgEnum("token_purpose", ["verify_email", "reset_password"]);

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  emailVerifiedAt: at("email_verified_at"),
  isPlatformAdmin: boolean("is_platform_admin").notNull().default(false),
  /** Set by a platform admin to block the account. Blocked users can't log in. */
  disabledAt: at("disabled_at"),
  lastLoginAt: at("last_login_at"),
  createdAt: createdAt(),
}, (t) => [check("users_email_lowercase", sql`${t.email} = lower(${t.email})`)]);

export const workspaces = pgTable("workspaces", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  status: workspaceStatus("status").notNull().default("active"),
  plan: planId("plan").notNull().default("trial"),
  billingStatus: billingStatus("billing_status").notNull().default("none"),
  subscriptionId: text("subscription_id"),
  /** The plan a pending subscription will switch to once Razorpay confirms the payment. */
  pendingPlan: planId("pending_plan"),
  trialEndsAt: at("trial_ends_at"),
  currentPeriodEnd: at("current_period_end"),
  cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
  /** Why MailVayu paused this workspace, shown to its members. */
  pausedReason: text("paused_reason"),
  /** Printed in every campaign email, as US and Indian rules expect. */
  postalAddress: text("postal_address").notNull().default(""),
  createdAt: createdAt(),
});

export const members = pgTable("members", {
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  role: memberRole("role").notNull().default("member"),
  createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.workspaceId, t.userId] }), index("members_user_idx").on(t.userId)]);

/** The browser holds the raw token; only its SHA-256 hash is stored here. */
export const sessions = pgTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  userId: uuid("user_id").notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  expiresAt: at("expires_at").notNull(),
  createdAt: createdAt(),
}, (t) => [
  // Removing someone from a workspace also ends their sessions in it.
  foreignKey({ name: "sessions_member_fk", columns: [t.workspaceId, t.userId], foreignColumns: [members.workspaceId, members.userId] }).onDelete("cascade"),
  index("sessions_user_idx").on(t.userId),
]);

/** One-time links sent by email. Stored hashed, like sessions. */
export const emailTokens = pgTable("email_tokens", {
  tokenHash: text("token_hash").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  purpose: tokenPurpose("purpose").notNull(),
  expiresAt: at("expires_at").notNull(),
  createdAt: createdAt(),
}, (t) => [index("email_tokens_user_idx").on(t.userId, t.purpose)]);

export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  resetAt: at("reset_at").notNull(),
});

/* Contacts. Every table carries workspace_id, and the composite keys below make it impossible
   for a list in one workspace to hold a contact from another. */

export const suppressionReason = pgEnum("suppression_reason", ["unsubscribed", "bounced", "complained", "manual"]);

export const contacts = pgTable("contacts", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  firstName: text("first_name").notNull().default(""),
  lastName: text("last_name").notNull().default(""),
  company: text("company").notNull().default(""),
  /** How this person agreed to get email, e.g. "Website signup form". */
  consentSource: text("consent_source").notNull(),
  createdAt: createdAt(),
  updatedAt: at("updated_at").notNull().defaultNow(),
}, (t) => [
  unique("contacts_workspace_email").on(t.workspaceId, t.email),
  unique("contacts_workspace_id").on(t.workspaceId, t.id),
  index("contacts_workspace_created_idx").on(t.workspaceId, t.createdAt),
  check("contacts_email_lowercase", sql`${t.email} = lower(${t.email})`),
]);

export const lists = pgTable("lists", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  createdAt: createdAt(),
}, (t) => [unique("lists_workspace_name").on(t.workspaceId, t.name), unique("lists_workspace_id").on(t.workspaceId, t.id)]);

export const listMembers = pgTable("list_members", {
  workspaceId: uuid("workspace_id").notNull(),
  listId: uuid("list_id").notNull(),
  contactId: uuid("contact_id").notNull(),
  createdAt: createdAt(),
}, (t) => [
  primaryKey({ columns: [t.listId, t.contactId] }),
  foreignKey({ name: "list_members_list_fk", columns: [t.workspaceId, t.listId], foreignColumns: [lists.workspaceId, lists.id] }).onDelete("cascade"),
  foreignKey({ name: "list_members_contact_fk", columns: [t.workspaceId, t.contactId], foreignColumns: [contacts.workspaceId, contacts.id] }).onDelete("cascade"),
  index("list_members_contact_idx").on(t.contactId),
]);

/** Addresses that must never be emailed by this workspace. Kept by email, so deleting and re-importing a contact can't undo it. */
export const suppressions = pgTable("suppressions", {
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  reason: suppressionReason("reason").notNull(),
  createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.workspaceId, t.email] }), check("suppressions_email_lowercase", sql`${t.email} = lower(${t.email})`)]);

/* Plans and sending accounts */

export const accountProvider = pgEnum("account_provider", ["gmail", "google_workspace", "microsoft", "zoho", "custom", "outlook", "yahoo"]);
export const accountStatus = pgEnum("account_status", ["active", "paused", "error"]);
export const authType = pgEnum("auth_type", ["password", "oauth"]);
export const connectionSecurity = pgEnum("connection_security", ["ssl", "starttls", "none"]);

/** An email ID a workspace sends from. The password is stored encrypted and never leaves the server. */
export const sendingAccounts = pgTable("sending_accounts", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  fromName: text("from_name").notNull(),
  email: text("email").notNull(),
  provider: accountProvider("provider").notNull(),
  username: text("username").notNull(),
  /** "oauth": password_enc holds the encrypted refresh token from Google or Microsoft instead of a password. */
  authType: authType("auth_type").notNull().default("password"),
  passwordEnc: text("password_enc").notNull(),
  smtpHost: text("smtp_host").notNull(),
  smtpPort: integer("smtp_port").notNull(),
  smtpSecurity: connectionSecurity("smtp_security").notNull(),
  imapHost: text("imap_host"),
  imapPort: integer("imap_port"),
  imapSecurity: connectionSecurity("imap_security"),
  dailyLimit: integer("daily_limit").notNull(),
  /** Set for a new email ID: it sends 40%, then 70%, then all of its daily limit over two weeks. Null for IDs already in use. */
  warmupStartedAt: at("warmup_started_at"),
  status: accountStatus("status").notNull().default("active"),
  lastError: text("last_error"),
  checkedAt: at("checked_at"),
  /** Earliest time this ID may send again, so sends are spaced out. */
  nextSendAt: at("next_send_at"),
  /** Inbox sync: when it last ran and its last problem. Kept apart from sending, which may still work. */
  imapSyncedAt: at("imap_synced_at"),
  imapError: text("imap_error"),
  createdAt: createdAt(),
}, (t) => [
  unique("sending_accounts_workspace_email").on(t.workspaceId, t.email),
  check("sending_accounts_email_lowercase", sql`${t.email} = lower(${t.email})`),
  check("sending_accounts_daily_limit", sql`${t.dailyLimit} between 1 and 10000`),
]);

/* Campaigns and sending */

export const campaignStatus = pgEnum("campaign_status", ["draft", "scheduled", "sending", "paused", "completed", "cancelled"]);
export const recipientStatus = pgEnum("recipient_status", ["pending", "sending", "sent", "failed", "skipped"]);
export const eventType = pgEnum("event_type", ["sent", "open", "click", "bounce", "unsubscribe", "complaint", "reply"]);

export const campaigns = pgTable("campaigns", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull().default(""),
  listId: uuid("list_id").references(() => lists.id, { onDelete: "set null" }),
  /** The people it goes to, pasted from a spreadsheet (see campaigns/paste.ts). Used instead of a list when not empty. */
  toText: text("to_text").notNull().default(""),
  subject: text("subject").notNull().default(""),
  heading: text("heading").notNull().default(""),
  body: text("body").notNull().default(""),
  buttonText: text("button_text").notNull().default(""),
  buttonUrl: text("button_url").notNull().default(""),
  trackOpens: boolean("track_opens").notNull().default(true),
  trackClicks: boolean("track_clicks").notNull().default(true),
  status: campaignStatus("status").notNull().default("draft"),
  scheduledAt: at("scheduled_at"),
  startedAt: at("started_at"),
  completedAt: at("completed_at"),
  createdAt: createdAt(),
  updatedAt: at("updated_at").notNull().defaultNow(),
}, (t) => [index("campaigns_workspace_idx").on(t.workspaceId, t.createdAt), index("campaigns_due_idx").on(t.status, t.scheduledAt)]);

/** Which email IDs a campaign may send from. Recipients are shared between them. */
export const campaignAccounts = pgTable("campaign_accounts", {
  campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  accountId: uuid("account_id").notNull().references(() => sendingAccounts.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.campaignId, t.accountId] }), index("campaign_accounts_account_idx").on(t.accountId)]);

/** Files sent with every email of a campaign, like Gmail attachments. Kept in the database so backups include them. */
export const campaignFiles = pgTable("campaign_files", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  filename: text("filename").notNull(),
  contentType: text("content_type").notNull(),
  size: integer("size").notNull(),
  data: bytea("data").notNull(),
  createdAt: createdAt(),
}, (t) => [index("campaign_files_campaign_idx").on(t.campaignId, t.createdAt)]);

/** One row per person per campaign. The unique key is what guarantees nobody gets the same campaign twice. */
export const campaignRecipients = pgTable("campaign_recipients", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
  email: text("email").notNull(),
  firstName: text("first_name").notNull().default(""),
  lastName: text("last_name").notNull().default(""),
  company: text("company").notNull().default(""),
  accountId: uuid("account_id").references(() => sendingAccounts.id, { onDelete: "set null" }),
  /** Where the person was in the pasted text, so emails go top to bottom. */
  position: integer("position").notNull().default(0),
  status: recipientStatus("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: at("next_attempt_at").notNull().defaultNow(),
  lastError: text("last_error"),
  messageId: text("message_id"),
  sentAt: at("sent_at"),
  openedAt: at("opened_at"),
  clickedAt: at("clicked_at"),
  repliedAt: at("replied_at"),
  bouncedAt: at("bounced_at"),
  unsubscribedAt: at("unsubscribed_at"),
}, (t) => [
  unique("campaign_recipients_once").on(t.campaignId, t.email),
  index("campaign_recipients_due_idx").on(t.status, t.nextAttemptAt),
  index("campaign_recipients_campaign_idx").on(t.campaignId, t.status),
  // The worker's queue: each campaign's next person waiting, in order.
  index("campaign_recipients_queue_idx").on(t.campaignId, t.nextAttemptAt, t.position).where(sql`${t.status} = 'pending'`),
  index("campaign_recipients_message_idx").on(t.messageId),
  index("campaign_recipients_email_idx").on(t.workspaceId, t.email),
  // The admin System page's "sent in the last hour / today".
  index("campaign_recipients_sent_idx").on(t.sentAt),
  // Each workspace's last 30 days, for the admin's workspace list and bounce flags.
  index("campaign_recipients_ws_sent_idx").on(t.workspaceId, t.sentAt),
]);

/** How many emails each ID has sent on each day, counted in SEND_TIMEZONE. */
export const accountDaily = pgTable("account_daily", {
  accountId: uuid("account_id").notNull().references(() => sendingAccounts.id, { onDelete: "cascade" }),
  day: date("day").notNull(),
  sent: integer("sent").notNull().default(0),
}, (t) => [primaryKey({ columns: [t.accountId, t.day] })]);

export const events = pgTable("events", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  campaignId: uuid("campaign_id").references(() => campaigns.id, { onDelete: "cascade" }),
  recipientId: uuid("recipient_id").references(() => campaignRecipients.id, { onDelete: "cascade" }),
  type: eventType("type").notNull(),
  url: text("url"),
  createdAt: createdAt(),
}, (t) => [index("events_campaign_idx").on(t.campaignId, t.type), index("events_workspace_idx").on(t.workspaceId, t.createdAt), index("events_created_idx").on(t.createdAt)]);

/* Inbox: mail read from each email ID over IMAP */

export const mailFolder = pgEnum("mail_folder", ["inbox", "spam", "sent"]);
export const leadStatus = pgEnum("lead_status", ["interested", "meeting", "not_interested", "not_now"]);

export const inboxMessages = pgTable("inbox_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  accountId: uuid("account_id").notNull().references(() => sendingAccounts.id, { onDelete: "cascade" }),
  folder: mailFolder("folder").notNull(),
  /** IMAP UID in its folder; null for replies sent from MailVayu. */
  uid: integer("uid"),
  messageId: text("message_id"),
  inReplyTo: text("in_reply_to"),
  refs: text("refs"),
  fromName: text("from_name").notNull().default(""),
  fromEmail: text("from_email").notNull().default(""),
  toEmail: text("to_email").notNull().default(""),
  /** The other person in the conversation: the sender of received mail, the recipient of sent mail. */
  counterpart: text("counterpart").notNull(),
  subject: text("subject").notNull().default(""),
  text: text("text").notNull().default(""),
  html: text("html"),
  sentAt: at("sent_at").notNull(),
  seen: boolean("seen").notNull().default(false),
  recipientId: uuid("recipient_id").references(() => campaignRecipients.id, { onDelete: "set null" }),
  isBounce: boolean("is_bounce").notNull().default(false),
  /** Names and sizes only; the files stay on the mail server and are fetched when someone downloads one. */
  attachments: jsonb("attachments").$type<{ filename: string; contentType: string; size: number }[]>().notNull().default([]),
  createdAt: createdAt(),
}, (t) => [
  unique("inbox_messages_uid").on(t.accountId, t.folder, t.uid),
  index("inbox_messages_list_idx").on(t.workspaceId, t.sentAt),
  index("inbox_messages_thread_idx").on(t.accountId, t.counterpart, t.sentAt),
  // For deleting mail past the admin's keep time.
  index("inbox_messages_sent_idx").on(t.sentAt),
]);

/** Where IMAP sync got to in each folder. A new UIDVALIDITY means the folder was rebuilt and is read again. */
export const imapState = pgTable("imap_state", {
  accountId: uuid("account_id").notNull().references(() => sendingAccounts.id, { onDelete: "cascade" }),
  folder: mailFolder("folder").notNull(),
  uidValidity: text("uid_validity").notNull(),
  lastUid: integer("last_uid").notNull().default(0),
}, (t) => [primaryKey({ columns: [t.accountId, t.folder] })]);

/** What the workspace decided about a person who replied. */
export const leads = pgTable("leads", {
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  status: leadStatus("status").notNull(),
  updatedAt: at("updated_at").notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.workspaceId, t.email] })]);

/* Billing (Razorpay) and platform administration */


/** Every change a platform admin makes, so actions can be reviewed later. */
export const auditLog = pgTable("audit_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
  actorEmail: text("actor_email").notNull(),
  action: text("action").notNull(),
  targetType: text("target_type").notNull(),
  targetId: text("target_id").notNull(),
  detail: text("detail").notNull().default(""),
  createdAt: createdAt(),
}, (t) => [index("audit_log_created_idx").on(t.createdAt), index("audit_log_target_idx").on(t.targetType, t.targetId)]);

/**
 * Promo codes made by platform admins: a percentage off a plan for a number of days. The customer pays the lower
 * price for those days when the plan starts, then the plan's normal monthly price.
 */
export const promoCodes = pgTable("promo_codes", {
  /** Upper case, for example LAUNCH50. */
  code: text("code").primaryKey(),
  percentOff: integer("percent_off").notNull(),
  days: integer("days").notNull(),
  active: boolean("active").notNull().default(true),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (t) => [check("promo_codes_percent", sql`${t.percentOff} between 1 and 100`), check("promo_codes_days", sql`${t.days} between 1 and 365`)]);

/** A promo code paid for by a workspace, with the discount it got. Each workspace can use a code once. */
export const promoRedemptions = pgTable("promo_redemptions", {
  code: text("code").notNull().references(() => promoCodes.code, { onDelete: "cascade" }),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  subscriptionId: text("subscription_id").notNull(),
  percentOff: integer("percent_off").notNull(),
  /** When the days paid for end and the normal monthly price starts. */
  endsAt: at("ends_at").notNull(),
  createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.code, t.workspaceId] })]);

/**
 * Help requests from people in a workspace, answered from the owner console. Topic is one of SUPPORT_TOPICS in
 * support.ts; status is open (waiting for MailVayu), answered (waiting for the customer) or closed.
 */
export const supportRequests = pgTable("support_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  topic: text("topic").notNull(),
  status: text("status").notNull().default("open"),
  createdAt: createdAt(),
  updatedAt: at("updated_at").notNull().defaultNow(),
}, (t) => [index("support_requests_workspace_idx").on(t.workspaceId, t.updatedAt), index("support_requests_status_idx").on(t.status, t.updatedAt)]);

/** The conversation on a help request. `staff` marks replies from MailVayu support. */
export const supportMessages = pgTable("support_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  requestId: uuid("request_id").notNull().references(() => supportRequests.id, { onDelete: "cascade" }),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  staff: boolean("staff").notNull().default(false),
  body: text("body").notNull(),
  createdAt: createdAt(),
}, (t) => [index("support_messages_request_idx").on(t.requestId, t.createdAt)]);

/** Webhook events already handled, so a repeated delivery changes nothing. */
export const billingEvents = pgTable("billing_events", {
  id: text("id").primaryKey(),
  type: text("type").notNull(),
  workspaceId: uuid("workspace_id").references(() => workspaces.id, { onDelete: "set null" }),
  createdAt: createdAt(),
});

/** Small facts about running services, e.g. when the sending worker last ran. */
/** Platform settings an admin changes, one row per area: "system" holds the values in system.ts. */
export const appSettings = pgTable("app_settings", {
  id: text("id").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

export const heartbeats = pgTable("heartbeats", {
  name: text("name").primaryKey(),
  at: at("at").notNull().defaultNow(),
});

/* Team invitations */

export const invites = pgTable("invites", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  role: memberRole("role").notNull().default("member"),
  tokenHash: text("token_hash").notNull().unique(),
  invitedBy: uuid("invited_by").references(() => users.id, { onDelete: "set null" }),
  expiresAt: at("expires_at").notNull(),
  createdAt: createdAt(),
}, (t) => [unique("invites_workspace_email").on(t.workspaceId, t.email), check("invites_email_lowercase", sql`${t.email} = lower(${t.email})`)]);

/* Website contact form and admin notes */

export const contactMessages = pgTable("contact_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  company: text("company").notNull().default(""),
  phone: text("phone").notNull().default(""),
  topic: text("topic").notNull().default("general"),
  message: text("message").notNull(),
  handledAt: at("handled_at"),
  handledBy: text("handled_by"),
  createdAt: createdAt(),
}, (t) => [index("contact_messages_created_idx").on(t.createdAt)]);

/** Private notes platform admins keep about a user or a workspace. */
export const adminNotes = pgTable("admin_notes", {
  id: uuid("id").primaryKey().defaultRandom(),
  targetType: text("target_type").notNull(),
  targetId: text("target_id").notNull(),
  note: text("note").notNull(),
  authorEmail: text("author_email").notNull(),
  createdAt: createdAt(),
}, (t) => [index("admin_notes_target_idx").on(t.targetType, t.targetId)]);
