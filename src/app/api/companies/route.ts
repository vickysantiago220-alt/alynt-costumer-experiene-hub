import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { identityFromRequest } from "@/lib/auth/session";
import { getAccessibleCompanies } from "@/lib/tenancy/context";
import { apiErrorResponse } from "@/lib/api/errors";

export async function GET(request: Request) {
  try {
    const companies = await getAccessibleCompanies(prisma, identityFromRequest(request));
    return NextResponse.json({ companies });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
