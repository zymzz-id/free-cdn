import { NextResponse } from "next/server";

/** Typed API error: an HTTP status plus a stable machine-readable code. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message?: string) {
    super(message ?? code);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

/** Success envelope: `{ success: true, data }`. */
export function jsonOk<T>(data: T, status = 200): NextResponse {
  return NextResponse.json({ success: true, data }, { status });
}

/** Error envelope: `{ success: false, error: { code, message } }`. */
export function apiErrorResponse(err: unknown): NextResponse {
  if (err instanceof ApiError) {
    return NextResponse.json(
      {
        success: false,
        error: { code: err.code, message: err.message },
      },
      { status: err.status },
    );
  }
  const message =
    err instanceof Error ? err.message : "Internal server error";
  return NextResponse.json(
    {
      success: false,
      error: { code: "internal_error", message },
    },
    { status: 500 },
  );
}
