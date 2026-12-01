import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { identityFromRequest } from "@/lib/auth/session";
import { requireTenantContext } from "@/lib/tenancy/context";
import { requirePermission } from "@/lib/permissions/policy";
import { apiErrorResponse } from "@/lib/api/errors";
import { idSchema } from "@/lib/validations/common";

const commentSchema = z.object({
  body: z.string().trim().min(1, "O comentário não pode ficar vazio.").max(2000),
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

    const input = commentSchema.parse(await request.json());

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

    const comment = await prisma.actionEvent.create({
      data: {
        companyId: context.companyId,
        actionPlanId: plan.id,
        actorMembershipId: context.membershipId,
        type: "COMMENT",
        body: input.body,
      },
    });

    return NextResponse.json({ comment }, { status: 201 });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
