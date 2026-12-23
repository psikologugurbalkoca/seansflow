import { describe, it, expect, afterAll } from "vitest";
import { GET as healthGet } from "@/app/health/route";
import { closeDatabase } from "@/db/client";

describe("GET /health", () => {
  afterAll(async () => {
    await closeDatabase();
  });

  it("returns 200 OK with database connected status", async () => {
    const res = await healthGet();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("ok");
    expect(body.service).toBe("seansflow");
    expect(body.database.status).toBe("connected");
    expect(typeof body.database.latencyMs).toBe("number");
  });
});
