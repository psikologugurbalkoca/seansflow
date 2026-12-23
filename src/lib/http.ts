import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { isAppError } from "@/lib/errors";
import { log } from "@/lib/logger";

export function handleApiError(err: unknown, context: string): NextResponse {
  if (isAppError(err)) {
    log(err.statusCode >= 500 ? "error" : "warn", {
      event: "api_business_error",
      context,
      code: err.code,
      statusCode: err.statusCode,
    });
    return NextResponse.json(
      {
        error: {
          code: err.code,
          message: err.message,
          ...(err.details ? { details: err.details } : {}),
        },
      },
      { status: err.statusCode }
    );
  }

  if (err instanceof ZodError) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "İstek verisi doğrulama kurallarına uymuyor.",
          issues: err.issues.map((i) => ({
            path: i.path.join("."),
            message: i.message,
          })),
        },
      },
      { status: 400 }
    );
  }

  log("error", {
    event: "api_unhandled_error",
    context,
    message: err instanceof Error ? err.message : String(err),
  });

  return NextResponse.json(
    {
      error: {
        code: "INTERNAL_SERVER_ERROR",
        message: "Beklenmeyen bir sunucu hatası oluştu.",
      },
    },
    { status: 500 }
  );
}
