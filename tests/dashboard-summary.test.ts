import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  surveyCycleFindMany: vi.fn(),
  surveyCount: vi.fn(),
  surveyCycleCount: vi.fn(),
  responseCount: vi.fn(),
  actionPlanCount: vi.fn(),
  responseAnswerFindMany: vi.fn(),
  identityFromRequest: vi.fn(),
  requireTenantContext: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    survey: { count: mocks.surveyCount },
    surveyCycle: {
      findMany: mocks.surveyCycleFindMany,
      count: mocks.surveyCycleCount,
    },
    response: { count: mocks.responseCount },
    actionPlan: { count: mocks.actionPlanCount },
    responseAnswer: { findMany: mocks.responseAnswerFindMany },
  },
}));

vi.mock("@/lib/auth/session", () => ({
  identityFromRequest: mocks.identityFromRequest,
}));

vi.mock("@/lib/tenancy/context", () => ({
  requireTenantContext: mocks.requireTenantContext,
}));

import { GET } from "@/app/api/dashboard/summary/route";

describe("GET /api/dashboard/summary", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.identityFromRequest.mockReturnValue({ userId: "user-a" });

    mocks.requireTenantContext.mockResolvedValue({
      userId: "user-a",
      companyId: "company-a",
      companySlug: "evolutionsoft",
      companyName: "EvolutionSoft",
      role: "ADMIN",
      membershipId: "membership-a",
    });

    mocks.surveyCycleFindMany.mockResolvedValue([
      { id: "cycle-production-a" },
      { id: "cycle-production-b" },
    ]);

    mocks.surveyCount.mockResolvedValue(3);
    mocks.surveyCycleCount.mockResolvedValue(2);
    mocks.responseCount.mockResolvedValue(25);
    mocks.actionPlanCount.mockResolvedValue(4);

    mocks.responseAnswerFindMany.mockResolvedValue([
      { value: 10, question: { type: "NPS", minValue: 0, maxValue: 10 } },
      { value: 9, question: { type: "NPS", minValue: 0, maxValue: 10 } },
      { value: 8, question: { type: "NPS", minValue: 0, maxValue: 10 } },
      { value: 7, question: { type: "NPS", minValue: 0, maxValue: 10 } },
      { value: 6, question: { type: "NPS", minValue: 0, maxValue: 10 } },
      { value: 0, question: { type: "NPS", minValue: 0, maxValue: 10 } },
      { value: 5, question: { type: "CSAT", minValue: 1, maxValue: 5 } },
      { value: 4, question: { type: "CSAT", minValue: 1, maxValue: 5 } },
      { value: 3, question: { type: "CSAT", minValue: 1, maxValue: 5 } },
      { value: 2, question: { type: "CSAT", minValue: 1, maxValue: 5 } },
      { value: 5, question: { type: "CES", minValue: 1, maxValue: 5 } },
      { value: 3, question: { type: "CES", minValue: 1, maxValue: 5 } },
    ]);
  });

  it("calculates NPS, CSAT and CES using production answers", async () => {
    const response = await GET(
      new Request("http://localhost/api/dashboard/summary?companyId=company-a"),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      surveys: 3,
      openCycles: 2,
      responses: 25,
      openActionPlans: 4,
      nps: {
        score: 0,
        total: 6,
        promoters: 2,
        passives: 2,
        detractors: 2,
      },
      csat: {
        score: 50,
        total: 4,
        satisfied: 2,
        unsatisfied: 2,
      },
      ces: {
        average: 4,
        total: 2,
        distribution: { "3": 1, "5": 1 },
      },
    });

    expect(mocks.responseAnswerFindMany).toHaveBeenCalledWith({
      where: {
        companyId: "company-a",
        cycleId: { in: ["cycle-production-a", "cycle-production-b"] },
        question: {
          is: { type: { in: ["NPS", "CSAT", "CES"] } },
        },
      },
      select: {
        value: true,
        question: {
          select: {
            type: true,
            minValue: true,
            maxValue: true,
          },
        },
      },
    });
  });

  it("keeps the dashboard scoped to the selected company", async () => {
    await GET(
      new Request("http://localhost/api/dashboard/summary?companyId=company-b"),
    );

    expect(mocks.requireTenantContext).toHaveBeenCalledWith(
      expect.anything(),
      { userId: "user-a" },
      "company-b",
    );

    expect(mocks.surveyCycleFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ companyId: "company-a" }),
      }),
    );

    expect(mocks.responseAnswerFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ companyId: "company-a" }),
      }),
    );
  });

  it("returns empty metrics when there are no production cycles", async () => {
    mocks.surveyCycleFindMany.mockResolvedValue([]);
    mocks.responseAnswerFindMany.mockResolvedValue([]);

    const response = await GET(
      new Request("http://localhost/api/dashboard/summary?companyId=company-a"),
    );

    const data = await response.json();

    expect(data.nps.score).toBeNull();
    expect(data.csat).toEqual({
      score: null,
      total: 0,
      satisfied: 0,
      unsatisfied: 0,
    });
    expect(data.ces).toEqual({
      average: null,
      total: 0,
      distribution: {},
    });
  });

  it("ignores invalid metric values", async () => {
    mocks.responseAnswerFindMany.mockResolvedValue([
      { value: 11, question: { type: "NPS", minValue: 0, maxValue: 10 } },
      { value: "5", question: { type: "CSAT", minValue: 1, maxValue: 5 } },
      { value: 6, question: { type: "CSAT", minValue: 1, maxValue: 5 } },
      { value: 0, question: { type: "CES", minValue: 1, maxValue: 5 } },
    ]);

    const response = await GET(
      new Request("http://localhost/api/dashboard/summary?companyId=company-a"),
    );

    const data = await response.json();

    expect(data.nps.total).toBe(0);
    expect(data.csat.total).toBe(0);
    expect(data.ces.total).toBe(0);
  });

  it("rejects requests without a company context", async () => {
    const response = await GET(
      new Request("http://localhost/api/dashboard/summary"),
    );

    expect(response.status).toBe(400);
    expect(mocks.requireTenantContext).not.toHaveBeenCalled();
  });
});
