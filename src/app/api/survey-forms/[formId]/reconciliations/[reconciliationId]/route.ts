import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/api/errors";
import { tenantContextFromRequest } from "@/lib/api/tenant-context";
import { prisma } from "@/lib/prisma";
import { ResponseIdentityService } from "@/lib/services/response-identity-service";
import { idSchema } from "@/lib/validations/common";

type RouteContext = { params: Promise<{ formId: string; reconciliationId: string }> };

export async function POST(request: Request, { params }: RouteContext) {
  try {
    const { formId, reconciliationId } = await params;
    const companyId = idSchema.parse(new URL(request.url).searchParams.get("companyId"));
    const context = await tenantContextFromRequest(request, companyId);
    const result = await new ResponseIdentityService(prisma).resolve(context, reconciliationId, formId, await request.json());
    return NextResponse.json({ reconciliation: result });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
