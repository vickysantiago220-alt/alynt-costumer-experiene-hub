import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/api/errors";
import { tenantContextFromRequest } from "@/lib/api/tenant-context";
import { SurveyFormService } from "@/lib/services/survey-form-service";
import { prisma } from "@/lib/prisma";
import { directSurveyFormCreateSchema } from "@/lib/validations/survey-forms";
import { idSchema } from "@/lib/validations/common";

type RouteContext = { params: Promise<{ surveyId: string }> };

export async function POST(request: Request, { params }: RouteContext) {
  try {
    const { surveyId } = await params;
    const companyId = idSchema.parse(new URL(request.url).searchParams.get("companyId"));
    const context = await tenantContextFromRequest(request, companyId);
    const input = directSurveyFormCreateSchema.parse(await request.json());
    const form = await new SurveyFormService(prisma).createDirect(context, surveyId, input);
    return NextResponse.json({ form }, { status: 201 });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
