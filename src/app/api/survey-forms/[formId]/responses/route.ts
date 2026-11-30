import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/api/errors";
import { tenantContextFromRequest } from "@/lib/api/tenant-context";
import { prisma } from "@/lib/prisma";
import { ResponseIdentityService } from "@/lib/services/response-identity-service";
import { idSchema } from "@/lib/validations/common";

type RouteContext = { params: Promise<{ formId: string }> };

export async function POST(request: Request, { params }: RouteContext) {
  try {
    const { formId } = await params;
    const companyId = idSchema.parse(new URL(request.url).searchParams.get("companyId"));
    const context = await tenantContextFromRequest(request, companyId);
    const body = await request.json() as { formSourceId?: unknown; response?: unknown };
    if (typeof body.formSourceId !== "string" || body.response === undefined) {
      return NextResponse.json({ error: "formSourceId and response are required" }, { status: 400 });
    }
    const result = await new ResponseIdentityService(prisma).receive(context, formId, body.formSourceId, body.response);
    const status = result.status === "RECONCILIATION_PENDING" ? 202 : result.status === "CREATED" ? 201 : 200;
    return NextResponse.json(result, { status });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
