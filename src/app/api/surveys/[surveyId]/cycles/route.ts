import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/api/errors";
import { tenantContextFromRequest } from "@/lib/api/tenant-context";
import { CycleService, SurveyService } from "@/lib/services/tenant-services";
import { prisma } from "@/lib/prisma";
import { cycleCreateSchema } from "@/lib/validations/surveys";
import { idSchema } from "@/lib/validations/common";

type RouteContext = { params: Promise<{ surveyId: string }> };

export async function GET(request: Request, { params }: RouteContext) {
  try {
    const { surveyId } = await params;
    const companyId = idSchema.parse(new URL(request.url).searchParams.get("companyId"));
    const context = await tenantContextFromRequest(request, companyId);
    await new SurveyService(prisma).get(context, surveyId);
    const cycles = await new CycleService(prisma).list(context, surveyId);
    return NextResponse.json({ cycles });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(request: Request, { params }: RouteContext) {
  try {
    const { surveyId } = await params;
    const companyId = idSchema.parse(new URL(request.url).searchParams.get("companyId"));
    const context = await tenantContextFromRequest(request, companyId);
    const input = cycleCreateSchema.parse(await request.json());
    const cycle = await new CycleService(prisma).create(context, surveyId, input);
    return NextResponse.json({ cycle }, { status: 201 });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
