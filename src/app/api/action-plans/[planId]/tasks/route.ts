import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { identityFromRequest } from "@/lib/auth/session";
import { requireTenantContext } from "@/lib/tenancy/context";
import { requirePermission } from "@/lib/permissions/policy";
import { apiErrorResponse } from "@/lib/api/errors";
import { idSchema } from "@/lib/validations/common";

const createTaskSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(4000).nullable().optional(),
  dueAt: z.coerce.date().nullable().optional(),
  assigneeMembershipId: idSchema.nullable().optional(),
}).strict();

type RouteContext = {
  params: Promise<{ planId: string }>;
};

export async function POST(request: Request, routeContext: RouteContext) {
  try {
    const params = new URL(request.url).searchParams;
    const companyId = idSchema.parse(params.get("companyId"));

    const { planId } = await routeContext.params;
    const validPlanId = idSchema.parse(planId);

    const identity = identityFromRequest(request);
    const context = await requireTenantContext(prisma, identity, companyId);

    requirePermission(context.role, "actionPlans:write");

    const input = createTaskSchema.parse(await request.json());

    const plan = await prisma.actionPlan.findFirst({
      where: {
        id: validPlanId,
        companyId: context.companyId,
        archivedAt: null,
      },
      select: { id: true },
    });

    if (!plan) {
      return NextResponse.json(
        { error: "Plano de ação não encontrado." },
        { status: 404 }
      );
    }

    if (input.assigneeMembershipId) {
      const membership = await prisma.membership.findFirst({
        where: {
          id: input.assigneeMembershipId,
          companyId: context.companyId,
          revokedAt: null,
          user: { is: { disabledAt: null } },
        },
        select: { id: true },
      });

      if (!membership) {
        return NextResponse.json(
          { error: "O responsável precisa ter um vínculo ativo nesta empresa." },
          { status: 400 }
        );
      }
    }

    const task = await prisma.$transaction(async tx => {
      const lastTask = await tx.actionTask.aggregate({
        where: {
          actionPlanId: plan.id,
          companyId: context.companyId,
        },
        _max: { position: true },
      });

      const position = (lastTask._max.position ?? -1) + 1;

      const createdTask = await tx.actionTask.create({
        data: {
          companyId: context.companyId,
          actionPlanId: plan.id,
          title: input.title,
          description: input.description ?? null,
          dueAt: input.dueAt ?? null,
          assigneeMembershipId: input.assigneeMembershipId ?? null,
          position,
        },
      });

      await tx.actionEvent.create({
        data: {
          companyId: context.companyId,
          actionPlanId: plan.id,
          actionTaskId: createdTask.id,
          actorMembershipId: context.membershipId,
          type: "TASK_CREATED",
          body: `Tarefa criada: ${createdTask.title}`,
        },
      });

      return createdTask;
    });

    return NextResponse.json({ task }, { status: 201 });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
