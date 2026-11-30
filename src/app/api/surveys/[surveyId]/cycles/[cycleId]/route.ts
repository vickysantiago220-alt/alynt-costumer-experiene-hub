import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/api/errors";
import { tenantContextFromRequest } from "@/lib/api/tenant-context";
import { CycleService } from "@/lib/services/tenant-services";
import { prisma } from "@/lib/prisma";
import { cycleUpdateSchema } from "@/lib/validations/surveys";
import { idSchema } from "@/lib/validations/common";

type RouteContext = { params: Promise<{ cycleId: string }> };

export async function PATCH(request: Request, { params }: RouteContext) {
  try {
    const { cycleId } = await params;
    const companyId = idSchema.parse(new URL(request.url).searchParams.get("companyId"));
    const context = await tenantContextFromRequest(request, companyId);
    const input = cycleUpdateSchema.parse(await request.json());
    const cycle = await new CycleService(prisma).update(context, cycleId, input);
    return NextResponse.json({ cycle });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
