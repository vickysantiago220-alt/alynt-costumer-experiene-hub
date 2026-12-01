import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { identityFromRequest } from "@/lib/auth/session";
import { requireTenantContext } from "@/lib/tenancy/context";
import { requirePermission } from "@/lib/permissions/policy";
import { apiErrorResponse } from "@/lib/api/errors";
import { idSchema } from "@/lib/validations/common";
import { diagnoseActionOpportunities } from "@/lib/services/action-plan-diagnosis";

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const companyId = idSchema.parse(params.get("companyId"));
    const environment = params.get("environment") ?? "PRODUCTION";

    if (environment !== "PRODUCTION" && environment !== "TEST") {
      return NextResponse.json(
        { error: "Ambiente inválido. Utilize PRODUCTION ou TEST." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const identity = identityFromRequest(request);
    const context = await requireTenantContext(prisma, identity, companyId);

    requirePermission(context.role, "actionPlans:read");

    const productionCycles = await prisma.surveyCycle.findMany({
      where: {
        companyId: context.companyId,
        environment,
        archivedAt: null,
      },
      select: { id: true },
    });

    const cycleIds = productionCycles.map((cycle) => cycle.id);

    if (cycleIds.length === 0) {
      return NextResponse.json({
        opportunities: [],
        analyzedResponses: 0,
        analyzedCycles: 0,
      }, {
        headers: { "Cache-Control": "no-store" },
      });
    }

    const answers = await prisma.responseAnswer.findMany({
      where: {
        companyId: context.companyId,
        cycleId: { in: cycleIds },
        response: {
          is: {
            reconciliations: {
              none: { status: "PENDING" },
            },
          },
        },
        question: {
          is: {
            type: {
              in: ["NPS", "CSAT", "TEXT", "TEXT_SHORT", "TEXT_LONG"],
            },
          },
        },
      },
      select: {
        id: true,
        responseId: true,
        value: true,
        question: {
          select: {
            text: true,
            type: true,
            minValue: true,
            maxValue: true,
          },
        },
      },
    });

    const opportunities = diagnoseActionOpportunities(
      answers.map((answer) => ({
        id: answer.id,
        responseId: answer.responseId,
        value: answer.value,
        question: {
          text: answer.question.text,
          type: answer.question.type,
          minValue: answer.question.minValue === null
            ? null
            : Number(answer.question.minValue),
          maxValue: answer.question.maxValue === null
            ? null
            : Number(answer.question.maxValue),
        },
      }))
    );

    return NextResponse.json({
      opportunities,
      analyzedResponses: new Set(answers.map((answer) => answer.responseId)).size,
      analyzedCycles: cycleIds.length,
    }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
