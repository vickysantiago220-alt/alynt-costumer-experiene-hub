import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/api/errors";
import { tenantContextFromRequest } from "@/lib/api/tenant-context";
import { prisma } from "@/lib/prisma";
import { ResponseIdentityService } from "@/lib/services/response-identity-service";
import { idSchema } from "@/lib/validations/common";

type RouteContext = { params: Promise<{ formId: string }> };

export async function GET(request: Request, { params }: RouteContext) {
  try {
    const { formId } = await params;
    const companyId = idSchema.parse(new URL(request.url).searchParams.get("companyId"));
    const context = await tenantContextFromRequest(request, companyId);
    const items = await new ResponseIdentityService(prisma).listPending(context, formId);
    return NextResponse.json({ reconciliations: items });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
