import type { PrismaClient } from "@prisma/client";
import type { TenantContext } from "@/lib/tenancy/context";
import { requirePermission } from "@/lib/permissions/policy";
import { ServiceNotFoundError } from "@/lib/services/errors";

type AnalyticsFilters = {
  cycleId?: string;
  audience?: "CONSULTORIA" | "CLIENTE";
};

function answerLabel(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return "";
  return JSON.stringify(value) ?? "";
}

function objectiveValues(type: string, value: unknown): string[] {
  if (type === "YES_NO" && typeof value === "boolean") return [value ? "Sim" : "Não"];
  if (type === "MULTIPLE_CHOICE" && Array.isArray(value)) {
    return value.filter((option): option is string => typeof option === "string");
  }
  if (type === "MULTIPLE_CHOICE_GRID" && typeof value === "object" && value !== null && !Array.isArray(value)) {
    return Object.entries(value).flatMap(([row, selected]) =>
      (Array.isArray(selected) ? selected : [selected])
        .filter((option): option is string => typeof option === "string")
        .map((option) => `${row}: ${option}`)
    );
  }
  return [answerLabel(value)];
}

function csvCell(value: unknown): string {
  const raw = answerLabel(value);
  const text = /^[\t\r\n=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${text.replaceAll('"', '""')}"`;
}

export class SurveyAnalyticsService {
  constructor(private readonly prisma: PrismaClient) {}

  async get(context: TenantContext, surveyId: string, filters: AnalyticsFilters = {}) {
    requirePermission(context.role, "responses:read");

    const survey = await this.prisma.survey.findFirst({
      where: { id: surveyId, companyId: context.companyId },
      select: {
        id: true,
        name: true,
        revisions: { where: { status: "PUBLISHED" }, select: { id: true } },
      },
    });
    if (!survey) throw new ServiceNotFoundError("Survey");

    const where = {
      companyId: context.companyId,
      surveyId,
      ...(filters.cycleId ? { cycleId: filters.cycleId } : {}),
      ...(filters.audience ? { respondentAudience: filters.audience } : {}),
    };

    const [responses, questions] = await Promise.all([
      this.prisma.response.findMany({
        where,
        select: {
          id: true,
          submittedAt: true,
          respondentEmail: true,
          respondentAudience: true,
          answersByScope: {
            select: {
              value: true,
              question: {
                select: { id: true, text: true, type: true, position: true, audience: true },
              },
            },
          },
        },
        orderBy: { submittedAt: "desc" },
      }),
      this.prisma.question.findMany({
        where: {
          companyId: context.companyId,
          surveyId,
          revisionId: { in: survey.revisions.map((revision) => revision.id) },
        },
        select: { id: true, text: true, type: true, position: true, audience: true },
        orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      }),
    ]);

    const answerRows = responses.flatMap((response) =>
      response.answersByScope.map((answer) => ({ response, answer }))
    );

    const questionReports = questions.map((question) => {
      const entries = answerRows.filter(({ answer }) => answer.question.id === question.id);
      const textQuestion = ["TEXT", "TEXT_SHORT", "TEXT_LONG"].includes(question.type);
      const distribution = new Map<string, number>();

      if (!textQuestion) {
        for (const { answer } of entries) {
          for (const label of objectiveValues(question.type, answer.value)) {
            distribution.set(label, (distribution.get(label) ?? 0) + 1);
          }
        }
      }

      return {
        ...question,
        answerCount: entries.length,
        objectiveDistribution: [...distribution.entries()]
          .map(([value, count]) => ({ value, count }))
          .sort((left, right) => left.value.localeCompare(right.value, "pt-BR", { numeric: true })),
        textResponses: textQuestion
          ? entries.map(({ response, answer }) => ({
              value: answer.value,
              submittedAt: response.submittedAt,
              audience: response.respondentAudience,
            }))
          : [],
      };
    });

    const audienceCounts = new Map<string, number>();
    for (const response of responses) {
      const label = response.respondentAudience ?? "NÃO_IDENTIFICADO";
      audienceCounts.set(label, (audienceCounts.get(label) ?? 0) + 1);
    }

    return {
      survey: { id: survey.id, name: survey.name },
      filters,
      totalParticipants: responses.length,
      totalAnswers: answerRows.length,
      participationByAudience: [...audienceCounts.entries()].map(([audience, count]) => ({ audience, count })),
      questions: questionReports,
      exportRows: responses,
    };
  }

  async exportCsv(context: TenantContext, surveyId: string, filters: AnalyticsFilters = {}) {
    const report = await this.get(context, surveyId, filters);
    const questionIds = report.questions.map((question) => question.id);

    const headers = [
      "ID resposta",
      "Data de envio",
      "Público respondente",
      "E-mail",
      ...report.questions.map((question) => question.text),
    ];

    const rows = report.exportRows.map((response) => {
      const values = new Map(response.answersByScope.map((answer) => [answer.question.id, answer.value]));

      return [
        response.id,
        response.submittedAt.toISOString(),
        response.respondentAudience ?? "Não identificado",
        response.respondentEmail ?? "",
        ...questionIds.map((questionId) => values.get(questionId) ?? ""),
      ].map(csvCell).join(",");
    });

    return `\uFEFF${[headers.map(csvCell).join(","), ...rows].join("\r\n")}`;
  }
}