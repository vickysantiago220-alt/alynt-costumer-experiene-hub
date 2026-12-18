import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createSurveyCsv, createSurveyXlsx } from "@/lib/services/survey-analytics-export";
import { identityFromRequest } from "@/lib/auth/session";
import { requireTenantContext } from "@/lib/tenancy/context";
import { requirePermission } from "@/lib/permissions/policy";
import { apiErrorResponse } from "@/lib/api/errors";
import { idSchema } from "@/lib/validations/common";

const analyticsQuerySchema = z.object({
  companyId: idSchema,
  surveyId: idSchema.optional(),
  type: z.enum(["NPS", "CSAT", "CES", "CUSTOM"]).optional(),
  status: z.enum(["DRAFT", "ACTIVE", "PAUSED", "ARCHIVED"]).optional(),
  projectId: idSchema.optional(),
  clientId: idSchema.optional(),
  audience: z.enum(["CONSULTORIA", "CLIENTE"]).optional(),
  dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  format: z.enum(["json", "csv", "xlsx"]).optional(),
  limit: z.coerce.number().int().min(1).max(5000).optional(),
  offset: z.coerce.number().int().min(0).optional(),
}).strict();

function answerText(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value === null || value === undefined) return "";
  return JSON.stringify(value);
}

function isTextType(type: string): boolean {
  return ["TEXT", "TEXT_SHORT", "TEXT_LONG"].includes(type);
}

function objectiveValues(type: string, value: unknown): string[] {
  if (type === "YES_NO" && typeof value === "boolean") return [value ? "Sim" : "Não"];
  if (type === "MULTIPLE_CHOICE" && Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string");
  }
  if (type === "MULTIPLE_CHOICE_GRID" && typeof value === "object" && value !== null && !Array.isArray(value)) {
    return Object.entries(value).flatMap(([row, selected]) =>
      (Array.isArray(selected) ? selected : [selected])
        .filter((item): item is string => typeof item === "string")
        .map((item) => `${row}: ${item}`)
    );
  }
  return [answerText(value)].filter(Boolean);
}

