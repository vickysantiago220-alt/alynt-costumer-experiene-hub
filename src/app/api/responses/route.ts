import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { identityFromRequest } from "@/lib/auth/session";
import { requireTenantContext } from "@/lib/tenancy/context";
import { apiErrorResponse } from "@/lib/api/errors";
import { ResponseService } from "@/lib/services/tenant-services";
import { idSchema } from "@/lib/validations/common";

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const companyId = idSchema.parse(params.get("companyId"));
    const cycleIdParam = params.get("cycleId");
    const cycleId = cycleIdParam ? idSchema.parse(cycleIdParam) : undefined;

    const identity = identityFromRequest(request);
    const context = await requireTenantContext(prisma, identity, companyId);
    const responses = await new ResponseService(prisma).list(context, cycleId);

    return NextResponse.json({ responses });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
