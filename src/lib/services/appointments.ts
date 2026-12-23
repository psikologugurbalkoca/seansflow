import crypto from "crypto";
import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import { ensureDatabaseReady, runInTransaction } from "@/db/client";
import {
  appointments,
  auditLogs,
  sessionNotes,
  therapistSchedules,
  users,
} from "@/db/schema";
import {
  type ActorRole,
  type AppointmentStatus,
  detectAppointmentConflict,
  evaluateCancellationPolicy,
  formatMinutesToHHMM,
  fromIstanbulDateAndMinutes,
  getBufferMinutes,
  getSessionDurationMinutes,
  isValidStatusTransition,
  isWithinWorkingSchedule,
  toIstanbulParts,
} from "@/lib/domain/rules";
import { AppError } from "@/lib/errors";
import { log } from "@/lib/logger";

export interface CreateAppointmentInput {
  therapistId: string;
  clientId: string;
  startTime: Date;
  durationMinutes?: number;
  sessionType?: "online" | "in_person";
  actorRole?: ActorRole;
  now?: Date;
}

export interface UpdateStatusInput {
  appointmentId: string;
  status: AppointmentStatus;
  actorRole: ActorRole;
  cancelReason?: string;
  now?: Date;
}

export interface AddSessionNoteInput {
  appointmentId: string;
  authorId: string;
  actorRole: ActorRole;
  summary: string;
  followUpPlan: string;
}

export interface SlotItem {
  startTime: string;
  endTime: string;
  label: string;
  available: boolean;
  reason?: "BOOKED" | "BUFFER" | "PAST";
}

