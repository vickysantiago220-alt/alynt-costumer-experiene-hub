import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { identityFromRequest } from "@/lib/auth/session";
import { requireTenantContext } from "@/lib/tenancy/context";
import { ClientService } from "@/lib/services/tenant-services";
import { apiErrorResponse } from "@/lib/api/errors";

export async function GET(request: Request, { params }: { params: Promise<{ companyId: string }> }) {
  try {
    const [{ companyId }, identity] = await Promise.all([params, Promise.resolve(identityFromRequest(request))]);
    const context = await requireTenantContext(prisma, identity, companyId);
    const clients = await new ClientService(prisma).list(context);
    return NextResponse.json({ clients });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
