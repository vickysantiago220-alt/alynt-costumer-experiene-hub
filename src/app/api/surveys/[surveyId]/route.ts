import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/api/errors";
import { tenantContextFromRequest } from "@/lib/api/tenant-context";
import { SurveyService } from "@/lib/services/tenant-services";
import { ServiceNotFoundError } from "@/lib/services/errors";
import { prisma } from "@/lib/prisma";
import { surveyDraftSchema } from "@/lib/validations/surveys";
import { idSchema } from "@/lib/validations/common";

type RouteContext = { params: Promise<{ surveyId: string }> };

function companyIdFrom(request: Request) {
  const companyId = new URL(request.url).searchParams.get("companyId");
  if (!companyId) throw new ServiceNotFoundError("Company context");
  return idSchema.parse(companyId);
}

export async function GET(request: Request, { params }: RouteContext) {
  try {
    const [{ surveyId }, companyId] = await Promise.all([params, Promise.resolve(companyIdFrom(request))]);
    const context = await tenantContextFromRequest(request, companyId);
    const survey = await new SurveyService(prisma).get(context, surveyId);
    return NextResponse.json({ survey });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function PATCH(request: Request, { params }: RouteContext) {
  try {
    const [{ surveyId }, companyId] = await Promise.all([params, Promise.resolve(companyIdFrom(request))]);
    const context = await tenantContextFromRequest(request, companyId);
    const draft = surveyDraftSchema.parse(await request.json());
    const survey = await new SurveyService(prisma).updateDraft(context, surveyId, draft);
    return NextResponse.json({ survey });
  } catch (error) {
    return apiErrorResponse(error);
  }
}


export async function DELETE(request: Request, { params }: RouteContext) {
  try {
    const [{ surveyId }, companyId] = await Promise.all([params, Promise.resolve(companyIdFrom(request))]);
    const context = await tenantContextFromRequest(request, companyId);
    const result = await new SurveyService(prisma).delete(context, surveyId);
    return NextResponse.json(result);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
