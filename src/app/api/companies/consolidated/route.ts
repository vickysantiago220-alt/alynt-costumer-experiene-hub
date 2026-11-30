import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { identityFromRequest } from "@/lib/auth/session";
import { requireConsolidatedContext } from "@/lib/tenancy/context";
import { apiErrorResponse } from "@/lib/api/errors";

export async function GET(request: Request) {
  try {
    const context = await requireConsolidatedContext(prisma, identityFromRequest(request));
    return NextResponse.json({ companies: context.companies.map(({ companyId, companyName, companySlug }) => ({ companyId, companyName, companySlug })) });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
