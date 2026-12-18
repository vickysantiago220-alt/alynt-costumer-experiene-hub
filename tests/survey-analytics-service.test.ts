import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import type { TenantContext } from "@/lib/tenancy/context";
import { SurveyAnalyticsService } from "@/lib/services/survey-analytics-service";

const admin = {
  userId: "user-a",
  companyId: "company-a",
  companySlug: "aliança",
  companyName: "Aliança",
  role: "ADMIN",
  membershipId: "membership-a",
} as TenantContext;

describe("SurveyAnalyticsService", () => {
  it("scopes response reporting by company, survey, cycle, and respondent audience", async () => {
    const submittedAt = new Date("2026-12-17T15:00:00.000Z");
    const responseFindMany = vi.fn(async () => [{
      id: "response-a",
      submittedAt,
      respondentEmail: null,
      respondentAudience: "CONSULTORIA",
      answersByScope: [{
        value: "Necessito de automação",
        question: { id: "question-a", text: "Qual necessidade?", type: "TEXT_LONG", position: 1, audience: "CONSULTORIA" },
      }],
    }]);
    const questionFindMany = vi.fn(async () => [{
      id: "question-a",
      text: "Qual necessidade?",
      type: "TEXT_LONG",
      position: 1,
      audience: "CONSULTORIA",
    }]);
    const prisma = {
      survey: { findFirst: vi.fn(async () => ({ id: "survey-a", name: "Diagnóstico", revisions: [{ id: "revision-a" }] })) },
      response: { findMany: responseFindMany },
      question: { findMany: questionFindMany },
    } as unknown as PrismaClient;

    const report = await new SurveyAnalyticsService(prisma).get(admin, "survey-a", {
      cycleId: "cycle-a",
      audience: "CONSULTORIA",
    });

    expect(responseFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { companyId: "company-a", surveyId: "survey-a", cycleId: "cycle-a", respondentAudience: "CONSULTORIA" },
    }));
    expect(report.totalParticipants).toBe(1);
    expect(report.totalAnswers).toBe(1);
    expect(report.participationByAudience).toEqual([{ audience: "CONSULTORIA", count: 1 }]);
    expect(report.questions[0]?.textResponses).toEqual([{
      value: "Necessito de automação",
      submittedAt,
      audience: "CONSULTORIA",
    }]);
  });

  it("escapes formula-prefixed answers in CSV exports", async () => {
    const submittedAt = new Date("2026-12-17T15:00:00.000Z");
    const prisma = {
      survey: { findFirst: vi.fn(async () => ({ id: "survey-a", name: "Diagnóstico", revisions: [{ id: "revision-a" }] })) },
      response: {
        findMany: vi.fn(async () => [{
          id: "response-a",
          submittedAt,
          respondentEmail: null,
          respondentAudience: "CLIENTE",
          answersByScope: [{
            value: "=1+1",
            question: { id: "question-a", text: "Resposta", type: "TEXT_SHORT", position: 1, audience: "CLIENTE" },
          }],
        }]),
      },
      question: {
        findMany: vi.fn(async () => [{
          id: "question-a",
          text: "Resposta",
          type: "TEXT_SHORT",
          position: 1,
          audience: "CLIENTE",
        }]),
      },
    } as unknown as PrismaClient;

    const csv = await new SurveyAnalyticsService(prisma).exportCsv(admin, "survey-a");
    expect(csv).toContain("\"'=1+1\"");
    expect(csv).toContain("\"CLIENTE\"");
  });

  it("counts each multiple-choice and grid selection separately in objective distributions", async () => {
    const response = {
      id: "response-a",
      submittedAt: new Date("2026-12-17T15:00:00.000Z"),
      respondentEmail: null,
      respondentAudience: "CLIENTE",
      answersByScope: [
        { value: ["A", "B"], question: { id: "multi", text: "Opções", type: "MULTIPLE_CHOICE", position: 1, audience: "CLIENTE" } },
        { value: { Facilidade: "Alta", Preço: ["Baixo", "Alto"] }, question: { id: "grid", text: "Grade", type: "MULTIPLE_CHOICE_GRID", position: 2, audience: "CLIENTE" } },
        { value: true, question: { id: "boolean", text: "Sim ou não", type: "YES_NO", position: 3, audience: "CLIENTE" } },
      ],
    };
    const questions = response.answersByScope.map(({ question }) => question);
    const prisma = {
      survey: { findFirst: vi.fn(async () => ({ id: "survey-a", name: "Pesquisa", revisions: [{ id: "revision-a" }] })) },
      response: { findMany: vi.fn(async () => [response]) },
      question: { findMany: vi.fn(async () => questions) },
    } as unknown as PrismaClient;

    const report = await new SurveyAnalyticsService(prisma).get(admin, "survey-a");
    expect(report.questions.map((question) => question.objectiveDistribution)).toEqual([
      [{ value: "A", count: 1 }, { value: "B", count: 1 }],
      [{ value: "Facilidade: Alta", count: 1 }, { value: "Preço: Alto", count: 1 }, { value: "Preço: Baixo", count: 1 }],
      [{ value: "Sim", count: 1 }],
    ]);
  });
});
