import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/api/errors";
import { prisma } from "@/lib/prisma";
import { PublicResponseService } from "@/lib/services/public-response-service";
import { z } from "zod";

type RouteContext = {
  params: Promise<{ token: string }>;
};

export async function GET(
  request: Request,
  { params }: RouteContext
) {
  try {
    const { token } = await params;
    const respondentAudience = z.enum(["CONSULTORIA", "CLIENTE"]).optional().parse(
      new URL(request.url).searchParams.get("respondentAudience") ?? undefined
    );
    const result = await new PublicResponseService(prisma).getPublicForm(token, respondentAudience);

    return NextResponse.json(result);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(
  request: Request,
  { params }: RouteContext
) {
  try {
    const { token } = await params;
    const body = await request.json();

    const result = await new PublicResponseService(prisma).submit(token, body);

    return NextResponse.json(result, {
      status: result.status === "CREATED" ? 201 : 200,
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
