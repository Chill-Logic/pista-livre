import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { isDomainError } from "@/core/shared/errors";

/**
 * Single place that turns thrown errors into HTTP responses, so every route
 * handler reports failures the same way (DRY). Unknown errors become 500 and
 * are logged; domain and validation errors keep their intended status.
 */
export function toErrorResponse(error: unknown): NextResponse {
  if (error instanceof ZodError) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", issues: error.issues },
      { status: 422 },
    );
  }

  if (isDomainError(error)) {
    return NextResponse.json(
      { error: error.code, message: error.message },
      { status: error.httpStatus },
    );
  }

  console.error("[unhandled]", error);
  return NextResponse.json(
    { error: "INTERNAL_ERROR", message: "Something went wrong" },
    { status: 500 },
  );
}
