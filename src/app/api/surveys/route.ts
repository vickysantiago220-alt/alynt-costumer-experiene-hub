import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { identityFromRequest } from "@/lib/auth/session";
import { requireTenantContext } from "@/lib/tenancy/context";
import { apiErrorResponse } from "@/lib/api/errors";
import { SurveyService } from "@/lib/services/tenant-services";
import { surveyCreateSchema, surveyListQuerySchema } from "@/lib/validations/surveys";

export async function GET(request: Request) {
  try {
    const raw = Object.fromEntries(new URL(request.url).searchParams.entries());
    const filters = surveyListQuerySchema.parse(raw);
    const identity = identityFromRequest(request);
    const companyId = surveyListQuerySchema.shape.companyId.parse(filters.companyId);
    if (!companyId) return NextResponse.json({ error: "Select a company context" }, { status: 400 });
    const context = await requireTenantContext(prisma, identity, companyId);
    const service = new SurveyService(prisma);
    const rows = (await service.list(context, filters))
      .filter((survey) => !filters.type || survey.revisions[0]?.type === filters.type);
    return NextResponse.json({ surveys: rows });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const data = surveyCreateSchema.parse(await request.json());
    const identity = identityFromRequest(request);
    const context = await requireTenantContext(prisma, identity, data.companyId);
    const { companyId: _companyId, ...draft } = data;
    const survey = await new SurveyService(prisma).create(context, draft);
    return NextResponse.json({ survey }, { status: 201 });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
