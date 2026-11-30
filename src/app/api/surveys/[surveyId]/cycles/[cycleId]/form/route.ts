import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/api/errors";
import { tenantContextFromRequest } from "@/lib/api/tenant-context";
import { prisma } from "@/lib/prisma";
import { SurveyFormService } from "@/lib/services/survey-form-service";
import { idSchema } from "@/lib/validations/common";
import { surveyFormCreateSchema } from "@/lib/validations/survey-forms";

type RouteContext = { params: Promise<{ surveyId: string; cycleId: string }> };

export async function GET(request: Request, { params }: RouteContext) {
  try {
    const { surveyId, cycleId } = await params;
    const companyId = idSchema.parse(new URL(request.url).searchParams.get("companyId"));
    const context = await tenantContextFromRequest(request, companyId);
    const form = await new SurveyFormService(prisma).getForCycle(context, cycleId, surveyId);
    return NextResponse.json({ form });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(request: Request, { params }: RouteContext) {
  try {
    const { surveyId, cycleId } = await params;
    const companyId = idSchema.parse(new URL(request.url).searchParams.get("companyId"));
    const context = await tenantContextFromRequest(request, companyId);
    const input = surveyFormCreateSchema.parse(await request.json());
    const form = await new SurveyFormService(prisma).createForCycle(context, cycleId, input.name, surveyId);
    return NextResponse.json({ form }, { status: 201 });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
