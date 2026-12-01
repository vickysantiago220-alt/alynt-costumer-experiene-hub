import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { identityFromRequest } from "@/lib/auth/session";
import { requireTenantContext } from "@/lib/tenancy/context";
import { apiErrorResponse } from "@/lib/api/errors";
import { requirePermission } from "@/lib/permissions/policy";
import { idSchema } from "@/lib/validations/common";

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const companyId = idSchema.parse(params.get("companyId"));

    const identity = identityFromRequest(request);
    const context = await requireTenantContext(prisma, identity, companyId);

    requirePermission(context.role, "actionPlans:write");

    const members = await prisma.membership.findMany({
      where: {
        companyId: context.companyId,
        revokedAt: null,
        user: {
          is: { disabledAt: null },
        },
      },
      select: {
        id: true,
        role: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
      orderBy: {
        user: { name: "asc" },
      },
    });

    return NextResponse.json(
      { members },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    return apiErrorResponse(error);
  }
}
