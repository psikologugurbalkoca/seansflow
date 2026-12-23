import {
  pgTable,
  text,
  integer,
  boolean,
  timestamp,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  fullName: text("full_name").notNull(),
  email: text("email").notNull().unique(),
  role: text("role").notNull(), // 'therapist' | 'client' | 'admin'
  specialty: text("specialty"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const therapistSchedules = pgTable("therapist_schedules", {
  id: text("id").primaryKey(),
  therapistId: text("therapist_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  dayOfWeek: integer("day_of_week").notNull(), // 0 = Sunday .. 6 = Saturday
  startMinute: integer("start_minute").notNull(), // e.g., 540 = 09:00
  endMinute: integer("end_minute").notNull(), // e.g., 1080 = 18:00
  isActive: boolean("is_active").default(true).notNull(),
});

export const appointments = pgTable("appointments", {
  id: text("id").primaryKey(),
  therapistId: text("therapist_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  clientId: text("client_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  startTime: timestamp("start_time", { withTimezone: true }).notNull(),
  endTime: timestamp("end_time", { withTimezone: true }).notNull(),
  sessionType: text("session_type").notNull().default("online"), // 'online' | 'in_person'
  status: text("status").notNull().default("scheduled"), // 'scheduled' | 'completed' | 'cancelled' | 'no_show'
  cancelReason: text("cancel_reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const sessionNotes = pgTable("session_notes", {
  id: text("id").primaryKey(),
  appointmentId: text("appointment_id")
    .notNull()
    .references(() => appointments.id, { onDelete: "cascade" }),
  authorId: text("author_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  summary: text("summary").notNull(),
  followUpPlan: text("follow_up_plan").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const auditLogs = pgTable("audit_logs", {
  id: text("id").primaryKey(),
  appointmentId: text("appointment_id").references(() => appointments.id, {
    onDelete: "set null",
  }),
  actorRole: text("actor_role").notNull(),
  action: text("action").notNull(),
  detail: text("detail").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type TherapistSchedule = typeof therapistSchedules.$inferSelect;
export type Appointment = typeof appointments.$inferSelect;
export type SessionNote = typeof sessionNotes.$inferSelect;
export type AuditLog = typeof auditLogs.$inferSelect;
