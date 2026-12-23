import { NextRequest, NextResponse } from "next/server";
import { getAvailableSlots } from "@/lib/services/appointments";
import { handleApiError } from "@/lib/http";
import { AppError } from "@/lib/errors";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const therapistId = req.nextUrl.searchParams.get("therapistId");
    const dateStr = req.nextUrl.searchParams.get("date");

    if (!therapistId || !dateStr) {
      throw new AppError(
        400,
        "MISSING_QUERY_PARAMS",
        "'therapistId' ve 'date' (YYYY-MM-DD) sorgu parametreleri zorunludur."
      );
    }

    const result = await getAvailableSlots({ therapistId, dateStr });
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return handleApiError(err, "GET /api/slots");
  }
}
