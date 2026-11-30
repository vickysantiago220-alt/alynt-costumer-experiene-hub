import { ZodError } from "zod";
import { NextResponse } from "next/server";
import { TenantAccessDeniedError, UnauthorizedError } from "@/lib/tenancy/context";
import { ServiceConflictError, ServiceNotFoundError } from "@/lib/services/errors";

export function apiErrorResponse(error: unknown): NextResponse {
  if (error instanceof UnauthorizedError) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (error instanceof TenantAccessDeniedError || (error instanceof Error && error.name === "ForbiddenError")) {
    return NextResponse.json({ error: "Access denied" }, { status: 403 });
  }
  if (error instanceof ServiceNotFoundError) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (error instanceof ServiceConflictError) return NextResponse.json({ error: error.message }, { status: 409 });
  if (error instanceof ZodError) {
    const issues = error.issues.map(({ path, message, code }) => ({ path, message, code }));
    return NextResponse.json({ error: "Invalid request", issues }, { status: 400 });
  }
  return NextResponse.json({ error: "Internal server error" }, { status: 500 });
}
