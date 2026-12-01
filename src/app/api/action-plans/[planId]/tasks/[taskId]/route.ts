import { NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { identityFromRequest } from "@/lib/auth/session";
import { requireTenantContext } from "@/lib/tenancy/context";
import { requirePermission } from "@/lib/permissions/policy";
import { apiErrorResponse } from "@/lib/api/errors";
import { idSchema } from "@/lib/validations/common";

const updateTaskSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(4000).nullable().optional(),
  status: z.enum(["TODO", "IN_PROGRESS", "BLOCKED", "COMPLETED", "CANCELLED"]).optional(),
  dueAt: z.coerce.date().nullable().optional(),
  assigneeMembershipId: idSchema.nullable().optional(),
}).strict().refine(data => Object.keys(data).length > 0, {
  message: "Informe ao menos um campo para atualizar.",
});

type RouteContext = {
  params: Promise<{ planId: string; taskId: string }>;
};

export async function PATCH(request: Request, routeContext: RouteContext) {
  try {
    const params = new URL(request.url).searchParams;
    const companyId = idSchema.parse(params.get("companyId"));

    const { planId, taskId } = await routeContext.params;
    const validPlanId = idSchema.parse(planId);
    const validTaskId = idSchema.parse(taskId);

    const identity = identityFromRequest(request);
    const context = await requireTenantContext(prisma, identity, companyId);

    requirePermission(context.role, "actionPlans:write");

    const input = updateTaskSchema.parse(await request.json());

    const current = await prisma.actionTask.findFirst({
      where: {
        id: validTaskId,
        actionPlanId: validPlanId,
        companyId: context.companyId,
      },
    });

    if (!current) {
      return NextResponse.json(
        { error: "Tarefa não encontrada." },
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

    const changes: Record<string, { from: unknown; to: unknown }> = {};

    for (const key of Object.keys(input) as Array<keyof typeof input>) {
      const before = current[key as keyof typeof current];
      const after = input[key];

      const normalizedBefore = before instanceof Date
        ? before.toISOString()
        : before ?? null;

      const normalizedAfter = after instanceof Date
        ? after.toISOString()
        : after ?? null;

      if (after !== undefined && String(normalizedBefore ?? "") !== String(normalizedAfter ?? "")) {
        changes[key] = {
          from: normalizedBefore,
          to: normalizedAfter,
        };
      }
    }

    if (Object.keys(changes).length === 0) {
      return NextResponse.json({ task: current });
    }

    const statusChanged = input.status !== undefined && input.status !== current.status;

    const task = await prisma.$transaction(async tx => {
      const updated = await tx.actionTask.update({
        where: { id: current.id },
        data: {
          ...input,
          ...(input.status === "COMPLETED"
            ? { completedAt: new Date() }
            : input.status
              ? { completedAt: null }
              : {}),
        },
      });

      await tx.actionEvent.create({
        data: {
          companyId: context.companyId,
          actionPlanId: validPlanId,
          actionTaskId: current.id,
          actorMembershipId: context.membershipId,
          type: statusChanged ? "STATUS_CHANGED" : "TASK_UPDATED",
          body: statusChanged
            ? `Status da tarefa alterado de ${current.status} para ${input.status}.`
            : `Tarefa atualizada: ${updated.title}`,
          changes: changes as Prisma.InputJsonValue,
        },
      });

      return updated;
    });

    return NextResponse.json({ task });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
