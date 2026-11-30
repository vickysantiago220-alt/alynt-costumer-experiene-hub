import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/api/errors";
import { tenantContextFromRequest } from "@/lib/api/tenant-context";
import { QuestionService, SurveyService } from "@/lib/services/tenant-services";
import { ServiceNotFoundError } from "@/lib/services/errors";
import { prisma } from "@/lib/prisma";
import { idSchema } from "@/lib/validations/common";

type RouteContext = { params: Promise<{ surveyId: string }> };

export async function GET(request: Request, { params }: RouteContext) {
  try {
    const { surveyId } = await params;
    const search = new URL(request.url).searchParams;
    const companyId = idSchema.parse(search.get("companyId"));
    const revisionId = idSchema.parse(search.get("revisionId"));
    const context = await tenantContextFromRequest(request, companyId);
    const survey = await new SurveyService(prisma).get(context, surveyId);
    if (!survey.revisions.some((revision) => revision.id === revisionId)) throw new ServiceNotFoundError("Survey revision");
    const questions = await new QuestionService(prisma).list(context, revisionId);
    return NextResponse.json({ questions });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
