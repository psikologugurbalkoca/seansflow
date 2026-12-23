import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { NextRequest } from "next/server";
import {
  GET as getAppointments,
  POST as postAppointment,
} from "@/app/api/appointments/route";
import { GET as getSlots } from "@/app/api/slots/route";
import { PATCH as patchStatus } from "@/app/api/appointments/[id]/status/route";
import { POST as postNote } from "@/app/api/appointments/[id]/notes/route";
import { GET as getAnalytics } from "@/app/api/analytics/route";
import { closeDatabase, resetDatabaseForTests } from "@/db/client";
import { fromIstanbulDateAndMinutes, toIstanbulParts } from "@/lib/domain/rules";

function getFutureWorkingMondayDate(): string {
  const base = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  for (let i = 0; i < 14; i++) {
    const candidate = new Date(base.getTime() + i * 24 * 60 * 60 * 1000);
    const parts = toIstanbulParts(candidate);
    if (parts.dayOfWeek === 1) {
      return parts.dateKey;
    }
  }
  return toIstanbulParts(base).dateKey;
}

function jsonRequest(url: string, method: string, body?: unknown): NextRequest {
  return new NextRequest(url, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

describe("SeansFlow API integration & concurrency tests", () => {
  beforeEach(async () => {
    await resetDatabaseForTests();
  });

  afterAll(async () => {
    await closeDatabase();
  });

  it("creates an appointment (201) and marks the slot unavailable", async () => {
    const dateStr = getFutureWorkingMondayDate();
    const startIso = fromIstanbulDateAndMinutes(dateStr, 605).toISOString(); // 10:05 TR (2nd grid slot after 09:00+65m)

    const res = await postAppointment(
      jsonRequest("http://localhost:3000/api/appointments", "POST", {
        therapistId: "th-ugur",
        clientId: "cl-ayse",
        startTime: startIso,
        sessionType: "online",
        actorRole: "client",
      })
    );

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.appointment.status).toBe("scheduled");
    expect(body.appointment.therapistId).toBe("th-ugur");

    const slotsRes = await getSlots(
      new NextRequest(
        `http://localhost:3000/api/slots?therapistId=th-ugur&date=${dateStr}`
      )
    );
    expect(slotsRes.status).toBe(200);
    const slotsBody = await slotsRes.json();
    const bookedSlot = slotsBody.slots.find(
      (s: { startTime: string }) => s.startTime === startIso
    );
    expect(bookedSlot).toBeDefined();
    expect(bookedSlot.available).toBe(false);
    expect(bookedSlot.reason).toBe("BOOKED");
  });

  it("prevents double-booking under parallel requests (one 201 Created, one 409 Conflict)", async () => {
    const dateStr = getFutureWorkingMondayDate();
    const startIso = fromIstanbulDateAndMinutes(dateStr, 665).toISOString(); // 11:05 TR

    const [res1, res2] = await Promise.all([
      postAppointment(
        jsonRequest("http://localhost:3000/api/appointments", "POST", {
          therapistId: "th-ugur",
          clientId: "cl-ayse",
          startTime: startIso,
          sessionType: "online",
          actorRole: "client",
        })
      ),
      postAppointment(
        jsonRequest("http://localhost:3000/api/appointments", "POST", {
          therapistId: "th-ugur",
          clientId: "cl-can",
          startTime: startIso,
          sessionType: "in_person",
          actorRole: "client",
        })
      ),
    ]);

    const statuses = [res1.status, res2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const conflictRes = res1.status === 409 ? res1 : res2;
    const conflictBody = await conflictRes.json();
    expect(conflictBody.error.code).toBe("SLOT_CONFLICT");

    const listRes = await getAppointments(
      new NextRequest(
        "http://localhost:3000/api/appointments?therapistId=th-ugur&status=scheduled"
      )
    );
    const listBody = await listRes.json();
    const matching = listBody.appointments.filter(
      (a: { startTime: string }) => a.startTime === startIso
    );
    expect(matching).toHaveLength(1);
  });

  it("rejects bookings that violate the mandatory 15-minute buffer (409 BUFFER_CONFLICT)", async () => {
    const dateStr = getFutureWorkingMondayDate();
    const firstStart = fromIstanbulDateAndMinutes(dateStr, 600); // 10:00 - 10:50
    const violatingStart = fromIstanbulDateAndMinutes(dateStr, 655); // 10:55 (only 5m buffer)
    const validNextStart = fromIstanbulDateAndMinutes(dateStr, 665); // 11:05 (15m buffer)

    const first = await postAppointment(
      jsonRequest("http://localhost:3000/api/appointments", "POST", {
        therapistId: "th-ugur",
        clientId: "cl-ayse",
        startTime: firstStart.toISOString(),
        sessionType: "online",
      })
    );
    expect(first.status).toBe(201);

    const bufferErr = await postAppointment(
      jsonRequest("http://localhost:3000/api/appointments", "POST", {
        therapistId: "th-ugur",
        clientId: "cl-can",
        startTime: violatingStart.toISOString(),
        sessionType: "online",
      })
    );
    expect(bufferErr.status).toBe(409);
    const errBody = await bufferErr.json();
    expect(errBody.error.code).toBe("BUFFER_CONFLICT");

    const validNext = await postAppointment(
      jsonRequest("http://localhost:3000/api/appointments", "POST", {
        therapistId: "th-ugur",
        clientId: "cl-can",
        startTime: validNextStart.toISOString(),
        sessionType: "online",
      })
    );
    expect(validNext.status).toBe(201);
  });

  it("rejects past date (400) and outside working hours (400)", async () => {
    const pastIso = new Date(Date.now() - 3600 * 1000).toISOString();
    const pastRes = await postAppointment(
      jsonRequest("http://localhost:3000/api/appointments", "POST", {
        therapistId: "th-ugur",
        clientId: "cl-ayse",
        startTime: pastIso,
      })
    );
    expect(pastRes.status).toBe(400);
    expect((await pastRes.json()).error.code).toBe("PAST_DATE_NOT_ALLOWED");

    const dateStr = getFutureWorkingMondayDate();
    const lateNightIso = fromIstanbulDateAndMinutes(dateStr, 1200).toISOString(); // 20:00 TR
    const lateRes = await postAppointment(
      jsonRequest("http://localhost:3000/api/appointments", "POST", {
        therapistId: "th-ugur",
        clientId: "cl-ayse",
        startTime: lateNightIso,
      })
    );
    expect(lateRes.status).toBe(400);
    expect((await lateRes.json()).error.code).toBe("OUTSIDE_WORKING_HOURS");
  });

  it("blocks client cancellation within 24h (422) but allows therapist override (200)", async () => {
    const clientCancel = await patchStatus(
      jsonRequest(
        "http://localhost:3000/api/appointments/apt-upcoming-soon/status",
        "PATCH",
        {
          status: "cancelled",
          actorRole: "client",
          cancelReason: "Plan değişikliği",
        }
      ),
      { params: Promise.resolve({ id: "apt-upcoming-soon" }) }
    );
    expect(clientCancel.status).toBe(422);
    expect((await clientCancel.json()).error.code).toBe(
      "CANCELLATION_WINDOW_VIOLATION"
    );

    const therapistCancel = await patchStatus(
      jsonRequest(
        "http://localhost:3000/api/appointments/apt-upcoming-soon/status",
        "PATCH",
        {
          status: "cancelled",
          actorRole: "therapist",
          cancelReason: "Acil durum - uzman onayı ile iptal edildi",
        }
      ),
      { params: Promise.resolve({ id: "apt-upcoming-soon" }) }
    );
    expect(therapistCancel.status).toBe(200);
    expect((await therapistCancel.json()).appointment.status).toBe("cancelled");
  });

  it("enforces role permissions on status updates and session notes, plus state machine lock", async () => {
    // Client cannot mark completed
    const forbiddenStatus = await patchStatus(
      jsonRequest(
        "http://localhost:3000/api/appointments/apt-upcoming-ugur/status",
        "PATCH",
        { status: "completed", actorRole: "client" }
      ),
      { params: Promise.resolve({ id: "apt-upcoming-ugur" }) }
    );
    expect(forbiddenStatus.status).toBe(403);

    // Therapist marks completed
    const okStatus = await patchStatus(
      jsonRequest(
        "http://localhost:3000/api/appointments/apt-upcoming-ugur/status",
        "PATCH",
        { status: "completed", actorRole: "therapist" }
      ),
      { params: Promise.resolve({ id: "apt-upcoming-ugur" }) }
    );
    expect(okStatus.status).toBe(200);

    // Completed session cannot transition to cancelled
    const invalidTransition = await patchStatus(
      jsonRequest(
        "http://localhost:3000/api/appointments/apt-upcoming-ugur/status",
        "PATCH",
        { status: "cancelled", actorRole: "therapist" }
      ),
      { params: Promise.resolve({ id: "apt-upcoming-ugur" }) }
    );
    expect(invalidTransition.status).toBe(422);
    expect((await invalidTransition.json()).error.code).toBe(
      "INVALID_STATUS_TRANSITION"
    );

    // Client cannot add clinical notes
    const forbiddenNote = await postNote(
      jsonRequest(
        "http://localhost:3000/api/appointments/apt-upcoming-ugur/notes",
        "POST",
        {
          authorId: "cl-ayse",
          actorRole: "client",
          summary: "Yetkisiz deneme özeti",
          followUpPlan: "Yetkisiz takip planı",
        }
      ),
      { params: Promise.resolve({ id: "apt-upcoming-ugur" }) }
    );
    expect(forbiddenNote.status).toBe(403);

    // Therapist adds clinical note
    const okNote = await postNote(
      jsonRequest(
        "http://localhost:3000/api/appointments/apt-upcoming-ugur/notes",
        "POST",
        {
          authorId: "th-ugur",
          actorRole: "therapist",
          summary: "BDT maruz bırakma çalışması başarıyla tamamlandı.",
          followUpPlan: "Bir sonraki hafta ev ödevi değerlendirilecek.",
        }
      ),
      { params: Promise.resolve({ id: "apt-upcoming-ugur" }) }
    );
    expect(okNote.status).toBe(201);
  });

  it("computes clinic occupancy and no-show analytics accurately", async () => {
    const res = await getAnalytics();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.totals.total).toBeGreaterThanOrEqual(9);
    expect(body.totals.completionRate + body.totals.noShowRate).toBe(100);
    expect(body.therapistMetrics).toHaveLength(3);
    expect(body.recentAuditLogs.length).toBeGreaterThan(0);
  });
});
