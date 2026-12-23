import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  createAppointment,
  listEnrichedAppointments,
} from "@/lib/services/appointments";
import { handleApiError } from "@/lib/http";

export const dynamic = "force-dynamic";

const createAppointmentSchema = z.object({
  therapistId: z.string().min(1, "Danışman seçimi zorunludur."),
  clientId: z.string().min(1, "Danışan seçimi zorunludur."),
  startTime: z.string().datetime({ message: "ISO-8601 tarih/saat bekleniyor." }),
  durationMinutes: z.number().int().min(30).max(120).optional(),
  sessionType: z.enum(["online", "in_person"]).default("online"),
  actorRole: z.enum(["therapist", "client", "admin"]).default("client"),
});

export async function GET(req: NextRequest) {
  try {
    const therapistId = req.nextUrl.searchParams.get("therapistId") ?? undefined;
    const status = req.nextUrl.searchParams.get("status") ?? undefined;
    const list = await listEnrichedAppointments({ therapistId, status });
    return NextResponse.json({ appointments: list }, { status: 200 });
  } catch (err) {
    return handleApiError(err, "GET /api/appointments");
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = createAppointmentSchema.parse(body);

    const created = await createAppointment({
      therapistId: parsed.therapistId,
      clientId: parsed.clientId,
      startTime: new Date(parsed.startTime),
      durationMinutes: parsed.durationMinutes,
      sessionType: parsed.sessionType,
      actorRole: parsed.actorRole,
    });

    return NextResponse.json(
      {
        appointment: {
          ...created,
          startTime: created.startTime.toISOString(),
          endTime: created.endTime.toISOString(),
          createdAt: created.createdAt.toISOString(),
          updatedAt: created.updatedAt.toISOString(),
        },
      },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err, "POST /api/appointments");
  }
}
