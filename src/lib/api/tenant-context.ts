import { prisma } from "@/lib/prisma";
import { identityFromRequest } from "@/lib/auth/session";
import { requireTenantContext } from "@/lib/tenancy/context";

export async function tenantContextFromRequest(request: Request, companyId: string) {
  return requireTenantContext(prisma, identityFromRequest(request), companyId);
}
