export const ISTANBUL_OFFSET_MINUTES = 180; // Turkey permanent UTC+3
export const ISTANBUL_OFFSET_MS = ISTANBUL_OFFSET_MINUTES * 60 * 1000;

export function getSessionDurationMinutes(): number {
  const parsed = Number(process.env.DEFAULT_SESSION_DURATION_MINUTES);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 50;
}

export function getBufferMinutes(): number {
  const parsed = Number(process.env.BUFFER_MINUTES_BETWEEN_SESSIONS);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 15;
}

export function getMinCancelHours(): number {
  const parsed = Number(process.env.MIN_CANCEL_HOURS_BEFORE_SESSION);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 24;
}

export type AppointmentStatus = "scheduled" | "completed" | "cancelled" | "no_show";
export type ActorRole = "therapist" | "client" | "admin";

export interface TimeWindow {
  id?: string;
  startTime: Date;
  endTime: Date;
}

export interface ConflictResult {
  hasConflict: boolean;
  type?: "SLOT_CONFLICT" | "BUFFER_CONFLICT";
  conflictingAppointmentId?: string;
  message?: string;
}

/**
 * Converts a UTC Date to Istanbul local wall-clock parts (dayOfWeek, minutesSinceMidnight, dateKey).
 */
export function toIstanbulParts(date: Date): {
  dateKey: string;
  dayOfWeek: number;
  minutesOfDay: number;
  year: number;
  month: number;
  day: number;
} {
  const shifted = new Date(date.getTime() + ISTANBUL_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const hours = shifted.getUTCHours();
  const minutes = shifted.getUTCMinutes();
  const dayOfWeek = shifted.getUTCDay();
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    dateKey: `${year}-${pad(month)}-${pad(day)}`,
    dayOfWeek,
    minutesOfDay: hours * 60 + minutes,
    year,
    month,
    day,
  };
}

/**
 * Builds a UTC Date from an Istanbul local YYYY-MM-DD date string and minutes since midnight.
 */
export function fromIstanbulDateAndMinutes(
  dateStr: string,
  minutesOfDay: number
): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) {
    throw new Error("Invalid date format, expected YYYY-MM-DD");
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hours = Math.floor(minutesOfDay / 60);
  const mins = minutesOfDay % 60;
  const utcMs =
    Date.UTC(year, month - 1, day, hours, mins, 0, 0) - ISTANBUL_OFFSET_MS;
  return new Date(utcMs);
}

export function formatMinutesToHHMM(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/**
 * Checks whether a candidate appointment collides with existing active appointments,
 * distinguishing exact overlap vs 15-minute mandatory buffer violation.
 */
export function detectAppointmentConflict(
  candidate: TimeWindow,
  existingActive: TimeWindow[],
  bufferMinutes = getBufferMinutes()
): ConflictResult {
  const bufferMs = bufferMinutes * 60 * 1000;
  const cStart = candidate.startTime.getTime();
  const cEnd = candidate.endTime.getTime();

  for (const existing of existingActive) {
    const eStart = existing.startTime.getTime();
    const eEnd = existing.endTime.getTime();

    // Direct time overlap
    if (cStart < eEnd && cEnd > eStart) {
      return {
        hasConflict: true,
        type: "SLOT_CONFLICT",
        conflictingAppointmentId: existing.id,
        message:
          "Bu danışmanın seçilen saat diliminde zaten aktif bir seansı bulunmaktadır (Çifte randevu engellendi).",
      };
    }

    // Mandatory buffer period violation (default 15 min before/after session)
    if (cStart < eEnd + bufferMs && cEnd > eStart - bufferMs) {
      return {
        hasConflict: true,
        type: "BUFFER_CONFLICT",
        conflictingAppointmentId: existing.id,
        message: `Seanslar arasında zorunlu ${bufferMinutes} dakikalık dinlenme/not alma tampon süresi (buffer) ihlal edildi.`,
      };
    }
  }

  return { hasConflict: false };
}

/**
 * Validates allowed appointment status transitions.
 */
export function isValidStatusTransition(
  current: AppointmentStatus,
  next: AppointmentStatus
): boolean {
  if (current !== "scheduled") {
    return false;
  }
  return next === "completed" || next === "cancelled" || next === "no_show";
}

/**
 * Evaluates the 24-hour cancellation policy.
 * Clients cannot cancel within MIN_CANCEL_HOURS of session start; therapists/admins may override with a reason.
 */
export function evaluateCancellationPolicy(params: {
  startTime: Date;
  now: Date;
  actorRole: ActorRole;
  minCancelHours?: number;
}): { allowed: boolean; hoursRemaining: number; reason?: string } {
  const minHours = params.minCancelHours ?? getMinCancelHours();
  const diffMs = params.startTime.getTime() - params.now.getTime();
  const hoursRemaining = Number((diffMs / (1000 * 60 * 60)).toFixed(2));

  if (params.actorRole === "therapist" || params.actorRole === "admin") {
    return { allowed: true, hoursRemaining };
  }

  if (hoursRemaining < minHours) {
    return {
      allowed: false,
      hoursRemaining,
      reason: `Danışan iptalleri seans başlangıcından en az ${minHours} saat önce yapılmalıdır (Kalan süre: ${Math.max(0, hoursRemaining)} saat). Acil durumlar için danışman onayı gerekir.`,
    };
  }

  return { allowed: true, hoursRemaining };
}

/**
 * Checks whether a candidate appointment falls within therapist working hours for that Istanbul weekday.
 */
export function isWithinWorkingSchedule(
  startTime: Date,
  endTime: Date,
  schedules: Array<{ dayOfWeek: number; startMinute: number; endMinute: number; isActive: boolean }>
): boolean {
  const startParts = toIstanbulParts(startTime);
  const endParts = toIstanbulParts(endTime);

  // Must start and end on the same Istanbul calendar day
  if (startParts.dateKey !== endParts.dateKey) {
    return false;
  }

  const daySchedule = schedules.find(
    (s) => s.isActive && s.dayOfWeek === startParts.dayOfWeek
  );
  if (!daySchedule) {
    return false;
  }

  return (
    startParts.minutesOfDay >= daySchedule.startMinute &&
    endParts.minutesOfDay <= daySchedule.endMinute
  );
}
