import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { identityFromRequest } from "@/lib/auth/session";
import { clearSessionCookie } from "@/lib/auth/http";

export async function GET(request: Request) {
  const identity = identityFromRequest(request);
  if (!identity) return unauthenticated();

  const user = await prisma.user.findFirst({
    where: { id: identity.userId, disabledAt: null },
    select: {
      id: true,
      name: true,
      email: true,
      memberships: {
        where: { revokedAt: null, company: { is: { archivedAt: null } } },
        select: { companyId: true, role: true, company: { select: { slug: true, name: true } } },
        orderBy: { company: { name: "asc" } },
      },
    },
  });

  if (!user || user.memberships.length === 0) return unauthenticated();
  const consolidatedSlugs = new Set(["evolutionsoft", "evolution-mkt"]);
  const consolidatedAccess = user.memberships.filter((membership) => consolidatedSlugs.has(membership.company.slug) &&
    ["OWNER", "DIRECTOR", "ADMIN"].includes(membership.role)).length;
  return NextResponse.json({
    user: { id: user.id, name: user.name, email: user.email },
    companies: user.memberships.map(({ companyId, role, company }) => ({ companyId, role, slug: company.slug, name: company.name })),
    canViewConsolidated: consolidatedAccess === consolidatedSlugs.size,
  }, { headers: { "Cache-Control": "no-store" } });
}

function unauthenticated() {
  const response = NextResponse.json({ error: "Authentication required" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  response.headers.append("Set-Cookie", clearSessionCookie());
  return response;
}
