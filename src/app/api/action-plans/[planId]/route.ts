import { NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { identityFromRequest } from "@/lib/auth/session";
import { requireTenantContext } from "@/lib/tenancy/context";
import { requirePermission } from "@/lib/permissions/policy";
import { apiErrorResponse } from "@/lib/api/errors";
import { idSchema } from "@/lib/validations/common";

const updateSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(4000).nullable().optional(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional(),
  status: z.enum(["OPEN", "IN_PROGRESS", "BLOCKED", "COMPLETED", "CANCELLED"]).optional(),
  dueAt: z.coerce.date().nullable().optional(),
  assigneeMembershipId: idSchema.nullable().optional(),
}).strict().refine(data => Object.keys(data).length > 0, {
  message: "Informe ao menos um campo para atualizar.",
});

type RouteContext = {
  params: Promise<{ planId: string }>;
};

export async function PATCH(request: Request, routeContext: RouteContext) {
  try {
    const params = new URL(request.url).searchParams;
    const companyId = idSchema.parse(params.get("companyId"));
    const { planId } = await routeContext.params;
    const validPlanId = idSchema.parse(planId);

    const identity = identityFromRequest(request);
    const context = await requireTenantContext(prisma, identity, companyId);
    requirePermission(context.role, "actionPlans:write");

    const input = updateSchema.parse(await request.json());

    const current = await prisma.actionPlan.findFirst({
      where: {
        id: validPlanId,
        companyId: context.companyId,
        archivedAt: null,
      },
    });

    if (!current) {
      return NextResponse.json({ error: "Plano não encontrado." }, { status: 404 });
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

      if (after !== undefined && String(before ?? "") !== String(after ?? "")) {
        changes[key] = {
          from: before instanceof Date ? before.toISOString() : before ?? null,
          to: after instanceof Date ? after.toISOString() : after ?? null,
        };
      }
    }

    if (Object.keys(changes).length === 0) {
      return NextResponse.json({ plan: current });
    }

    const statusChanged = input.status !== undefined && input.status !== current.status;

    const plan = await prisma.$transaction(async tx => {
      const updated = await tx.actionPlan.update({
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
          actionPlanId: current.id,
          actorMembershipId: context.membershipId,
          type: statusChanged ? "STATUS_CHANGED" : "PLAN_UPDATED",
          body: statusChanged
            ? `Status alterado de ${current.status} para ${input.status}.`
            : "Plano de ação atualizado.",
          changes: changes as Prisma.InputJsonValue,
        },
      });

      return updated;
    });

    return NextResponse.json({ plan });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

