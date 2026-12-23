import { NextResponse } from "next/server";
import { checkDatabaseHealth } from "@/db/client";
import { log } from "@/lib/logger";

export const dynamic = "force-dynamic";

export async function GET() {
  const dbHealth = await checkDatabaseHealth();
  const payload = {
    status: dbHealth.ok ? "ok" : "degraded",
    service: "seansflow",
    version: "1.0.0",
    timestamp: new Date().toISOString(),
    database: {
      status: dbHealth.ok ? "connected" : "disconnected",
      driver: dbHealth.driver,
      latencyMs: dbHealth.latencyMs,
    },
  };

  if (!dbHealth.ok) {
    log("error", { event: "health_check_failed", error: dbHealth.error });
    return NextResponse.json(payload, { status: 503 });
  }

  return NextResponse.json(payload, { status: 200 });
}
