import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { updateAppointmentStatus } from "@/lib/services/appointments";
import { handleApiError } from "@/lib/http";

export const dynamic = "force-dynamic";

const updateStatusSchema = z.object({
  status: z.enum(["completed", "cancelled", "no_show"]),
  actorRole: z.enum(["therapist", "client", "admin"]).default("therapist"),
  cancelReason: z.string().max(300).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json();
    const parsed = updateStatusSchema.parse(body);

    const updated = await updateAppointmentStatus({
      appointmentId: id,
      status: parsed.status,
      actorRole: parsed.actorRole,
      cancelReason: parsed.cancelReason,
    });

    return NextResponse.json(
      {
        appointment: {
          ...updated,
          startTime: updated.startTime.toISOString(),
          endTime: updated.endTime.toISOString(),
          createdAt: updated.createdAt.toISOString(),
          updatedAt: updated.updatedAt.toISOString(),
        },
      },
      { status: 200 }
    );
  } catch (err) {
    return handleApiError(err, "PATCH /api/appointments/[id]/status");
  }
}