function generateId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 12)}`;
}

export async function getAvailableSlots(params: {
  therapistId: string;
  dateStr: string;
  now?: Date;
}): Promise<{
  therapistId: string;
  date: string;
  workingWindow: { start: string; end: string } | null;
  sessionDurationMinutes: number;
  bufferMinutes: number;
  slots: SlotItem[];
}> {
  const db = await ensureDatabaseReady();
  const now = params.now ?? new Date();
  const durationMinutes = getSessionDurationMinutes();
  const bufferMinutes = getBufferMinutes();

  const therapistRows = await db
    .select()
    .from(users)
    .where(and(eq(users.id, params.therapistId), eq(users.role, "therapist")));

  if (therapistRows.length === 0) {
    throw new AppError(404, "THERAPIST_NOT_FOUND", "Seçilen danışman bulunamadı.");
  }

  let dayStartUtc: Date;
  try {
    dayStartUtc = fromIstanbulDateAndMinutes(params.dateStr, 0);
  } catch {
    throw new AppError(
      400,
      "INVALID_DATE",
      "Tarih formatı geçersiz. YYYY-MM-DD formatı bekleniyor."
    );
  }
  const dayEndUtc = new Date(dayStartUtc.getTime() + 24 * 60 * 60 * 1000);
  const { dayOfWeek } = toIstanbulParts(
    fromIstanbulDateAndMinutes(params.dateStr, 720)
  );

  const schedules = await db
    .select()
    .from(therapistSchedules)
    .where(
      and(
        eq(therapistSchedules.therapistId, params.therapistId),
        eq(therapistSchedules.dayOfWeek, dayOfWeek),
        eq(therapistSchedules.isActive, true)
      )
    );

  if (schedules.length === 0) {
    return {
      therapistId: params.therapistId,
      date: params.dateStr,
      workingWindow: null,
      sessionDurationMinutes: durationMinutes,
      bufferMinutes,
      slots: [],
    };
  }

  const schedule = schedules[0];
  const activeAppointments = await db
    .select()
    .from(appointments)
    .where(
      and(
        eq(appointments.therapistId, params.therapistId),
        eq(appointments.status, "scheduled"),
        gte(appointments.startTime, new Date(dayStartUtc.getTime() - 2 * 60 * 60 * 1000)),
        lt(appointments.startTime, new Date(dayEndUtc.getTime() + 2 * 60 * 60 * 1000))
      )
    );

  const slots: SlotItem[] = [];
  const stepMinutes = 65; // 50 dk seans + 15 dk buffer varsayılan slot adımı

  for (
    let startMin = schedule.startMinute;
    startMin + durationMinutes <= schedule.endMinute;
    startMin += stepMinutes
  ) {
    const endMin = startMin + durationMinutes;
    const slotStart = fromIstanbulDateAndMinutes(params.dateStr, startMin);
    const slotEnd = fromIstanbulDateAndMinutes(params.dateStr, endMin);

    if (slotStart.getTime() <= now.getTime()) {
      slots.push({
        startTime: slotStart.toISOString(),
        endTime: slotEnd.toISOString(),
        label: `${formatMinutesToHHMM(startMin)} - ${formatMinutesToHHMM(endMin)}`,
        available: false,
        reason: "PAST",
      });
      continue;
    }

    const conflict = detectAppointmentConflict(
      { startTime: slotStart, endTime: slotEnd },
      activeAppointments,
      bufferMinutes
    );

    slots.push({
      startTime: slotStart.toISOString(),
      endTime: slotEnd.toISOString(),
      label: `${formatMinutesToHHMM(startMin)} - ${formatMinutesToHHMM(endMin)}`,
      available: !conflict.hasConflict,
      ...(conflict.hasConflict
        ? { reason: conflict.type === "BUFFER_CONFLICT" ? "BUFFER" : "BOOKED" }
        : {}),
    });
  }

  return {
    therapistId: params.therapistId,
    date: params.dateStr,
    workingWindow: {
      start: formatMinutesToHHMM(schedule.startMinute),
      end: formatMinutesToHHMM(schedule.endMinute),
    },
    sessionDurationMinutes: durationMinutes,
    bufferMinutes,
    slots,
  };
}

export async function createAppointment(input: CreateAppointmentInput) {
  const now = input.now ?? new Date();
  const durationMinutes = input.durationMinutes ?? getSessionDurationMinutes();
  const bufferMinutes = getBufferMinutes();
  const startTime = input.startTime;
  const endTime = new Date(startTime.getTime() + durationMinutes * 60 * 1000);

  if (Number.isNaN(startTime.getTime())) {
    throw new AppError(400, "INVALID_START_TIME", "Geçersiz başlangıç tarihi/saati.");
  }

  if (startTime.getTime() <= now.getTime()) {
    throw new AppError(
      400,
      "PAST_DATE_NOT_ALLOWED",
      "Geçmiş bir tarih veya saat için seans randevusu oluşturulamaz."
    );
  }

  try {
    const created = await runInTransaction(async (tx) => {
      // Per-therapist PostgreSQL transaction-scoped advisory lock (ADR-01)
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${input.therapistId}))`
      );

      const therapistRows = await tx
        .select()
        .from(users)
        .where(and(eq(users.id, input.therapistId), eq(users.role, "therapist")));
      if (therapistRows.length === 0) {
        throw new AppError(404, "THERAPIST_NOT_FOUND", "Seçilen danışman bulunamadı.");
      }

      const clientRows = await tx
        .select()
        .from(users)
        .where(and(eq(users.id, input.clientId), eq(users.role, "client")));
      if (clientRows.length === 0) {
        throw new AppError(404, "CLIENT_NOT_FOUND", "Seçilen danışan bulunamadı.");
      }

      const schedules = await tx
        .select()
        .from(therapistSchedules)
        .where(eq(therapistSchedules.therapistId, input.therapistId));

      if (!isWithinWorkingSchedule(startTime, endTime, schedules)) {
        throw new AppError(
          400,
          "OUTSIDE_WORKING_HOURS",
          "Seçilen saat dilimi danışmanın aktif çalışma takvimi dışındadır."
        );
      }

      const existingActive = await tx
        .select()
        .from(appointments)
        .where(
          and(
            eq(appointments.therapistId, input.therapistId),
            eq(appointments.status, "scheduled")
          )
        );

      const conflict = detectAppointmentConflict(
        { startTime, endTime },
        existingActive,
        bufferMinutes
      );

      if (conflict.hasConflict) {
        throw new AppError(
          409,
          conflict.type ?? "SLOT_CONFLICT",
          conflict.message ?? "Randevu zaman çakışması tespit edildi.",
          {
            conflictingAppointmentId: conflict.conflictingAppointmentId,
            bufferMinutes,
          }
        );
      }

      const id = generateId("apt");
      const [inserted] = await tx
        .insert(appointments)
        .values({
          id,
          therapistId: input.therapistId,
          clientId: input.clientId,
          startTime,
          endTime,
          sessionType: input.sessionType ?? "online",
          status: "scheduled",
        })
        .returning();

      await tx.insert(auditLogs).values({
        id: generateId("log"),
        appointmentId: id,
        actorRole: input.actorRole ?? "client",
        action: "APPOINTMENT_CREATED",
        detail: `${therapistRows[0].fullName} ile ${startTime.toISOString()} seansı oluşturuldu.`,
      });

      return inserted;
    });

    log("info", {
      event: "appointment_created",
      appointmentId: created.id,
      therapistId: created.therapistId,
      sessionType: created.sessionType,
    });

    return created;
  } catch (err: unknown) {
    // Handle PostgreSQL unique index fallback (code 23505) just in case
    if (
      typeof err === "object" &&
      err !== null &&
      "code" in err &&
      (err as { code?: string }).code === "23505"
    ) {
      throw new AppError(
        409,
        "SLOT_CONFLICT",
        "Bu zaman dilimi az önce başka bir danışan tarafından rezerve edildi."
      );
    }
    throw err;
  }
}