function gridRows(value: unknown): Array<{ row: string; alternative: string }> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return [];
  return Object.entries(value).flatMap(([row, selected]) =>
    (Array.isArray(selected) ? selected : [selected])
      .filter((item): item is string => typeof item === "string")
      .map((alternative) => ({ row, alternative }))
  );
}

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const input = analyticsQuerySchema.parse({
      companyId: params.get("companyId"),
      surveyId: params.get("surveyId") || undefined,
      type: params.get("type") || undefined,
      status: params.get("status") || undefined,
      projectId: params.get("projectId") || undefined,
      clientId: params.get("clientId") || undefined,
      audience: params.get("audience") || undefined,
      dateFrom: params.get("dateFrom") || undefined,
      dateTo: params.get("dateTo") || undefined,
      format: params.get("format") || "json",
      limit: params.get("limit") || undefined,
      offset: params.get("offset") || undefined,
    });

    const identity = identityFromRequest(request);
    const context = await requireTenantContext(prisma, identity, input.companyId);
    requirePermission(context.role, "responses:read");

    const surveys = await prisma.survey.findMany({
      where: {
        companyId: context.companyId,
        archivedAt: null,
        ...(input.surveyId ? { id: input.surveyId } : {}),
        ...(input.status ? { status: input.status } : {}),
        ...(input.type ? { revisions: { some: { status: "PUBLISHED", type: input.type } } } : {}),
      },
      select: {
        id: true,
        name: true,
        status: true,
        revisions: {
          where: { status: "PUBLISHED" },
          orderBy: { version: "desc" },
          take: 1,
          select: {
            id: true,
            type: true,
            targetAudience: true,
            sections: {
              orderBy: { position: "asc" },
              select: {
                id: true,
                title: true,
                position: true,
                questions: {
                  orderBy: { position: "asc" },
                  select: {
                    id: true,
                    text: true,
                    type: true,
                    position: true,
                    audience: true,
                  },
                },
              },
            },
          },
        },
      },
      orderBy: { name: "asc" },
    });

    const surveyIds = surveys.map((survey) => survey.id);
    const where: Record<string, unknown> = {
      companyId: context.companyId,
      ...(surveyIds.length ? { surveyId: { in: surveyIds } } : { surveyId: "__none__" }),
      ...(input.audience ? { respondentAudience: input.audience } : {}),
      ...(input.projectId ? { cycleId: input.projectId } : {}),
      ...(input.dateFrom || input.dateTo
        ? {
            submittedAt: {
              ...(input.dateFrom ? { gte: new Date(`${input.dateFrom}T00:00:00.000Z`) } : {}),
              ...(input.dateTo ? { lte: new Date(`${input.dateTo}T23:59:59.999Z`) } : {}),
            },
          }
        : {}),
      ...(input.clientId
        ? {
            OR: [
              { formScope: { is: { clientId: input.clientId } } },
              { cycleIntegration: { is: { cycle: { is: { clientId: input.clientId } } } } },
            ],
          }
        : {}),
    };

    const [totalResponses, responses, projects, clients] = await Promise.all([
      prisma.response.count({ where: where as never }),
      prisma.response.findMany({
        where: where as never,
        select: {
          id: true,
          surveyId: true,
          revisionId: true,
          respondentEmail: true,
          respondentAudience: true,
          submittedAt: true,
          formScope: {
            select: {
              id: true,
              name: true,
              clientId: true,
              client: { select: { id: true, name: true } },
              cycle: { select: { id: true, name: true, client: { select: { id: true, name: true } } } },
            },
          },
          cycleIntegration: {
            select: {
              cycle: { select: { id: true, name: true, client: { select: { id: true, name: true } } } },
            },
          },
          answersByScope: {
            select: {
              value: true,
              question: {
                select: {
                  id: true,
                  text: true,
                  type: true,
                  position: true,
                  audience: true,
                  section: { select: { id: true, title: true, position: true } },
                },
              },
            },
          },
        },
        orderBy: { submittedAt: "desc" },
        ...(input.format === "json" ? { take: input.limit ?? 100, skip: input.offset ?? 0 } : {}),
      }),
      prisma.surveyCycle.findMany({
        where: { companyId: context.companyId, archivedAt: null },
        select: { id: true, name: true, clientId: true },
        orderBy: { name: "asc" },
      }),
      prisma.client.findMany({
        where: { companyId: context.companyId, archivedAt: null },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }),
    ]);

    const surveyMap = new Map(surveys.map((survey) => [survey.id, survey]));
    const audienceCounts = new Map<string, number>();
    const surveyCounts = new Map<string, number>();
    const questionReports = new Map<string, {
      id: string;
      sectionId: string | null;
      section: string;
      text: string;
      type: string;
      audience: string;
      answerCount: number;
      distribution: Map<string, number>;
      textResponses: Array<{ value: unknown; submittedAt: Date; audience: string | null }>;
    }>();

    for (const response of responses) {
      const audience = response.respondentAudience ?? "NÃO_IDENTIFICADO";
      audienceCounts.set(audience, (audienceCounts.get(audience) ?? 0) + 1);
      const survey = surveyMap.get(response.surveyId);
      if (survey) surveyCounts.set(survey.id, (surveyCounts.get(survey.id) ?? 0) + 1);

      for (const answer of response.answersByScope) {
        const question = answer.question;
        const section = question.section;
        const key = question.id;
        if (!questionReports.has(key)) {
          questionReports.set(key, {
            id: question.id,
            sectionId: section?.id ?? null,
            section: section?.title ?? "Perguntas",
            text: question.text,
            type: question.type,
            audience: question.audience,
            answerCount: 0,
            distribution: new Map(),
            textResponses: [],
          });
        }
        const report = questionReports.get(key)!;
        report.answerCount += 1;
        if (isTextType(question.type)) {
          report.textResponses.push({
            value: answer.value,
            submittedAt: response.submittedAt,
            audience: response.respondentAudience,
          });
        } else {
          for (const value of objectiveValues(question.type, answer.value)) {
            report.distribution.set(value, (report.distribution.get(value) ?? 0) + 1);
          }
        }
      }
    }

    const sectionMap = new Map<string, { id: string | null; title: string; answerCount: number; questionCount: number }>();
    for (const report of questionReports.values()) {
      const section = sectionMap.get(report.section) ?? {
        id: report.sectionId,
        title: report.section,
        answerCount: 0,
        questionCount: 0,
      };
      section.answerCount += report.answerCount;
      section.questionCount += 1;
      sectionMap.set(report.section, section);
    }

    const openTextPatterns = new Map<string, number>();
    for (const report of questionReports.values()) {
      if (!isTextType(report.type)) continue;
      for (const item of report.textResponses) {
        const normalized = answerText(item.value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLocaleLowerCase();
        if (normalized) openTextPatterns.set(normalized, (openTextPatterns.get(normalized) ?? 0) + 1);
      }
    }

    const questions = [...questionReports.values()].map((report) => ({
      id: report.id,
      sectionId: report.sectionId,
      section: report.section,
      text: report.text,
      type: report.type,
      audience: report.audience,
      answerCount: report.answerCount,
      distribution: [...report.distribution.entries()]
        .map(([value, count]) => ({ value, count }))
        .sort((left, right) => left.value.localeCompare(right.value, "pt-BR", { numeric: true })),
      textResponses: report.textResponses,
    }));

    const publishedSurveys = surveys.filter((survey) =>
      survey.revisions.length > 0 && ["ACTIVE", "PAUSED"].includes(survey.status)
    ).length;

    const exportRows: Array<Record<string, string>> = [];
    for (const response of responses) {
      const survey = surveyMap.get(response.surveyId);
      const revision = survey?.revisions[0];
      const project = response.formScope?.cycle ?? response.cycleIntegration?.cycle;
      const client = response.formScope?.client ?? project?.client;
      for (const answer of response.answersByScope) {
        const section = answer.question.section?.title ?? "Perguntas";
        const grid = answer.question.type === "MULTIPLE_CHOICE_GRID" ? gridRows(answer.value) : [];
        if (grid.length) {
          for (const item of grid) {
            exportRows.push({
              Pesquisa: survey?.name ?? "",
              "Tipo de pesquisa": revision?.type ?? "",
              Projeto: project?.name ?? "",
              Cliente: client?.name ?? "",
              "Público respondente": response.respondentAudience ?? "Não identificado",
              Seção: section,
              Pergunta: answer.question.text,
              Linha: item.row,
              Resposta: item.alternative,
              "Data de envio": response.submittedAt.toISOString(),
            });
          }
        } else {
          exportRows.push({
            Pesquisa: survey?.name ?? "",
            "Tipo de pesquisa": revision?.type ?? "",
            Projeto: project?.name ?? "",
            Cliente: client?.name ?? "",
            "Público respondente": response.respondentAudience ?? "Não identificado",
            Seção: section,
            Pergunta: answer.question.text,
            Linha: "",
            Resposta: answerText(answer.value),
            "Data de envio": response.submittedAt.toISOString(),
          });
        }
      }
    }

    if (input.format === "csv") {
      const csv = createSurveyCsv(exportRows);
      return new Response(csv, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="dashboard-respostas.csv"',
          "Cache-Control": "no-store",
        },
      });
    }

    if (input.format === "xlsx") {
      const buffer = await createSurveyXlsx(exportRows);
      return new Response(buffer, {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": 'attachment; filename="dashboard-respostas.xlsx"',
          "Cache-Control": "no-store",
        },
      });
    }

    return NextResponse.json({
      indicators: {
        publishedSurveys,
        totalResponses,
        participationRate: null,
        participationNote: "Taxa de participação não calculada: o banco não fornece um denominador de convites únicos.",
      },
      surveyCounts: surveys.map((survey) => ({
        id: survey.id,
        name: survey.name,
        type: survey.revisions[0]?.type ?? null,
        status: survey.status,
        responses: surveyCounts.get(survey.id) ?? 0,
      })),
      audienceDistribution: [...audienceCounts.entries()].map(([audience, count]) => ({ audience, count })),
      sections: [...sectionMap.values()],
      questions,
      recurringOpenTextPatterns: [...openTextPatterns.entries()]
        .map(([value, count]) => ({ value, count }))
        .sort((left, right) => right.count - left.count || left.value.localeCompare(right.value, "pt-BR"))
        .slice(0, 20),
      responses: responses.map((response) => ({
        id: response.id,
        surveyId: response.surveyId,
        survey: surveyMap.get(response.surveyId)?.name ?? "",
        respondentEmail: response.respondentEmail,
        respondentAudience: response.respondentAudience,
        submittedAt: response.submittedAt,
        project: response.formScope?.cycle?.name ?? response.cycleIntegration?.cycle?.name ?? null,
        client: response.formScope?.client?.name ?? response.formScope?.cycle?.client?.name ?? response.cycleIntegration?.cycle?.client?.name ?? null,
        answers: response.answersByScope.map((answer) => ({
          questionId: answer.question.id,
          question: answer.question.text,
          type: answer.question.type,
          section: answer.question.section?.title ?? "Perguntas",
          value: answer.value,
        })),
      })),
      pagination: {
        total: totalResponses,
        limit: input.limit ?? 100,
        offset: input.offset ?? 0,
      },
      options: {
        surveys: surveys.map((survey) => ({ id: survey.id, name: survey.name, type: survey.revisions[0]?.type ?? null })),
        projects,
        clients,
      },
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
