import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  surveyCycleFindMany: vi.fn(),
  responseAnswerFindMany: vi.fn(),
  membershipFindFirst: vi.fn(),
  actionPlanEvidenceFindMany: vi.fn(),
  actionPlanCreate: vi.fn(),
  evidenceCreateMany: vi.fn(),
  actionPlanFindFirstOrThrow: vi.fn(),
  transaction: vi.fn(),
  identityFromRequest: vi.fn(),
  requireTenantContext: vi.fn(),
  requirePermission: vi.fn(),
  diagnoseActionOpportunities: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    surveyCycle: { findMany: mocks.surveyCycleFindMany },
    responseAnswer: { findMany: mocks.responseAnswerFindMany },
    membership: { findFirst: mocks.membershipFindFirst },
    actionPlanEvidence: { findMany: mocks.actionPlanEvidenceFindMany },
    $transaction: mocks.transaction,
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

import { POST } from "@/app/api/action-plans/diagnosis/approve/route";

const opportunity = {
  key: "theme-sistema",
  title: "Sistema e tecnologia",
  description: "Comentários apontam problemas no sistema.",
  priority: "HIGH" as const,
  responseCount: 2,
  answerCount: 2,
  responseIds: ["response-1", "response-2"],
  answerIds: ["answer-1", "answer-2"],
  evidence: ["Sistema apresenta erro", "Plataforma instável"],
  recommendation: "Investigar os erros relatados.",
};

const answerRows = [
  {
    id: "answer-1",
    responseId: "response-1",
    value: "O sistema apresenta erro",
    responseScope: {
      id: "response-1",
      surveyId: "survey-1",
      revisionId: "revision-1",
      cycleId: "cycle-1",
    },
    question: {
      text: "Comentário",
      type: "TEXT",
      minValue: null,
      maxValue: null,
    },
  },
  {
    id: "answer-2",
    responseId: "response-2",
    value: "A plataforma está instável",
    responseScope: {
      id: "response-2",
      surveyId: "survey-1",
      revisionId: "revision-1",
      cycleId: "cycle-1",
    },
    question: {
      text: "Descreva sua experiência",
      type: "TEXT_LONG",
      minValue: null,
      maxValue: null,
    },
  },
];

