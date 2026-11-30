import { describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { requireConsolidatedContext, requireTenantContext, TenantAccessDeniedError } from "@/lib/tenancy/context";
import type { AuthenticatedIdentity } from "@/lib/auth/session";
import { hasPermission } from "@/lib/permissions/policy";
import { responseSubmissionSchema } from "@/lib/validations/responses";
import { identityFromRequest, signSession, verifySession } from "@/lib/auth/session";
import { authenticateCredentials, InvalidCredentialsError } from "@/lib/auth/credentials";
import { hashPassword } from "@/lib/auth/password";
import { requirePermission } from "@/lib/permissions/policy";
import { POST as logoutPost } from "@/app/api/auth/logout/route";
import { LoginRateLimiter } from "@/lib/auth/rate-limit";

const companies = [
  { companyId: "soft-id", companySlug: "evolutionsoft", companyName: "EvolutionSoft", role: "ANALYST" as const, membershipId: "m-soft" },
  { companyId: "mkt-id", companySlug: "evolution-mkt", companyName: "Evolution MKT", role: "ANALYST" as const, membershipId: "m-mkt" },
];

function fakePrisma(companyIdsByUser: Record<string, string[]>, rolesByUser: Record<string, "OWNER" | "DIRECTOR" | "ADMIN" | "ANALYST" | "VIEWER"> = {}): PrismaClient {
  return {
    membership: {
      findMany: async ({ where }: { where: { userId: string } }) => (companyIdsByUser[where.userId] ?? [])
        .map((id) => companies.find((company) => company.companyId === id))
        .filter(Boolean)
        .map((company) => ({
          id: company!.membershipId,
          companyId: company!.companyId,
          role: rolesByUser[where.userId] ?? company!.role,
          company: { id: company!.companyId, slug: company!.companySlug, name: company!.companyName },
        })),
    },
  } as unknown as PrismaClient;
}

const identity = (userId: string): AuthenticatedIdentity => ({ userId });

describe("signed request identity", () => {
  it("accepts only a valid unexpired signed session cookie", () => {
    const previousSecret = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = "unit-test-secret-with-at-least-32-bytes-long";
    try {
      const token = signSession("user-id-from-auth-system", new Date(Date.now() + 60 * 60 * 1000));
      const request = new Request("http://localhost/api/companies", { headers: { cookie: `ceh_session=${token}` } });
      expect(identityFromRequest(request)).toEqual({ userId: "user-id-from-auth-system" });
      expect(verifySession(`${token}tampered`)).toBeNull();
      expect(verifySession(token, new Date(Date.now() + 13 * 60 * 60 * 1000))).toBeNull();
      expect(identityFromRequest(new Request("http://localhost/api/companies", { headers: { "x-user-id": "attacker" } }))).toBeNull();
    } finally {
      if (previousSecret === undefined) delete process.env.AUTH_SECRET;
      else process.env.AUTH_SECRET = previousSecret;
    }
  });
});

describe("password login service", () => {
  it("accepts a valid password against a stored bcrypt hash without returning it", async () => {
    const password = "test-only-password-never-persisted";
    const passwordHash = await hashPassword(password);
    const result = await authenticateCredentials({
      findUserByEmail: async (email) => ({ id: "in-memory-user", name: "Test", email, passwordHash, disabledAt: null }),
      hasActiveMembership: async () => true,
    }, "USER@example.com", password);
    expect(result).toEqual({ id: "in-memory-user", name: "Test", email: "user@example.com" });
    expect(result).not.toHaveProperty("passwordHash");
  });

  it("rejects invalid credentials and accounts without active memberships", async () => {
    const passwordHash = await hashPassword("test-only-password-never-persisted");
    const repository = {
      findUserByEmail: async (email: string) => ({ id: "in-memory-user", name: null, email, passwordHash, disabledAt: null }),
      hasActiveMembership: async () => true,
    };
    await expect(authenticateCredentials(repository, "user@example.com", "wrong-test-password")).rejects.toBeInstanceOf(InvalidCredentialsError);
    await expect(authenticateCredentials({ ...repository, hasActiveMembership: async () => false }, "user@example.com", "test-only-password-never-persisted"))
      .rejects.toBeInstanceOf(InvalidCredentialsError);
  });
});

describe("logout and request protections", () => {
  it("expires the session cookie on same-origin logout", async () => {
    const response = await logoutPost(new Request("https://hub.example/api/auth/logout", {
      method: "POST", headers: { origin: "https://hub.example" },
    }));
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(response.headers.get("set-cookie")).toContain("HttpOnly");
  });

  it("rejects unauthenticated access and insufficient permissions", async () => {
    await expect(requireTenantContext(fakePrisma({}), null, "soft-id")).rejects.toThrow("Authentication required");
    expect(() => requirePermission("VIEWER", "responses:write")).toThrow("Permission denied");
  });

  it("limits repeated failed login attempts", () => {
    const limiter = new LoginRateLimiter(2, 60_000);
    limiter.recordFailure("person@example.com", 1000);
    expect(limiter.isBlocked("person@example.com", 2000).blocked).toBe(false);
    limiter.recordFailure("person@example.com", 2000);
    expect(limiter.isBlocked("person@example.com", 3000).blocked).toBe(true);
  });
});

describe("tenant authorization", () => {
  const prisma = fakePrisma({
    softManager: ["soft-id"],
    mktManager: ["mkt-id"],
    director: ["soft-id", "mkt-id"],
  });

  it("blocks EvolutionSoft manager from Evolution MKT", async () => {
    await expect(requireTenantContext(prisma, identity("softManager"), "mkt-id")).rejects.toBeInstanceOf(TenantAccessDeniedError);
  });

  it("blocks Evolution MKT manager from EvolutionSoft", async () => {
    await expect(requireTenantContext(prisma, identity("mktManager"), "soft-id")).rejects.toBeInstanceOf(TenantAccessDeniedError);
  });

  it("allows an administrator explicitly assigned to both companies consolidated access", async () => {
    const administrator = fakePrisma({ victoria: ["soft-id", "mkt-id"] }, { victoria: "ADMIN" });
    const context = await requireConsolidatedContext(administrator, identity("victoria"));
    expect(context.companies.map((company) => company.companyId).sort()).toEqual(["mkt-id", "soft-id"]);
    expect(hasPermission("ADMIN", "responses:read")).toBe(true);
  });

  it("does not let a frontend supplied companyId grant access", async () => {
    await expect(requireTenantContext(prisma, identity("softManager"), "mkt-id")).rejects.toThrow("No active membership");
  });
});

describe("response validation", () => {
  const binding = {
    companyId: "soft-id",
    surveyId: "survey-soft",
    revisionId: "revision-soft-cycle-2026",
    cycleId: "cycle-soft-2026",
    questions: [
      { id: "q-nps", type: "NPS" as const, minValue: null, maxValue: null, options: null },
      { id: "q-csat", type: "CSAT" as const, minValue: 1, maxValue: 5, options: null },
    ],
  };

  it("accepts valid NPS and configured CSAT answers", () => {
    const parsed = responseSubmissionSchema(binding).safeParse({
      cycleId: "cycle-soft-2026", integrationId: "forms-soft", ingestionKey: "request-key-123456",
      answers: [{ questionId: "q-nps", value: 10 }, { questionId: "q-csat", value: 4 }],
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects a question from another cycle/revision", () => {
    const parsed = responseSubmissionSchema(binding).safeParse({
      cycleId: "cycle-soft-2026", integrationId: "forms-soft", ingestionKey: "request-key-123456",
      answers: [{ questionId: "q-from-other-cycle", value: 8 }],
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects a manipulated companyId in the submitted body", () => {
    const parsed = responseSubmissionSchema(binding).safeParse({
      companyId: "mkt-id", cycleId: "cycle-soft-2026", integrationId: "forms-soft",
      ingestionKey: "request-key-123456", answers: [{ questionId: "q-nps", value: 7 }],
    });
    expect(parsed.success).toBe(false);
  });
});
