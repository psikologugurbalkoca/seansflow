import { sql } from "drizzle-orm";
import type { AppDatabase } from "./client";
import {
  users,
  therapistSchedules,
  appointments,
  sessionNotes,
  auditLogs,
} from "./schema";
import {
  fromIstanbulDateAndMinutes,
  toIstanbulParts,
} from "@/lib/domain/rules";

function addDaysToIstanbulDate(base: Date, offsetDays: number): string {
  const shifted = new Date(base.getTime() + offsetDays * 24 * 60 * 60 * 1000);
  return toIstanbulParts(shifted).dateKey;
}

function findNextWorkingDate(
  base: Date,
  minOffsetDays: number,
  allowedDays: number[]
): string {
  for (let offset = minOffsetDays; offset <= minOffsetDays + 14; offset++) {
    const candidate = new Date(base.getTime() + offset * 24 * 60 * 60 * 1000);
    const parts = toIstanbulParts(candidate);
    if (allowedDays.includes(parts.dayOfWeek)) {
      return parts.dateKey;
    }
  }
  return addDaysToIstanbulDate(base, minOffsetDays);
}

export async function seedInitialData(db: AppDatabase): Promise<void> {
  const existing = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(users);

  if ((existing[0]?.count ?? 0) > 0) {
    return;
  }

  const now = new Date();

  await db
    .insert(users)
    .values([
      {
        id: "th-ugur",
        fullName: "Uzm. Psk. Uğur Balkoca",
        email: "ugur@seansflow.demo",
        role: "therapist",
        specialty: "Klinik Psikoloji & Bilişsel Davranışçı Terapi (BDT)",
      },
      {
        id: "th-elif",
        fullName: "Uzm. Psk. Elif Kaya",
        email: "elif@seansflow.demo",
        role: "therapist",
        specialty: "Çift ve Aile Terapisi",
      },
      {
        id: "th-mert",
        fullName: "Uzm. Psk. Mert Demir",
        email: "mert@seansflow.demo",
        role: "therapist",
        specialty: "EMDR & Travma Odaklı Terapi",
      },
      {
        id: "cl-ayse",
        fullName: "Ayşe Yılmaz",
        email: "ayse.yilmaz@demo.com",
        role: "client",
        specialty: null,
      },
      {
        id: "cl-can",
        fullName: "Can Öztürk",
        email: "can.ozturk@demo.com",
        role: "client",
        specialty: null,
      },
      {
        id: "cl-zeynep",
        fullName: "Zeynep Arslan",
        email: "zeynep.arslan@demo.com",
        role: "client",
        specialty: null,
      },
      {
        id: "cl-emre",
        fullName: "Emre Şahin",
        email: "emre.sahin@demo.com",
        role: "client",
        specialty: null,
      },
    ])
    .onConflictDoNothing();

  // Working schedules:
  // Uğur: Mon(1)-Sat(6), 09:00-18:00 (540-1080)
  // Elif: Mon(1)-Fri(5), 10:00-19:00 (600-1140)
  // Mert: Tue(2)-Sat(6), 09:00-17:00 (540-1020)
  const scheduleRows = [
    ...[1, 2, 3, 4, 5, 6].map((day) => ({
      id: `sch-ugur-${day}`,
      therapistId: "th-ugur",
      dayOfWeek: day,
      startMinute: 540,
      endMinute: 1080,
      isActive: true,
    })),
    ...[1, 2, 3, 4, 5].map((day) => ({
      id: `sch-elif-${day}`,
      therapistId: "th-elif",
      dayOfWeek: day,
      startMinute: 600,
      endMinute: 1140,
      isActive: true,
    })),
    ...[2, 3, 4, 5, 6].map((day) => ({
      id: `sch-mert-${day}`,
      therapistId: "th-mert",
      dayOfWeek: day,
      startMinute: 540,
      endMinute: 1020,
      isActive: true,
    })),
  ];

  await db.insert(therapistSchedules).values(scheduleRows).onConflictDoNothing();

  // Compute deterministic past & future dates relative to "now"
  const pastDay1 = addDaysToIstanbulDate(now, -5);
  const pastDay2 = addDaysToIstanbulDate(now, -3);
  const pastDay3 = addDaysToIstanbulDate(now, -2);
  const pastDay4 = addDaysToIstanbulDate(now, -1);

  // One appointment guaranteed within <24 hours (10 hours from now) for demonstrating 24h cancellation policy (422)
  const nearFutureStart = new Date(now.getTime() + 10 * 60 * 60 * 1000);
  const nearFutureEnd = new Date(nearFutureStart.getTime() + 50 * 60 * 1000);

  // Upcoming appointments on guaranteed working days (2-3 days ahead)
  const futureUgurDate = findNextWorkingDate(now, 2, [1, 2, 3, 4, 5, 6]);
  const futureElifDate = findNextWorkingDate(now, 2, [1, 2, 3, 4, 5]);
  const futureMertDate = findNextWorkingDate(now, 3, [2, 3, 4, 5, 6]);

  await db
    .insert(appointments)
    .values([
      {
        id: "apt-past-1",
        therapistId: "th-ugur",
        clientId: "cl-ayse",
        startTime: fromIstanbulDateAndMinutes(pastDay1, 600), // 10:00
        endTime: fromIstanbulDateAndMinutes(pastDay1, 650), // 10:50
        sessionType: "online",
        status: "completed",
      },
      {
        id: "apt-past-2",
        therapistId: "th-ugur",
        clientId: "cl-can",
        startTime: fromIstanbulDateAndMinutes(pastDay2, 690), // 11:30
        endTime: fromIstanbulDateAndMinutes(pastDay2, 740), // 12:20
        sessionType: "in_person",
        status: "completed",
      },
      {
        id: "apt-past-3",
        therapistId: "th-elif",
        clientId: "cl-zeynep",
        startTime: fromIstanbulDateAndMinutes(pastDay3, 840), // 14:00
        endTime: fromIstanbulDateAndMinutes(pastDay3, 890), // 14:50
        sessionType: "online",
        status: "no_show",
      },
      {
        id: "apt-past-4",
        therapistId: "th-mert",
        clientId: "cl-emre",
        startTime: fromIstanbulDateAndMinutes(pastDay4, 600), // 10:00
        endTime: fromIstanbulDateAndMinutes(pastDay4, 650), // 10:50
        sessionType: "in_person",
        status: "cancelled",
        cancelReason: "Danışan 36 saat önceden erteleme talep etti.",
      },
      {
        id: "apt-past-5",
        therapistId: "th-elif",
        clientId: "cl-ayse",
        startTime: fromIstanbulDateAndMinutes(pastDay4, 900), // 15:00
        endTime: fromIstanbulDateAndMinutes(pastDay4, 950), // 15:50
        sessionType: "online",
        status: "completed",
      },
      {
        id: "apt-upcoming-soon",
        therapistId: "th-ugur",
        clientId: "cl-zeynep",
        startTime: nearFutureStart,
        endTime: nearFutureEnd,
        sessionType: "online",
        status: "scheduled",
      },
      {
        id: "apt-upcoming-ugur",
        therapistId: "th-ugur",
        clientId: "cl-ayse",
        startTime: fromIstanbulDateAndMinutes(futureUgurDate, 600), // 10:00
        endTime: fromIstanbulDateAndMinutes(futureUgurDate, 650), // 10:50
        sessionType: "in_person",
        status: "scheduled",
      },
      {
        id: "apt-upcoming-elif",
        therapistId: "th-elif",
        clientId: "cl-can",
        startTime: fromIstanbulDateAndMinutes(futureElifDate, 660), // 11:00
        endTime: fromIstanbulDateAndMinutes(futureElifDate, 710), // 11:50
        sessionType: "online",
        status: "scheduled",
      },
      {
        id: "apt-upcoming-mert",
        therapistId: "th-mert",
        clientId: "cl-emre",
        startTime: fromIstanbulDateAndMinutes(futureMertDate, 780), // 13:00
        endTime: fromIstanbulDateAndMinutes(futureMertDate, 830), // 13:50
        sessionType: "in_person",
        status: "scheduled",
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(sessionNotes)
    .values([
      {
        id: "note-1",
        appointmentId: "apt-past-1",
        authorId: "th-ugur",
        summary:
          "İlk değerlendirme tamamlandı. Kaygı tetikleyicileri ve bilişsel yeniden yapılandırma çerçevesi paylaşıldı.",
        followUpPlan:
          "Haftalık düşünce kaydı formu doldurulacak; sonraki seansta nefes egzersizi gözden geçirilecek.",
      },
      {
        id: "note-2",
        appointmentId: "apt-past-2",
        authorId: "th-ugur",
        summary:
          "İş stresi ve uyku hijyeni üzerine çalışıldı. Akşam rutininde belirgin iyileşme raporlandı.",
        followUpPlan:
          "Sınır koyma pratikleri için 2 haftalık gözlem planlandı.",
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(auditLogs)
    .values([
      {
        id: "log-1",
        appointmentId: "apt-past-1",
        actorRole: "therapist",
        action: "STATUS_CHANGED",
        detail: "Seans durumu 'scheduled' -> 'completed' olarak güncellendi.",
      },
      {
        id: "log-2",
        appointmentId: "apt-past-3",
        actorRole: "therapist",
        action: "STATUS_CHANGED",
        detail: "Danışan katılım sağlamadığı için 'no_show' olarak işaretlendi.",
      },
    ])
    .onConflictDoNothing();
}
