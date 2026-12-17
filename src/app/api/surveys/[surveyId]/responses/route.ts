import { NextResponse } from "next/server";
import { z } from "zod";
import { apiErrorResponse } from "@/lib/api/errors";
import { tenantContextFromRequest } from "@/lib/api/tenant-context";
import { prisma } from "@/lib/prisma";
import { SurveyAnalyticsService } from "@/lib/services/survey-analytics-service";
import { idSchema } from "@/lib/validations/common";

type RouteContext = { params: Promise<{ surveyId: string }> };
const audienceSchema = z.enum(["CONSULTORIA", "CLIENTE"]);

export async function GET(request: Request, { params }: RouteContext) {
  try {
    const [{ surveyId }, search] = await Promise.all([
      params,
      Promise.resolve(new URL(request.url).searchParams),
    ]);
    const companyId = idSchema.parse(search.get("companyId"));
    const cycleId = search.has("cycleId") ? idSchema.parse(search.get("cycleId")) : undefined;
    const audience = search.has("audience") ? audienceSchema.parse(search.get("audience")) : undefined;
    const context = await tenantContextFromRequest(request, companyId);
    const service = new SurveyAnalyticsService(prisma);
    const filters = { cycleId, audience };

    if (search.get("format") === "csv") {
      const csv = await service.exportCsv(context, surveyId, filters);
      return new Response(csv, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": "attachment; filename=\"respostas-pesquisa.csv\"",
          "Cache-Control": "no-store",
        },
      });
    }

    const report = await service.get(context, surveyId, filters);
    return NextResponse.json({
      survey: report.survey,
      filters: report.filters,
      totalParticipants: report.totalParticipants,
      totalAnswers: report.totalAnswers,
      participationByAudience: report.participationByAudience,
      questions: report.questions,
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
