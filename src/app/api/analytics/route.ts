import { NextResponse } from "next/server";
import { getAnalyticsSummary } from "@/lib/services/appointments";
import { handleApiError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const analytics = await getAnalyticsSummary();
    return NextResponse.json(analytics, { status: 200 });
  } catch (err) {
    return handleApiError(err, "GET /api/analytics");
  }
}
