import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { tenantContextFromRequest } from "@/lib/api/tenant-context";
import { isSameOriginRequest } from "@/lib/auth/http";
import { apiErrorResponse } from "@/lib/api/errors";
import { requirePermission } from "@/lib/permissions/policy";
import { ServiceConflictError, ServiceNotFoundError } from "@/lib/services/errors";
import {
  deleteSurveyLogo,
  MAX_SURVEY_LOGO_BYTES,
  prepareSurveyLogo,
  uploadSurveyLogo,
} from "@/lib/services/survey-logo";
import { idSchema } from "@/lib/validations/common";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ surveyId: string }> };

function companyIdFrom(request: Request) {
  const companyId = new URL(request.url).searchParams.get("companyId");
  if (!companyId) throw new ServiceNotFoundError("Company context");
  return idSchema.parse(companyId);
}

async function findCustomSurvey(surveyId: string, companyId: string) {
  const survey = await prisma.survey.findFirst({
    where: { id: surveyId, companyId, archivedAt: null, status: { not: "ARCHIVED" } },
    select: {
      id: true,
      brandingLogoUrl: true,
      revisions: { orderBy: { version: "desc" }, take: 1, select: { type: true } },
    },
  });
  if (!survey) throw new ServiceNotFoundError("Survey");
  if (!survey.revisions[0] || survey.revisions[0].type === "NPS") {
    throw new ServiceConflictError("Logotipo personalizado está disponível somente para pesquisas não NPS.");
  }
  return survey;
}

export async function POST(request: Request, { params }: RouteContext) {
  try {
    if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
    const [{ surveyId: rawSurveyId }, companyId] = await Promise.all([
      params,
      Promise.resolve(companyIdFrom(request)),
    ]);
    const surveyId = idSchema.parse(rawSurveyId);
    const context = await tenantContextFromRequest(request, companyId);
    requirePermission(context.role, "surveys:write");
    const survey = await findCustomSurvey(surveyId, context.companyId);
    if (!process.env.BLOB_READ_WRITE_TOKEN) {
      return NextResponse.json({ error: "O armazenamento de logotipos não está configurado." }, { status: 503 });
    }

    const contentLength = Number(request.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > MAX_SURVEY_LOGO_BYTES + 64 * 1024) {
      return NextResponse.json({ error: "O logotipo deve ter no máximo 2 MB." }, { status: 413 });
    }

    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Selecione um arquivo de logotipo." }, { status: 400 });
    }

    let prepared: ReturnType<typeof prepareSurveyLogo>;
    try {
      prepared = prepareSurveyLogo(file.name, file.type, Buffer.from(await file.arrayBuffer()));
    } catch (error) {
      return NextResponse.json(
        { error: error instanceof Error ? error.message : "O arquivo de logotipo é inválido." },
        { status: 400 },
      );
    }

    const newUrl = await uploadSurveyLogo(survey.id, prepared);
    try {
      const updated = await prisma.survey.updateMany({
        where: { id: survey.id, companyId: context.companyId, archivedAt: null, status: { not: "ARCHIVED" } },
        data: { brandingLogoUrl: newUrl },
      });
      if (updated.count !== 1) throw new ServiceNotFoundError("Survey");
    } catch (error) {
      let cleanupWarning = false;
      try {
        await deleteSurveyLogo(newUrl);
      } catch {
        cleanupWarning = true;
      }
      if (cleanupWarning) {
        return NextResponse.json({ error: "Não foi possível salvar o logotipo; a limpeza do arquivo temporário também falhou." }, { status: 500 });
      }
      throw error;
    }

    let cleanupWarning = false;
    if (survey.brandingLogoUrl && survey.brandingLogoUrl !== newUrl) {
      try {
        cleanupWarning = !(await deleteSurveyLogo(survey.brandingLogoUrl));
      } catch {
        cleanupWarning = true;
      }
    }
    return NextResponse.json({ brandingLogoUrl: newUrl, cleanupWarning });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(request: Request, { params }: RouteContext) {
  try {
    if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
    const [{ surveyId: rawSurveyId }, companyId] = await Promise.all([
      params,
      Promise.resolve(companyIdFrom(request)),
    ]);
    const surveyId = idSchema.parse(rawSurveyId);
    const context = await tenantContextFromRequest(request, companyId);
    requirePermission(context.role, "surveys:write");
    const survey = await findCustomSurvey(surveyId, context.companyId);
    const updated = await prisma.survey.updateMany({
      where: { id: survey.id, companyId: context.companyId },
      data: { brandingLogoUrl: null },
    });
    if (updated.count !== 1) throw new ServiceNotFoundError("Survey");

    let cleanupWarning = false;
    if (survey.brandingLogoUrl) {
      try {
        cleanupWarning = !(await deleteSurveyLogo(survey.brandingLogoUrl));
      } catch {
        cleanupWarning = true;
      }
    }
    return NextResponse.json({ removed: true, cleanupWarning });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