export async function updateAppointmentStatus(input: UpdateStatusInput) {
  const now = input.now ?? new Date();
  const db = await ensureDatabaseReady();

  const rows = await db
    .select()
    .from(appointments)
    .where(eq(appointments.id, input.appointmentId));

  if (rows.length === 0) {
    throw new AppError(404, "APPOINTMENT_NOT_FOUND", "Randevu bulunamadı.");
  }

  const existing = rows[0];
  const currentStatus = existing.status as AppointmentStatus;

  if (!isValidStatusTransition(currentStatus, input.status)) {
    throw new AppError(
      422,
      "INVALID_STATUS_TRANSITION",
      `'${currentStatus}' durumundaki bir seans '${input.status}' durumuna geçirilemez.`
    );
  }

  if (
    (input.status === "completed" || input.status === "no_show") &&
    input.actorRole === "client"
  ) {
    throw new AppError(
      403,
      "FORBIDDEN_ROLE",
      "Seansı tamamlandı veya gelmedi (no-show) olarak işaretlemek için danışman yetkisi gerekir."
    );
  }

  if (input.status === "cancelled") {
    const policy = evaluateCancellationPolicy({
      startTime: existing.startTime,
      now,
      actorRole: input.actorRole,
    });

    if (!policy.allowed) {
      log("warn", {
        event: "cancellation_policy_blocked",
        appointmentId: existing.id,
        hoursRemaining: policy.hoursRemaining,
      });
      throw new AppError(
        422,
        "CANCELLATION_WINDOW_VIOLATION",
        policy.reason ?? "24 saat iptal politikası ihlali.",
        { hoursRemaining: policy.hoursRemaining }
      );
    }
  }

  const [updated] = await db
    .update(appointments)
    .set({
      status: input.status,
      cancelReason:
        input.status === "cancelled"
          ? input.cancelReason?.trim() || "İptal edildi."
          : existing.cancelReason,
      updatedAt: now,
    })
    .where(eq(appointments.id, input.appointmentId))
    .returning();

  await db.insert(auditLogs).values({
    id: generateId("log"),
    appointmentId: existing.id,
    actorRole: input.actorRole,
    action: "STATUS_CHANGED",
    detail: `Durum '${currentStatus}' -> '${input.status}' olarak güncellendi.${
      input.cancelReason ? ` Gerekçe: ${input.cancelReason}` : ""
    }`,
  });

  log("info", {
    event: "appointment_status_updated",
    appointmentId: existing.id,
    from: currentStatus,
    to: input.status,
    actorRole: input.actorRole,
  });

  return updated;
}

export async function addSessionNote(input: AddSessionNoteInput) {
  if (input.actorRole !== "therapist" && input.actorRole !== "admin") {
    throw new AppError(
      403,
      "FORBIDDEN_ROLE",
      "Klinik seans notu yalnızca danışman rolü tarafından eklenebilir."
    );
  }

  const db = await ensureDatabaseReady();

  const aptRows = await db
    .select()
    .from(appointments)
    .where(eq(appointments.id, input.appointmentId));

  if (aptRows.length === 0) {
    throw new AppError(404, "APPOINTMENT_NOT_FOUND", "Randevu bulunamadı.");
  }

  const authorRows = await db
    .select()
    .from(users)
    .where(eq(users.id, input.authorId));
  if (authorRows.length === 0) {
    throw new AppError(404, "AUTHOR_NOT_FOUND", "Not yazarı danışman bulunamadı.");
  }

  const [note] = await db
    .insert(sessionNotes)
    .values({
      id: generateId("note"),
      appointmentId: input.appointmentId,
      authorId: input.authorId,
      summary: input.summary.trim(),
      followUpPlan: input.followUpPlan.trim(),
    })
    .returning();

  await db.insert(auditLogs).values({
    id: generateId("log"),
    appointmentId: input.appointmentId,
    actorRole: input.actorRole,
    action: "SESSION_NOTE_ADDED",
    detail: "Uzman tarafından klinik seans özeti ve takip planı kaydedildi.",
  });

  log("info", {
    event: "session_note_added",
    appointmentId: input.appointmentId,
    noteId: note.id,
  });

  return note;
}

