import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { identityFromRequest } from "@/lib/auth/session";
import { requireTenantContext } from "@/lib/tenancy/context";
import { requirePermission } from "@/lib/permissions/policy";
import { apiErrorResponse } from "@/lib/api/errors";
import { UserProvisioningService } from "@/lib/services/user-provisioning";

const provisioningService = new UserProvisioningService(prisma);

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

    const members = await prisma.membership.findMany({
      where: { companyId },
      select: {
        id: true,
        role: true,
        createdAt: true,
        revokedAt: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            disabledAt: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json(
      { members },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(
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

    const body: unknown = await request.json();
    const result = await provisioningService.provisionMembership(context, body);

    return NextResponse.json(
      { user: result.user, membership: result.membership },
      {
        status: 201,
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch (error) {
    return apiErrorResponse(error);
  }
}
