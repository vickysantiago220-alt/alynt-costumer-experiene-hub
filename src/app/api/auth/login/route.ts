import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  authenticateCredentials,
  InvalidCredentialsError,
} from "@/lib/auth/credentials";
import { loginSchema } from "@/lib/auth/login-schema";
import { isSameOriginRequest, sessionCookie } from "@/lib/auth/http";
import { loginRateLimiter } from "@/lib/auth/rate-limit";
import { signSession } from "@/lib/auth/session";

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json(
      { error: "Invalid request origin" },
      { status: 403 }
    );
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const parsed = loginSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Informe um e-mail e uma senha válidos." },
      { status: 400 }
    );
  }

  const limited = loginRateLimiter.isBlocked(parsed.data.email);

  if (limited.blocked) {
    return NextResponse.json(
      { error: "Muitas tentativas. Aguarde antes de tentar novamente." },
      {
        status: 429,
        headers: { "Retry-After": String(limited.retryAfterSeconds) },
      }
    );
  }

  let stage = "authenticateCredentials";

  try {
    const user = await authenticateCredentials(
      {
        findUserByEmail: (email) =>
          prisma.user.findFirst({
            where: {
              email: { equals: email, mode: "insensitive" },
            },
            select: {
              id: true,
              name: true,
              email: true,
              passwordHash: true,
              disabledAt: true,
            },
          }),

        hasActiveMembership: async (userId) =>
          (await prisma.membership.count({
            where: {
              userId,
              revokedAt: null,
              company: { is: { archivedAt: null } },
            },
          })) > 0,
      },
      parsed.data.email,
      parsed.data.password
    );

    stage = "signSession";

    loginRateLimiter.clear(parsed.data.email);

    const token = signSession(
      user.id,
      new Date(Date.now() + 12 * 60 * 60 * 1000)
    );

    stage = "sessionCookie";

    const response = NextResponse.json({ authenticated: true });
    response.headers.append("Set-Cookie", sessionCookie(token));
    response.headers.set("Cache-Control", "no-store");

    return response;
  } catch (error) {
    if (error instanceof InvalidCredentialsError) {
      loginRateLimiter.recordFailure(parsed.data.email);
      return NextResponse.json(
        { error: "E-mail ou senha incorretos." },
        { status: 401 }
      );
    }

    console.error("[AUTH LOGIN DIAGNOSTIC]", {
      stage,
      errorName: error instanceof Error ? error.name : "UnknownError",
      errorMessage:
        error instanceof Error ? error.message : "Unknown error",
      errorCode:
        typeof error === "object" && error !== null && "code" in error
          ? String(error.code)
          : undefined,
    });

    return NextResponse.json(
      { error: "Não foi possível iniciar a sessão." },
      { status: 500 }
    );
  }
}
