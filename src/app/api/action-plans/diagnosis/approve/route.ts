import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { identityFromRequest } from "@/lib/auth/session";
import { requireTenantContext } from "@/lib/tenancy/context";
import { requirePermission } from "@/lib/permissions/policy";
import { apiErrorResponse } from "@/lib/api/errors";
import { idSchema } from "@/lib/validations/common";
import { diagnoseActionOpportunities } from "@/lib/services/action-plan-diagnosis";

const approvalSchema = z.object({
  opportunityKey: z.string().trim().min(1).max(120),
  environment: z.enum(["PRODUCTION", "TEST"]).default("PRODUCTION"),
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(4000).optional(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional(),
  dueAt: z.coerce.date().optional(),
  assigneeMembershipId: idSchema.optional(),
}).strict();

export async function POST(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const companyId = idSchema.parse(params.get("companyId"));

    const identity = identityFromRequest(request);
    const context = await requireTenantContext(prisma, identity, companyId);

    requirePermission(context.role, "actionPlans:write");

    const body = approvalSchema.parse(await request.json());

    const cycles = await prisma.surveyCycle.findMany({
      where: {
        companyId: context.companyId,
        environment: body.environment,
        archivedAt: null,
      },
      select: { id: true },
    });

    const cycleIds = cycles.map((cycle) => cycle.id);

    if (cycleIds.length === 0) {
      return NextResponse.json(
        { error: "Não existem ciclos disponíveis para esse ambiente." },
        { status: 422 },
      );
    }

    const answers = await prisma.responseAnswer.findMany({
      where: {
        companyId: context.companyId,
        cycleId: { in: cycleIds },
        responseScope: {
          is: {
            reconciliations: {
              none: { status: "PENDING" },
            },
          },
        },
        question: {
          is: {
            type: { in: ["NPS", "CSAT", "TEXT", "TEXT_SHORT", "TEXT_LONG"] },
          },
        },
      },
      select: {
        id: true,
        responseId: true,
        value: true,
        responseScope: {
          select: {
            id: true,
            surveyId: true,
            revisionId: true,
            cycleId: true,
          },
        },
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
      })),
    );

    const opportunity = opportunities.find(
      (item) => item.key === body.opportunityKey,
    );

    if (!opportunity || opportunity.answerIds.length === 0) {
      return NextResponse.json(
        { error: "A oportunidade não foi encontrada ou não possui evidências válidas." },
        { status: 404 },
      );
    }

    const evidenceIds = Array.from(new Set(opportunity.answerIds));
    const evidenceAnswers = answers.filter((answer) =>
      evidenceIds.includes(answer.id),
    );

    if (evidenceAnswers.length !== evidenceIds.length) {
      return NextResponse.json(
        { error: "Não foi possível validar todas as evidências da oportunidade." },
        { status: 409 },
      );
    }

    if (body.assigneeMembershipId) {
      const membership = await prisma.membership.findFirst({
        where: {
          id: body.assigneeMembershipId,
          companyId: context.companyId,
          revokedAt: null,
        },
        select: { id: true },
      });

      if (!membership) {
        return NextResponse.json(
          { error: "O responsável selecionado não possui vínculo ativo com esta empresa." },
          { status: 422 },
        );
      }
    }

    const existingEvidence = await prisma.actionPlanEvidence.findMany({
      where: {
        companyId: context.companyId,
        responseAnswerId: { in: evidenceIds },
        actionPlan: { is: { archivedAt: null } },
      },
      select: {
        actionPlanId: true,
        responseAnswerId: true,
      },
    });

    const evidenceByPlan = new Map<string, Set<string>>();

    for (const item of existingEvidence) {
      const linked = evidenceByPlan.get(item.actionPlanId) ?? new Set<string>();
      linked.add(item.responseAnswerId);
      evidenceByPlan.set(item.actionPlanId, linked);
    }

    const alreadyApproved = Array.from(evidenceByPlan.values()).some(
      (linked) => evidenceIds.every((id) => linked.has(id)),
    );

    if (alreadyApproved) {
      return NextResponse.json(
        { error: "Já existe um plano de ação ativo vinculado a todas essas evidências." },
        { status: 409 },
      );
    }

    const firstEvidence = evidenceAnswers[0];

    if (!firstEvidence) {
      return NextResponse.json(
        { error: "Não foi possível identificar a resposta de referência." },
        { status: 422 },
      );
    }

    const transactionResult = await prisma.$transaction(async (tx) => {
      const transactionEvidence = await tx.actionPlanEvidence.findMany({
        where: {
          companyId: context.companyId,
          responseAnswerId: { in: evidenceIds },
          actionPlan: { is: { archivedAt: null } },
        },
        select: {
          actionPlanId: true,
          responseAnswerId: true,
        },
      });

      const transactionEvidenceByPlan = new Map<string, Set<string>>();

      for (const item of transactionEvidence) {
        const linked = transactionEvidenceByPlan.get(item.actionPlanId) ?? new Set<string>();
        linked.add(item.responseAnswerId);
        transactionEvidenceByPlan.set(item.actionPlanId, linked);
      }

      const transactionAlreadyApproved = Array.from(transactionEvidenceByPlan.values()).some(
        (linked) => evidenceIds.every((id) => linked.has(id)),
      );

      if (transactionAlreadyApproved) {
        return { conflict: true as const };
      }

      const created = await tx.actionPlan.create({
        data: {
          companyId: context.companyId,
          responseId: firstEvidence.responseScope.id,
          responseSurveyId: firstEvidence.responseScope.surveyId,
          responseRevisionId: firstEvidence.responseScope.revisionId,
          responseCycleId: firstEvidence.responseScope.cycleId,
          feedbackAnswerId: firstEvidence.id,
          title: body.title ?? opportunity.title,
          description: body.description ?? opportunity.recommendation,
          priority: body.priority ?? opportunity.priority,
          dueAt: body.dueAt,
          assigneeMembershipId: body.assigneeMembershipId,
        },
      });

      await tx.actionPlanEvidence.createMany({
        data: evidenceAnswers.map((answer) => ({
          companyId: context.companyId,
          actionPlanId: created.id,
          responseId: answer.responseScope.id,
          responseSurveyId: answer.responseScope.surveyId,
          responseRevisionId: answer.responseScope.revisionId,
          responseCycleId: answer.responseScope.cycleId,
          responseAnswerId: answer.id,
        })),
      });

      const plan = await tx.actionPlan.findFirstOrThrow({
        where: {
          id: created.id,
          companyId: context.companyId,
        },
        include: {
          evidence: {
            include: {
              responseAnswer: {
                include: {
                  question: {
                    select: { id: true, text: true, type: true },
                  },
                },
              },
            },
          },
        },
      });

      return { conflict: false as const, plan };
    }, {
      isolationLevel: "Serializable",
    });

    if (transactionResult.conflict) {
      return NextResponse.json(
        { error: "Outra solicitação já criou um plano ativo para essas evidências." },
        { status: 409 },
      );
    }

    const plan = transactionResult.plan;

    return NextResponse.json({ plan }, { status: 201 });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
