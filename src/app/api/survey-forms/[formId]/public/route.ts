import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/api/errors";
import { tenantContextFromRequest } from "@/lib/api/tenant-context";
import { prisma } from "@/lib/prisma";
import { PublicSurveyService } from "@/lib/services/public-survey-service";
import { idSchema } from "@/lib/validations/common";

type RouteContext = { params: Promise<{ formId: string }> };

function getAppUrl() {
  const value = process.env.APP_URL;

  if (!value) {
    throw new Error("APP_URL não está configurada.");
  }

  const url = new URL(value);

  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("APP_URL precisa utilizar HTTP ou HTTPS.");
  }

  const localHosts = ["localhost", "127.0.0.1", "[::1]"];
  const isLocal = localHosts.includes(url.hostname);

  if (process.env.NODE_ENV === "production" && url.protocol !== "https:") {
    throw new Error("APP_URL precisa utilizar HTTPS em produção.");
  }

  if (url.protocol === "http:" && !isLocal) {
    throw new Error("APP_URL externa precisa utilizar HTTPS.");
  }

  return url.origin;
}

export async function POST(request: Request, { params }: RouteContext) {
  try {
    const { formId } = await params;
    const companyId = idSchema.parse(
      new URL(request.url).searchParams.get("companyId")
    );

    const context = await tenantContextFromRequest(request, companyId);
    const result = await new PublicSurveyService(prisma).publish(
      context,
      formId,
      getAppUrl()
    );

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(request: Request, { params }: RouteContext) {
  try {
    const { formId } = await params;
    const companyId = idSchema.parse(
      new URL(request.url).searchParams.get("companyId")
    );

    const context = await tenantContextFromRequest(request, companyId);
    const result = await new PublicSurveyService(prisma).revoke(
      context,
      formId
    );

    return NextResponse.json(result);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
