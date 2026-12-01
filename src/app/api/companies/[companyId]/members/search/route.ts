import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { identityFromRequest } from "@/lib/auth/session";
import { requireTenantContext } from "@/lib/tenancy/context";
import { requirePermission } from "@/lib/permissions/policy";
import { apiErrorResponse } from "@/lib/api/errors";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ companyId: string }> }
) {
  try {
    const { companyId } = await params;

    const context = await requireTenantContext(
      prisma,
      identityFromRequest(request),
      companyId
    );

    requirePermission(context.role, "companies:manage-memberships");

    const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";

    if (query.length < 2) {
      return NextResponse.json(
        { users: [] },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    const users = await prisma.user.findMany({
      where: {
        disabledAt: null,
        OR: [
          { name: { contains: query, mode: "insensitive" } },
          { email: { contains: query, mode: "insensitive" } },
        ],
      },
      select: {
        id: true,
        name: true,
        email: true,
        memberships: {
          where: { companyId },
          select: {
            id: true,
            role: true,
            revokedAt: true,
          },
        },
      },
      orderBy: { name: "asc" },
      take: 10,
    });

    return NextResponse.json(
      { users },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    return apiErrorResponse(error);
  }
}
