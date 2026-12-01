import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { identityFromRequest } from "@/lib/auth/session";
import { requireTenantContext } from "@/lib/tenancy/context";
import { apiErrorResponse } from "@/lib/api/errors";
import { ActionPlanService } from "@/lib/services/tenant-services";
import { idSchema } from "@/lib/validations/common";

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const companyId = idSchema.parse(params.get("companyId"));

    const identity = identityFromRequest(request);
    const context = await requireTenantContext(prisma, identity, companyId);
    const plans = await new ActionPlanService(prisma).list(context);

    return NextResponse.json({ plans });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const companyId = idSchema.parse(params.get("companyId"));

    const identity = identityFromRequest(request);
    const context = await requireTenantContext(prisma, identity, companyId);
    const body = await request.json();

    const plan = await new ActionPlanService(prisma).create(context, body);

    return NextResponse.json({ plan }, { status: 201 });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