function makeRequest(
  body: Record<string, unknown> = {
    opportunityKey: "theme-sistema",
  },
  url = "http://localhost/api/action-plans/diagnosis/approve?companyId=company-a",
) {
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/action-plans/diagnosis/approve", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.requirePermission.mockImplementation(() => undefined);

    mocks.identityFromRequest.mockReturnValue({ userId: "user-a" });

    mocks.requireTenantContext.mockResolvedValue({
      userId: "user-a",
      companyId: "company-a",
      companySlug: "empresa-a",
      companyName: "Empresa A",
      role: "ADMIN",
      membershipId: "membership-a",
    });

    mocks.surveyCycleFindMany.mockResolvedValue([{ id: "cycle-1" }]);
    mocks.responseAnswerFindMany.mockResolvedValue(answerRows);
    mocks.membershipFindFirst.mockResolvedValue({ id: "membership-a" });
    mocks.actionPlanEvidenceFindMany.mockResolvedValue([]);
    mocks.diagnoseActionOpportunities.mockReturnValue([opportunity]);

    mocks.actionPlanCreate.mockResolvedValue({ id: "plan-1" });
    mocks.evidenceCreateMany.mockResolvedValue({ count: 2 });
    mocks.actionPlanFindFirstOrThrow.mockResolvedValue({
      id: "plan-1",
      companyId: "company-a",
      title: "Sistema e tecnologia",
      evidence: [],
    });

    mocks.transaction.mockImplementation(async (callback) =>
      callback({
        actionPlan: {
          create: mocks.actionPlanCreate,
          findFirstOrThrow: mocks.actionPlanFindFirstOrThrow,
        },
        actionPlanEvidence: {
          findMany: mocks.actionPlanEvidenceFindMany,
          createMany: mocks.evidenceCreateMany,
        },
      }),
    );
  });

  it("aprova uma oportunidade e vincula todas as respostas como evidências", async () => {
    const response = await POST(makeRequest());

    expect(response.status).toBe(201);

    await expect(response.json()).resolves.toMatchObject({
      plan: {
        id: "plan-1",
        companyId: "company-a",
      },
    });

    expect(mocks.requirePermission).toHaveBeenCalledWith(
      "ADMIN",
      "actionPlans:write",
    );

    expect(mocks.actionPlanCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        companyId: "company-a",
        responseId: "response-1",
        feedbackAnswerId: "answer-1",
        title: "Sistema e tecnologia",
        priority: "HIGH",
      }),
    });

    expect(mocks.evidenceCreateMany).toHaveBeenCalledWith({
      data: expect.arrayContaining([
        expect.objectContaining({
          companyId: "company-a",
          actionPlanId: "plan-1",
          responseAnswerId: "answer-1",
        }),
        expect.objectContaining({
          companyId: "company-a",
          actionPlanId: "plan-1",
          responseAnswerId: "answer-2",
        }),
      ]),
    });

    expect(mocks.evidenceCreateMany.mock.calls[0][0].data).toHaveLength(2);
  });

  it("recalcula o diagnóstico no servidor usando as respostas autorizadas", async () => {
    const response = await POST(makeRequest());

    expect(response.status).toBe(201);

    expect(mocks.diagnoseActionOpportunities).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ id: "answer-1" }),
        expect.objectContaining({ id: "answer-2" }),
      ]),
    );

    expect(mocks.evidenceCreateMany).toHaveBeenCalledWith({
      data: expect.arrayContaining([
        expect.objectContaining({ responseAnswerId: "answer-1" }),
        expect.objectContaining({ responseAnswerId: "answer-2" }),
      ]),
    });
  });

  it("mantém a consulta de ciclos e respostas limitada à empresa autorizada", async () => {
    await POST(makeRequest());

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
          cycleId: { in: ["cycle-1"] },
        }),
      }),
    );
  });

  it("bloqueia usuário sem permissão para criar planos", async () => {
    const error = new Error("Permission denied");
    error.name = "ForbiddenError";

    mocks.requirePermission.mockImplementation(() => {
      throw error;
    });

    const response = await POST(makeRequest());

    expect(response.status).toBe(403);
    expect(mocks.surveyCycleFindMany).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("rejeita requisição sem empresa informada", async () => {
    const response = await POST(
      makeRequest(
        { opportunityKey: "theme-sistema" },
        "http://localhost/api/action-plans/diagnosis/approve",
      ),
    );

    expect(response.status).toBe(400);
    expect(mocks.requireTenantContext).not.toHaveBeenCalled();
  });

  it("retorna erro quando não existem ciclos no ambiente solicitado", async () => {
    mocks.surveyCycleFindMany.mockResolvedValue([]);

    const response = await POST(makeRequest());

    expect(response.status).toBe(422);
    expect(mocks.responseAnswerFindMany).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("não cria plano quando a oportunidade não existe no diagnóstico atualizado", async () => {
    mocks.diagnoseActionOpportunities.mockReturnValue([]);

    const response = await POST(makeRequest());

    expect(response.status).toBe(404);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("impede aprovação repetida quando todas as evidências já estão vinculadas a um plano ativo", async () => {
    mocks.actionPlanEvidenceFindMany.mockResolvedValue([
      { actionPlanId: "existing-plan", responseAnswerId: "answer-1" },
      { actionPlanId: "existing-plan", responseAnswerId: "answer-2" },
    ]);

    const response = await POST(makeRequest());

    expect(response.status).toBe(409);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("rejeita responsável sem vínculo ativo com a empresa", async () => {
    mocks.membershipFindFirst.mockResolvedValue(null);

    const response = await POST(
      makeRequest({
        opportunityKey: "theme-sistema",
        assigneeMembershipId: "membership-other",
      }),
    );

    expect(response.status).toBe(422);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
});

