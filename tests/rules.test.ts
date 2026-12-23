import { describe, it, expect } from "vitest";
import {
  detectAppointmentConflict,
  evaluateCancellationPolicy,
  formatMinutesToHHMM,
  fromIstanbulDateAndMinutes,
  isValidStatusTransition,
  isWithinWorkingSchedule,
  toIstanbulParts,
} from "@/lib/domain/rules";

describe("SeansFlow domain rules", () => {
  it("converts Istanbul local dates and minutes deterministically", () => {
    const dt = fromIstanbulDateAndMinutes("2027-01-11", 600); // Monday 10:00 TR
    const parts = toIstanbulParts(dt);
    expect(parts.dateKey).toBe("2027-01-11");
    expect(parts.dayOfWeek).toBe(1); // Monday
    expect(parts.minutesOfDay).toBe(600);
    expect(formatMinutesToHHMM(parts.minutesOfDay)).toBe("10:00");
  });

  it("detects direct overlap as SLOT_CONFLICT", () => {
    const existing = [
      {
        id: "apt-1",
        startTime: fromIstanbulDateAndMinutes("2027-01-11", 600), // 10:00-10:50
        endTime: fromIstanbulDateAndMinutes("2027-01-11", 650),
      },
    ];
    const result = detectAppointmentConflict(
      {
        startTime: fromIstanbulDateAndMinutes("2027-01-11", 620), // 10:20-11:10
        endTime: fromIstanbulDateAndMinutes("2027-01-11", 670),
      },
      existing,
      15
    );
    expect(result.hasConflict).toBe(true);
    expect(result.type).toBe("SLOT_CONFLICT");
    expect(result.conflictingAppointmentId).toBe("apt-1");
  });

  it("detects 15-minute mandatory buffer violation as BUFFER_CONFLICT", () => {
    const existing = [
      {
        id: "apt-1",
        startTime: fromIstanbulDateAndMinutes("2027-01-11", 600), // 10:00-10:50
        endTime: fromIstanbulDateAndMinutes("2027-01-11", 650),
      },
    ];
    // Starts at 10:55 (only 5 min gap, violating 15 min buffer)
    const afterViolation = detectAppointmentConflict(
      {
        startTime: fromIstanbulDateAndMinutes("2027-01-11", 655),
        endTime: fromIstanbulDateAndMinutes("2027-01-11", 705),
      },
      existing,
      15
    );
    expect(afterViolation.hasConflict).toBe(true);
    expect(afterViolation.type).toBe("BUFFER_CONFLICT");

    // Starts at 11:05 (exact 15 min gap -> allowed)
    const allowed = detectAppointmentConflict(
      {
        startTime: fromIstanbulDateAndMinutes("2027-01-11", 665),
        endTime: fromIstanbulDateAndMinutes("2027-01-11", 715),
      },
      existing,
      15
    );
    expect(allowed.hasConflict).toBe(false);
  });

  it("enforces valid appointment status state machine transitions", () => {
    expect(isValidStatusTransition("scheduled", "completed")).toBe(true);
    expect(isValidStatusTransition("scheduled", "cancelled")).toBe(true);
    expect(isValidStatusTransition("scheduled", "no_show")).toBe(true);
    expect(isValidStatusTransition("scheduled", "scheduled")).toBe(false);
    expect(isValidStatusTransition("completed", "cancelled")).toBe(false);
    expect(isValidStatusTransition("cancelled", "completed")).toBe(false);
    expect(isValidStatusTransition("no_show", "completed")).toBe(false);
  });

  it("enforces 24-hour cancellation policy for clients but allows therapist override", () => {
    const now = new Date("2027-01-10T10:00:00Z");
    const in10Hours = new Date("2027-01-10T20:00:00Z");
    const in30Hours = new Date("2027-01-11T16:00:00Z");

    const clientBlocked = evaluateCancellationPolicy({
      startTime: in10Hours,
      now,
      actorRole: "client",
      minCancelHours: 24,
    });
    expect(clientBlocked.allowed).toBe(false);

    const clientAllowed = evaluateCancellationPolicy({
      startTime: in30Hours,
      now,
      actorRole: "client",
      minCancelHours: 24,
    });
    expect(clientAllowed.allowed).toBe(true);

    const therapistOverride = evaluateCancellationPolicy({
      startTime: in10Hours,
      now,
      actorRole: "therapist",
      minCancelHours: 24,
    });
    expect(therapistOverride.allowed).toBe(true);
  });

  it("validates therapist working schedule boundaries", () => {
    const schedules = [
      { dayOfWeek: 1, startMinute: 540, endMinute: 1080, isActive: true }, // Mon 09:00-18:00
    ];

    expect(
      isWithinWorkingSchedule(
        fromIstanbulDateAndMinutes("2027-01-11", 540), // Mon 09:00
        fromIstanbulDateAndMinutes("2027-01-11", 590), // Mon 09:50
        schedules
      )
    ).toBe(true);

    expect(
      isWithinWorkingSchedule(
        fromIstanbulDateAndMinutes("2027-01-11", 1060), // Mon 17:40-18:30 exceeds 18:00
        fromIstanbulDateAndMinutes("2027-01-11", 1110),
        schedules
      )
    ).toBe(false);

    expect(
      isWithinWorkingSchedule(
        fromIstanbulDateAndMinutes("2027-01-10", 600), // Sunday (inactive)
        fromIstanbulDateAndMinutes("2027-01-10", 650),
        schedules
      )
    ).toBe(false);
  });
});
