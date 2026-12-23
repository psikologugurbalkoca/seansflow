import { NextResponse } from "next/server";
import { getBootstrapData } from "@/lib/services/appointments";
import { handleApiError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const data = await getBootstrapData();
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return handleApiError(err, "GET /api/bootstrap");
  }
}
