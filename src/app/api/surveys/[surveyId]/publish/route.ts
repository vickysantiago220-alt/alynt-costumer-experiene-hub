import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/api/errors";
import { tenantContextFromRequest } from "@/lib/api/tenant-context";
import { SurveyService } from "@/lib/services/tenant-services";
import { prisma } from "@/lib/prisma";
import { idSchema } from "@/lib/validations/common";

type RouteContext = { params: Promise<{ surveyId: string }> };

export async function POST(request: Request, { params }: RouteContext) {
  try {
    const { surveyId } = await params;
    const companyId = idSchema.parse(new URL(request.url).searchParams.get("companyId"));
    const context = await tenantContextFromRequest(request, companyId);
    const survey = await new SurveyService(prisma).publish(context, surveyId);
    return NextResponse.json({ survey });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
