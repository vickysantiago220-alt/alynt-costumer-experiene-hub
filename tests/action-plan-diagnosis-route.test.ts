import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  surveyCycleFindMany: vi.fn(),
  responseAnswerFindMany: vi.fn(),
  identityFromRequest: vi.fn(),
  requireTenantContext: vi.fn(),
  requirePermission: vi.fn(),
  diagnoseActionOpportunities: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    surveyCycle: { findMany: mocks.surveyCycleFindMany },
    responseAnswer: { findMany: mocks.responseAnswerFindMany },
  },
}));

vi.mock("@/lib/auth/session", () => ({
  identityFromRequest: mocks.identityFromRequest,
}));

vi.mock("@/lib/tenancy/context", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/tenancy/context")>();
  return {
    ...actual,
    requireTenantContext: mocks.requireTenantContext,
  };
});

vi.mock("@/lib/permissions/policy", () => ({
  requirePermission: mocks.requirePermission,
}));

vi.mock("@/lib/services/action-plan-diagnosis", () => ({
  diagnoseActionOpportunities: mocks.diagnoseActionOpportunities,
}));

import { GET } from "@/app/api/action-plans/diagnosis/route";

describe("GET /api/action-plans/diagnosis", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.identityFromRequest.mockReturnValue({ userId: "user-a" });

    mocks.requireTenantContext.mockResolvedValue({
      userId: "user-a",
      companyId: "company-a",
      companySlug: "empresa-a",
      companyName: "Empresa A",
      role: "ADMIN",
      membershipId: "membership-a",
    });

    mocks.surveyCycleFindMany.mockResolvedValue([
      { id: "cycle-production-a" },
      { id: "cycle-production-b" },
    ]);

    mocks.responseAnswerFindMany.mockResolvedValue([
      {
        id: "answer-1",
        responseId: "response-1",
        value: 2,
        question: {
          text: "Recomendaria?",
          type: "NPS",
          minValue: 0,
          maxValue: 10,
        },
      },
    ]);

    mocks.diagnoseActionOpportunities.mockReturnValue([
      {
        key: "nps-detractors",
        title: "Experiência de clientes detratores",
        description: "Respostas NPS entre 0 e 6 indicam detratores.",
        priority: "MEDIUM",
        responseCount: 1,
        responseIds: ["response-1"],
        answerIds: ["answer-1"],
        evidence: ["NPS 2/10"],
        recommendation: "Realizar contato de recuperação.",
      },
    ]);
  });

  it("analisa respostas dos ciclos de produção da empresa autorizada", async () => {
    const response = await GET(
      new Request("http://localhost/api/action-plans/diagnosis?companyId=company-a")
    );

    expect(response.status).toBe(200);

    await expect(response.json()).resolves.toMatchObject({
      analyzedResponses: 1,
      analyzedCycles: 2,
      opportunities: [
        { key: "nps-detractors", responseCount: 1 },
      ],
    });

    expect(mocks.requirePermission).toHaveBeenCalledWith(
      "ADMIN",
      "actionPlans:read"
    );

    expect(mocks.surveyCycleFindMany).toHaveBeenCalledWith({
      where: {
        companyId: "company-a",
        environment: "PRODUCTION",
        archivedAt: null,
      },
      select: { id: true },
    });

    expect(mocks.responseAnswerFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          companyId: "company-a",
          cycleId: { in: ["cycle-production-a", "cycle-production-b"] },
        }),
      })
    );

    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("analisa respostas dos ciclos de homologação quando TEST é solicitado", async () => {
    mocks.surveyCycleFindMany.mockResolvedValue([
      { id: "cycle-test-a" },
    ]);

    const response = await GET(
      new Request(
        "http://localhost/api/action-plans/diagnosis?companyId=company-a&environment=TEST"
      )
    );

    expect(response.status).toBe(200);

    expect(mocks.surveyCycleFindMany).toHaveBeenCalledWith({
      where: {
        companyId: "company-a",
        environment: "TEST",
        archivedAt: null,
      },
      select: { id: true },
    });

    expect(mocks.responseAnswerFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          companyId: "company-a",
          cycleId: { in: ["cycle-test-a"] },
        }),
      })
    );
  });

  it("rejeita ambientes diferentes de TEST e PRODUCTION", async () => {
    const response = await GET(
      new Request(
        "http://localhost/api/action-plans/diagnosis?companyId=company-a&environment=HOMOLOG"
      )
    );

    expect(response.status).toBe(400);
    expect(mocks.requireTenantContext).not.toHaveBeenCalled();
    expect(mocks.surveyCycleFindMany).not.toHaveBeenCalled();
  });

  it("mantém o diagnóstico limitado à empresa autorizada", async () => {
    await GET(
      new Request("http://localhost/api/action-plans/diagnosis?companyId=company-b")
    );

    expect(mocks.requireTenantContext).toHaveBeenCalledWith(
      expect.anything(),
      { userId: "user-a" },
      "company-b"
    );

    expect(mocks.surveyCycleFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ companyId: "company-a" }),
      })
    );

    expect(mocks.responseAnswerFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ companyId: "company-a" }),
      })
    );
  });

  it("retorna diagnóstico vazio quando não existem ciclos de produção", async () => {
    mocks.surveyCycleFindMany.mockResolvedValue([]);

    const response = await GET(
      new Request("http://localhost/api/action-plans/diagnosis?companyId=company-a")
    );

    expect(response.status).toBe(200);

    await expect(response.json()).resolves.toEqual({
      opportunities: [],
      analyzedResponses: 0,
      analyzedCycles: 0,
    });

    expect(mocks.responseAnswerFindMany).not.toHaveBeenCalled();
    expect(mocks.diagnoseActionOpportunities).not.toHaveBeenCalled();
  });

  it("bloqueia acesso quando o usuário não possui permissão", async () => {
    const error = new Error("Permission denied");
    error.name = "ForbiddenError";
    mocks.requirePermission.mockImplementation(() => {
      throw error;
    });

    const response = await GET(
      new Request("http://localhost/api/action-plans/diagnosis?companyId=company-a")
    );

    expect(response.status).toBe(403);
    expect(mocks.surveyCycleFindMany).not.toHaveBeenCalled();
    expect(mocks.responseAnswerFindMany).not.toHaveBeenCalled();
  });

  it("rejeita requisições sem empresa informada", async () => {
    const response = await GET(
      new Request("http://localhost/api/action-plans/diagnosis")
    );

    expect(response.status).toBe(400);
    expect(mocks.requireTenantContext).not.toHaveBeenCalled();
  });
});