export async function listEnrichedAppointments(filters?: {
  therapistId?: string;
  status?: string;
}) {
  const db = await ensureDatabaseReady();

  const [allUsers, allAppointments, allNotes] = await Promise.all([
    db.select().from(users),
    db.select().from(appointments).orderBy(desc(appointments.startTime)),
    db.select().from(sessionNotes).orderBy(desc(sessionNotes.createdAt)),
  ]);

  const userMap = new Map(allUsers.map((u) => [u.id, u]));
  const notesByApt = new Map<string, typeof allNotes>();
  for (const n of allNotes) {
    const arr = notesByApt.get(n.appointmentId) ?? [];
    arr.push(n);
    notesByApt.set(n.appointmentId, arr);
  }

  return allAppointments
    .filter((apt) => {
      if (filters?.therapistId && apt.therapistId !== filters.therapistId) {
        return false;
      }
      if (filters?.status && apt.status !== filters.status) {
        return false;
      }
      return true;
    })
    .map((apt) => {
      const therapist = userMap.get(apt.therapistId);
      const client = userMap.get(apt.clientId);
      return {
        ...apt,
        startTime: apt.startTime.toISOString(),
        endTime: apt.endTime.toISOString(),
        createdAt: apt.createdAt.toISOString(),
        updatedAt: apt.updatedAt.toISOString(),
        therapistName: therapist?.fullName ?? apt.therapistId,
        therapistSpecialty: therapist?.specialty ?? "",
        clientName: client?.fullName ?? apt.clientId,
        notes: (notesByApt.get(apt.id) ?? []).map((n) => ({
          ...n,
          createdAt: n.createdAt.toISOString(),
        })),
      };
    });
}

export async function getAnalyticsSummary() {
  const db = await ensureDatabaseReady();

  const [allUsers, allSchedules, allAppointments, recentLogs] = await Promise.all([
    db.select().from(users),
    db.select().from(therapistSchedules),
    db.select().from(appointments),
    db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(15),
  ]);

  const therapists = allUsers.filter((u) => u.role === "therapist");
  const total = allAppointments.length;
  const scheduled = allAppointments.filter((a) => a.status === "scheduled").length;
  const completed = allAppointments.filter((a) => a.status === "completed").length;
  const cancelled = allAppointments.filter((a) => a.status === "cancelled").length;
  const noShow = allAppointments.filter((a) => a.status === "no_show").length;

  const finalized = completed + noShow;
  const completionRate =
    finalized > 0 ? Math.round((completed / finalized) * 100) : 0;
  const noShowRate = finalized > 0 ? Math.round((noShow / finalized) * 100) : 0;

  const therapistMetrics = therapists.map((th) => {
    const thSchedules = allSchedules.filter(
      (s) => s.therapistId === th.id && s.isActive
    );
    // Estimate weekly capacity in 65-minute (50m + 15m buffer) slots
    const weeklySlotCapacity = thSchedules.reduce((acc, s) => {
      const slotsInDay = Math.floor((s.endMinute - s.startMinute) / 65);
      return acc + Math.max(0, slotsInDay);
    }, 0);

    const thApts = allAppointments.filter((a) => a.therapistId === th.id);
    const activeOrDone = thApts.filter(
      (a) => a.status === "scheduled" || a.status === "completed"
    ).length;
    const occupancyPercent =
      weeklySlotCapacity > 0
        ? Math.min(100, Math.round((activeOrDone / weeklySlotCapacity) * 100))
        : 0;

    return {
      therapistId: th.id,
      fullName: th.fullName,
      specialty: th.specialty,
      totalSessions: thApts.length,
      scheduledCount: thApts.filter((a) => a.status === "scheduled").length,
      completedCount: thApts.filter((a) => a.status === "completed").length,
      noShowCount: thApts.filter((a) => a.status === "no_show").length,
      weeklySlotCapacity,
      occupancyPercent,
    };
  });

  return {
    totals: {
      total,
      scheduled,
      completed,
      cancelled,
      noShow,
      completionRate,
      noShowRate,
    },
    therapistMetrics,
    recentAuditLogs: recentLogs.map((l) => ({
      ...l,
      createdAt: l.createdAt.toISOString(),
    })),
  };
}

export async function getBootstrapData() {
  const db = await ensureDatabaseReady();
  const [allUsers, allSchedules, enrichedAppointments, analytics] =
    await Promise.all([
      db.select().from(users),
      db.select().from(therapistSchedules),
      listEnrichedAppointments(),
      getAnalyticsSummary(),
    ]);

  return {
    therapists: allUsers.filter((u) => u.role === "therapist"),
    clients: allUsers.filter((u) => u.role === "client"),
    schedules: allSchedules,
    appointments: enrichedAppointments,
    analytics,
    rules: {
      sessionDurationMinutes: getSessionDurationMinutes(),
      bufferMinutes: getBufferMinutes(),
      minCancelHours: 24,
    },
  };
}
