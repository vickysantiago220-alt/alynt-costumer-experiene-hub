import type { PrismaClient, MembershipRole } from "@prisma/client";
import type { AuthenticatedIdentity } from "@/lib/auth/session";

export class UnauthorizedError extends Error {
  readonly status = 401;
  constructor() { super("Authentication required"); this.name = "UnauthorizedError"; }
}

export class TenantAccessDeniedError extends Error {
  readonly status = 403;
  constructor(message = "No active membership for requested company") {
    super(message); this.name = "TenantAccessDeniedError";
  }
}

export type TenantMembership = {
  membershipId: string;
  companyId: string;
  companySlug: string;
  companyName: string;
  role: MembershipRole;
};

declare const tenantContextBrand: unique symbol;
declare const consolidatedContextBrand: unique symbol;
export type TenantContext = AuthenticatedIdentity & TenantMembership & { readonly [tenantContextBrand]: true };
export type ConsolidatedContext = AuthenticatedIdentity & { companies: TenantMembership[]; readonly [consolidatedContextBrand]: true };

const CONSOLIDATED_COMPANY_SLUGS = ["evolutionsoft", "evolution-mkt"] as const;

export async function getAccessibleCompanies(
  prisma: PrismaClient,
  identity: AuthenticatedIdentity | null,
): Promise<TenantMembership[]> {
  if (!identity) throw new UnauthorizedError();
  const memberships = await prisma.membership.findMany({
    where: {
      userId: identity.userId,
      revokedAt: null,
      user: { is: { disabledAt: null } },
      company: { is: { archivedAt: null } },
    },
    select: {
      id: true,
      companyId: true,
      role: true,
      company: { select: { id: true, slug: true, name: true } },
    },
    orderBy: { company: { name: "asc" } },
  });

  return memberships.map(({ id, companyId, role, company }) => ({
    membershipId: id,
    companyId,
    role,
    companySlug: company.slug,
    companyName: company.name,
  }));
}

export async function requireTenantContext(
  prisma: PrismaClient,
  identity: AuthenticatedIdentity | null,
  requestedCompanyId: string,
): Promise<TenantContext> {
  const memberships = await getAccessibleCompanies(prisma, identity);
  const membership = memberships.find((item) => item.companyId === requestedCompanyId);
  if (!membership) throw new TenantAccessDeniedError();
  return { userId: identity!.userId, ...membership } as TenantContext;
}

/** Consolidated reports require elevated membership in both named companies. */
export async function requireConsolidatedContext(
  prisma: PrismaClient,
  identity: AuthenticatedIdentity | null,
): Promise<ConsolidatedContext> {
  const memberships = await getAccessibleCompanies(prisma, identity);
  const companies = CONSOLIDATED_COMPANY_SLUGS.map((slug) => memberships.find((item) => item.companySlug === slug));
  if (companies.some((item) => !item || !["OWNER", "DIRECTOR", "ADMIN"].includes(item.role))) {
    throw new TenantAccessDeniedError("Consolidated access requires administrator or director membership in both companies");
  }
  return { userId: identity!.userId, companies: companies as TenantMembership[] } as ConsolidatedContext;
}

export function tenantWhere(context: TenantContext): { companyId: string } {
  return { companyId: context.companyId };
}
