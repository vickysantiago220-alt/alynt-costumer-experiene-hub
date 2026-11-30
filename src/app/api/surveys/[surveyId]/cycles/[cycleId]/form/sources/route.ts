import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/api/errors";
import { tenantContextFromRequest } from "@/lib/api/tenant-context";
import { prisma } from "@/lib/prisma";
import { SurveyFormService } from "@/lib/services/survey-form-service";
import { idSchema } from "@/lib/validations/common";

type RouteContext = { params: Promise<{ surveyId: string; cycleId: string }> };

export async function POST(request: Request, { params }: RouteContext) {
  try {
    const { surveyId, cycleId } = await params;
    const companyId = idSchema.parse(new URL(request.url).searchParams.get("companyId"));
    const context = await tenantContextFromRequest(request, companyId);
    const service = new SurveyFormService(prisma);
    const form = await service.getForCycle(context, cycleId, surveyId);
    const source = await service.addSource(context, form.id, await request.json());
    return NextResponse.json({ source }, { status: 201 });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
