import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { identityFromRequest } from "@/lib/auth/session";
import { requireTenantContext } from "@/lib/tenancy/context";
import { apiErrorResponse } from "@/lib/api/errors";
import { idSchema } from "@/lib/validations/common";

type NumericAnswer = {
  value: unknown;
  question: {
    type: "NPS" | "CSAT" | "CES";
    minValue: unknown;
    maxValue: unknown;
  };
};

function numericValue(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return value;
}

export async function GET(request: Request) {
  try {
    const search = new URL(request.url).searchParams;
    const companyIdParam = search.get("companyId");
    const identity = identityFromRequest(request);

    if (!companyIdParam) {
      return NextResponse.json(
        { error: "Select a company context" },
        { status: 400 },
      );
    }

    const context = await requireTenantContext(
      prisma,
      identity,
      idSchema.parse(companyIdParam),
    );

    const productionCycles = await prisma.surveyCycle.findMany({
      where: {
        companyId: context.companyId,
        environment: "PRODUCTION",
        archivedAt: null,
      },
      select: { id: true },
    });

    const productionCycleIds = productionCycles.map((cycle) => cycle.id);

    const [surveys, cycles, responses, openActionPlans, metricAnswers] =
      await Promise.all([
        prisma.survey.count({
          where: {
            companyId: context.companyId,
            archivedAt: null,
          },
        }),
        prisma.surveyCycle.count({
          where: {
            companyId: context.companyId,
            environment: "PRODUCTION",
            archivedAt: null,
            status: "OPEN",
          },
        }),
        prisma.response.count({
          where: {
            companyId: context.companyId,
            cycleId: { in: productionCycleIds },
          },
        }),
        prisma.actionPlan.count({
          where: {
            companyId: context.companyId,
            responseCycleId: { in: productionCycleIds },
            archivedAt: null,
            status: { in: ["OPEN", "IN_PROGRESS", "BLOCKED"] },
          },
        }),
        prisma.responseAnswer.findMany({
          where: {
            companyId: context.companyId,
            cycleId: { in: productionCycleIds },
            question: {
              is: { type: { in: ["NPS", "CSAT", "CES"] } },
            },
          },
          select: {
            value: true,
            question: {
              select: {
                type: true,
                minValue: true,
                maxValue: true,
              },
            },
          },
        }),
      ]);

    const answers = metricAnswers as NumericAnswer[];

    const npsScores = answers
      .filter((answer) => answer.question.type === "NPS")
      .map((answer) => numericValue(answer.value))
      .filter(
        (value): value is number =>
          value !== null &&
          Number.isInteger(value) &&
          value >= 0 &&
          value <= 10,
      );

    const promoters = npsScores.filter((score) => score >= 9).length;
    const passives = npsScores.filter(
      (score) => score >= 7 && score <= 8,
    ).length;
    const detractors = npsScores.filter((score) => score <= 6).length;
    const npsTotal = npsScores.length;

    const nps = {
      score:
        npsTotal > 0
          ? Math.round(((promoters - detractors) / npsTotal) * 100)
          : null,
      total: npsTotal,
      promoters,
      passives,
      detractors,
    };

    const csatAnswers = answers
      .filter((answer) => answer.question.type === "CSAT")
      .map((answer) => ({
        value: numericValue(answer.value),
        min: numericValue(Number(answer.question.minValue)),
        max: numericValue(Number(answer.question.maxValue)),
      }))
      .filter(
        (answer) =>
          answer.value !== null &&
          answer.min !== null &&
          answer.max !== null &&
          answer.min < answer.max &&
          answer.value >= answer.min &&
          answer.value <= answer.max,
      );

    const csatSatisfied = csatAnswers.filter(
      (answer) => answer.value! >= answer.min! + (answer.max! - answer.min!) * 0.75,
    ).length;

    const csat = {
      score:
        csatAnswers.length > 0
          ? Math.round((csatSatisfied / csatAnswers.length) * 100)
          : null,
      total: csatAnswers.length,
      satisfied: csatSatisfied,
      unsatisfied: csatAnswers.length - csatSatisfied,
    };

    const cesAnswers = answers
      .filter((answer) => answer.question.type === "CES")
      .map((answer) => ({
        value: numericValue(answer.value),
        min: numericValue(Number(answer.question.minValue)),
        max: numericValue(Number(answer.question.maxValue)),
      }))
      .filter(
        (answer) =>
          answer.value !== null &&
          answer.min !== null &&
          answer.max !== null &&
          answer.min < answer.max &&
          answer.value >= answer.min &&
          answer.value <= answer.max,
      );

    const cesTotal = cesAnswers.length;
    const cesAverage =
      cesTotal > 0
        ? Math.round(
            (cesAnswers.reduce((sum, answer) => sum + answer.value!, 0) /
              cesTotal) *
              10,
          ) / 10
        : null;

    const cesDistribution = cesAnswers.reduce<Record<string, number>>(
      (distribution, answer) => {
        const key = String(answer.value);
        distribution[key] = (distribution[key] ?? 0) + 1;
        return distribution;
      },
      {},
    );

    const ces = {
      average: cesAverage,
      total: cesTotal,
      distribution: cesDistribution,
    };

    return NextResponse.json(
      {
        surveys,
        openCycles: cycles,
        responses,
        openActionPlans,
        nps,
        csat,
        ces,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return apiErrorResponse(error);
  }
}
