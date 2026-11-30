import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { identityFromRequest } from "@/lib/auth/session";
import { requireTenantContext } from "@/lib/tenancy/context";
import { apiErrorResponse } from "@/lib/api/errors";
import { idSchema } from "@/lib/validations/common";

function validNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : null;
}

function calculateMetrics(answers: Array<{
  value: unknown;
  question: {
    type: string;
    minValue: unknown;
    maxValue: unknown;
  };
}>) {
  const npsScores = answers
    .filter((answer) => answer.question.type === "NPS")
    .map((answer) => validNumber(answer.value))
    .filter((value): value is number =>
      value !== null &&
      Number.isInteger(value) &&
      value >= 0 &&
      value <= 10
    );

  const promoters = npsScores.filter((value) => value >= 9).length;
  const passives = npsScores.filter((value) => value >= 7 && value <= 8).length;
  const detractors = npsScores.filter((value) => value <= 6).length;

  const csatAnswers = answers
    .filter((answer) => answer.question.type === "CSAT")
    .map((answer) => ({
      value: validNumber(answer.value),
      min: validNumber(answer.question.minValue),
      max: validNumber(answer.question.maxValue),
    }))
    .filter((answer) =>
      answer.value !== null &&
      answer.min !== null &&
      answer.max !== null &&
      answer.min < answer.max &&
      answer.value >= answer.min &&
      answer.value <= answer.max
    );

  const satisfied = csatAnswers.filter(
    (answer) => answer.value! >= answer.min! + (answer.max! - answer.min!) * 0.75
  ).length;

  const cesAnswers = answers
    .filter((answer) => answer.question.type === "CES")
    .map((answer) => ({
      value: validNumber(answer.value),
      min: validNumber(answer.question.minValue),
      max: validNumber(answer.question.maxValue),
    }))
    .filter((answer) =>
      answer.value !== null &&
      answer.min !== null &&
      answer.max !== null &&
      answer.min < answer.max &&
      answer.value >= answer.min &&
      answer.value <= answer.max
    );

  const cesDistribution = cesAnswers.reduce<Record<string, number>>(
    (result, answer) => {
      const key = String(answer.value);
      result[key] = (result[key] ?? 0) + 1;
      return result;
    },
    {}
  );

  return {
    nps: {
      score: npsScores.length
        ? Math.round(((promoters - detractors) / npsScores.length) * 100)
        : null,
      total: npsScores.length,
      promoters,
      passives,
      detractors,
    },
    csat: {
      score: csatAnswers.length
        ? Math.round((satisfied / csatAnswers.length) * 100)
        : null,
      total: csatAnswers.length,
      satisfied,
      unsatisfied: csatAnswers.length - satisfied,
    },
    ces: {
      average: cesAnswers.length
        ? Math.round(
            (cesAnswers.reduce((sum, answer) => sum + answer.value!, 0) /
              cesAnswers.length) * 10
          ) / 10
        : null,
      total: cesAnswers.length,
      distribution: cesDistribution,
    },
  };
}

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const companyIdParam = params.get("companyId");

    if (!companyIdParam) {
      return NextResponse.json(
        { error: "Select a company context" },
        { status: 400 }
      );
    }

    const identity = identityFromRequest(request);
    const context = await requireTenantContext(
      prisma,
      identity,
      idSchema.parse(companyIdParam)
    );

    const cycleA = params.get("cycleA");
    const cycleB = params.get("cycleB");

    const baseWhere = {
      companyId: context.companyId,
      environment: "PRODUCTION" as const,
      archivedAt: null,
    };

    if (!cycleA && !cycleB) {
      const cycles = await prisma.surveyCycle.findMany({
        where: baseWhere,
        select: {
          id: true,
          name: true,
          year: true,
          startsAt: true,
          endsAt: true,
          status: true,
          surveyId: true,
          survey: { select: { name: true } },
        },
        orderBy: [{ startsAt: "asc" }, { createdAt: "asc" }],
      });

      if (params.get("history") !== "1") {
        return NextResponse.json({ cycles });
      }

      const cycleIds = cycles.map((cycle) => cycle.id);

      const [answers, responseCounts] = await Promise.all([
        cycleIds.length
          ? prisma.responseAnswer.findMany({
              where: {
                companyId: context.companyId,
                cycleId: { in: cycleIds },
                question: {
                  is: { type: { in: ["NPS", "CSAT", "CES"] } },
                },
              },
              select: {
                cycleId: true,
                value: true,
                question: {
                  select: {
                    type: true,
                    minValue: true,
                    maxValue: true,
                  },
                },
              },
            })
          : Promise.resolve([]),
        Promise.all(
          cycleIds.map((cycleId) =>
            prisma.response.count({
              where: {
                companyId: context.companyId,
                cycleId,
              },
            })
          )
        ),
      ]);

      const history = cycles.map((cycle, index) => {
        const cycleAnswers = answers
          .filter((answer) => answer.cycleId === cycle.id)
          .map((answer) => ({
            value: answer.value,
            question: answer.question,
          }));

        const metrics = calculateMetrics(cycleAnswers);

        return {
          cycleId: cycle.id,
          label: `${cycle.name} (${cycle.year})`,
          startsAt: cycle.startsAt,
          endsAt: cycle.endsAt,
          status: cycle.status,
          responses: responseCounts[index],
          metrics,
        };
      });

      return NextResponse.json({ cycles, history });
    }

    if (!cycleA || !cycleB || cycleA === cycleB) {
      return NextResponse.json(
        { error: "Selecione dois ciclos diferentes." },
        { status: 400 }
      );
    }

    const selectedIds = [
      idSchema.parse(cycleA),
      idSchema.parse(cycleB),
    ];

    const cycles = await prisma.surveyCycle.findMany({
      where: {
        ...baseWhere,
        id: { in: selectedIds },
      },
      select: {
        id: true,
        name: true,
        year: true,
        startsAt: true,
        endsAt: true,
        surveyId: true,
        survey: { select: { name: true } },
      },
    });

    if (cycles.length !== 2) {
      return NextResponse.json(
        { error: "Um ou mais ciclos não estão disponíveis para comparação." },
        { status: 404 }
      );
    }

    if (cycles[0].surveyId !== cycles[1].surveyId) {
      return NextResponse.json(
        { error: "Compare somente ciclos da mesma pesquisa." },
        { status: 400 }
      );
    }

    const [answers, responseCounts] = await Promise.all([
      prisma.responseAnswer.findMany({
        where: {
          companyId: context.companyId,
          cycleId: { in: selectedIds },
          question: {
            is: { type: { in: ["NPS", "CSAT", "CES"] } },
          },
        },
        select: {
          cycleId: true,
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
      Promise.all(
        selectedIds.map((cycleId) =>
          prisma.response.count({
            where: {
              companyId: context.companyId,
              cycleId,
            },
          })
        )
      ),
    ]);

    const cyclesById = new Map(cycles.map((cycle) => [cycle.id, cycle]));

    const comparison = selectedIds.map((cycleId, index) => {
      const cycle = cyclesById.get(cycleId);

      if (!cycle) {
        throw new Error("Ciclo selecionado não encontrado.");
      }

      return {
        cycle,
        responses: responseCounts[index],
        metrics: calculateMetrics(
          answers
            .filter((answer) => answer.cycleId === cycleId)
            .map((answer) => ({
              value: answer.value,
              question: answer.question,
            }))
        ),
      };
    });

    return NextResponse.json({ comparison });
  } catch (error) {
    return apiErrorResponse(error);
  }
}


