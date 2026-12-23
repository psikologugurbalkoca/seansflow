import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { addSessionNote } from "@/lib/services/appointments";
import { handleApiError } from "@/lib/http";

export const dynamic = "force-dynamic";

const addNoteSchema = z.object({
  authorId: z.string().min(1),
  actorRole: z.enum(["therapist", "client", "admin"]).default("therapist"),
  summary: z.string().min(5, "Seans özeti en az 5 karakter olmalıdır.").max(2000),
  followUpPlan: z
    .string()
    .min(5, "Takip planı en az 5 karakter olmalıdır.")
    .max(1000),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json();
    const parsed = addNoteSchema.parse(body);

    const note = await addSessionNote({
      appointmentId: id,
      authorId: parsed.authorId,
      actorRole: parsed.actorRole,
      summary: parsed.summary,
      followUpPlan: parsed.followUpPlan,
    });

    return NextResponse.json(
      {
        note: {
          ...note,
          createdAt: note.createdAt.toISOString(),
        },
      },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err, "POST /api/appointments/[id]/notes");
  }
}
