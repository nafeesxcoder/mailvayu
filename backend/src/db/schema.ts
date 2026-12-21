import { sql } from "drizzle-orm";
import { boolean, check, foreignKey, index, integer, pgEnum, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";

const at = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => at("created_at").notNull().defaultNow();

export const memberRole = pgEnum("member_role", ["owner", "admin", "member"]);
export const workspaceStatus = pgEnum("workspace_status", ["active", "paused"]);
export const tokenPurpose = pgEnum("token_purpose", ["verify_email", "reset_password"]);

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  emailVerifiedAt: at("email_verified_at"),
  isPlatformAdmin: boolean("is_platform_admin").notNull().default(false),
  createdAt: createdAt(),
}, (t) => [check("users_email_lowercase", sql`${t.email} = lower(${t.email})`)]);

export const workspaces = pgTable("workspaces", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  status: workspaceStatus("status").notNull().default("active"),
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
