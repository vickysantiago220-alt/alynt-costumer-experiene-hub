import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import type { TenantContext } from "@/lib/tenancy/context";
import { SurveyService, CycleService, QuestionService, ResponseService } from "@/lib/services/tenant-services";
import { SurveyFormService } from "@/lib/services/survey-form-service";
import { cycleCreateSchema, surveyDraftSchema } from "@/lib/validations/surveys";
import { publicResponseSubmissionSchema, responseSubmissionSchema } from "@/lib/validations/responses";
import { tenantViewKey } from "@/lib/tenancy/view-key";

const analyst = { userId: "u1", companyId: "company-a", companySlug: "evolutionsoft", companyName: "EvolutionSoft", role: "ANALYST", membershipId: "m1" } as TenantContext;
const admin = { ...analyst, role: "ADMIN" } as TenantContext;
const otherCompanyAdmin = { ...admin, companyId: "company-b", companySlug: "evolution-mkt", companyName: "Evolution MKT" } as TenantContext;

describe("tenant context UI reset", () => {
  it("uses a distinct remount key when the selected company changes", () => {
    expect(tenantViewKey("company-a")).not.toBe(tenantViewKey("company-b"));
    expect(tenantViewKey(undefined)).not.toBe(tenantViewKey("company-a"));
  });
});

describe("survey authorization and tenant isolation", () => {
  it("scopes survey, question and cycle reads to the authorized company", async () => {
    const surveyFindMany = vi.fn(async (_args: { where: Record<string, unknown> }) => []);
    const questionFindMany = vi.fn(async (_args: { where: Record<string, unknown> }) => []);
    const cycleFindMany = vi.fn(async (_args: { where: Record<string, unknown> }) => []);
    const responseFindMany = vi.fn(async (_args: { where: Record<string, unknown> }) => []);
    const prisma = {
      survey: { findMany: surveyFindMany },
      question: { findMany: questionFindMany },
      surveyCycle: { findMany: cycleFindMany },
      response: { findMany: responseFindMany },
    } as unknown as PrismaClient;

    await new SurveyService(prisma).list(analyst);
    await new QuestionService(prisma).list(analyst, "revision-a");
    await new CycleService(prisma).list(analyst, "survey-a");
    await new ResponseService(prisma).list(analyst, "cycle-a");

    expect(surveyFindMany.mock.calls[0]?.[0].where).toMatchObject({ companyId: "company-a" });
    expect(questionFindMany.mock.calls[0]?.[0].where).toEqual({ companyId: "company-a", revisionId: "revision-a" });
    expect(cycleFindMany.mock.calls[0]?.[0].where).toMatchObject({ companyId: "company-a", surveyId: "survey-a" });
    expect(responseFindMany.mock.calls[0]?.[0].where).toEqual({ companyId: "company-a", cycleId: "cycle-a" });
  });

  it("allows analysts to read but denies survey, question and cycle management", async () => {
    const prisma = {} as PrismaClient;
    await expect(new SurveyService(prisma).create(analyst, { name: "A", type: "CUSTOM", questions: [] })).rejects.toThrow("Permission denied");
    await expect(new SurveyService(prisma).updateDraft(analyst, "s1", {})).rejects.toThrow("Permission denied");
    await expect(new CycleService(prisma).create(analyst, "s1", { name: "Ciclo" })).rejects.toThrow("Permission denied");
    await expect(new QuestionService(prisma).replaceDraft(analyst, "s1", {})).rejects.toThrow("Permission denied");
  });
});

describe("survey cycle lifecycle", () => {
  it("validates ordered dates and only creates a cycle against a published revision", async () => {
    expect(cycleCreateSchema.safeParse({ name: "Período", startsAt: "2026-05-01", endsAt: "2026-04-01" }).success).toBe(false);
    const create = vi.fn(async (args: { data: Record<string, unknown> }) => args.data);
    const transaction = vi.fn(async (callback: (tx: unknown) => unknown) => callback({
      survey: { findFirst: async () => ({ id: "survey-a", revisions: [{ id: "revision-published", type: "NPS" }] }) },
      surveyCycle: { create },
      surveyForm: { create: async ({ data }: { data: Record<string, unknown> }) => ({ ...data, id: "form-a", sources: [] }) },
    }));
    const prisma = { $transaction: transaction } as unknown as PrismaClient;

    await new CycleService(prisma).create(admin, "survey-a", { name: "Ciclo Q2", environment: "TEST", startsAt: "2026-04-01", endsAt: "2026-06-30" });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ companyId: "company-a", surveyId: "survey-a", revisionId: "revision-published", name: "Ciclo Q2" }) }));
    expect(transaction).toHaveBeenCalledOnce();
  });

  it("allows multiple cycles in different custom periods without imposing a cadence", async () => {
    const created: Array<Record<string, unknown>> = [];
    const transaction = async (callback: (tx: unknown) => unknown) => callback({
      survey: { findFirst: async () => ({ id: "survey-a", revisions: [{ id: "revision-published", type: "NPS" }] }) },
      surveyCycle: { create: async ({ data }: { data: Record<string, unknown> }) => { created.push(data); return data; } },
      surveyForm: { create: async ({ data }: { data: Record<string, unknown> }) => ({ ...data, id: `form-${created.length}`, sources: [] }) },
    });
    const prisma = { $transaction: transaction } as unknown as PrismaClient;
    const service = new CycleService(prisma);
    await service.create(admin, "survey-a", { name: "Piloto", environment: "TEST", startsAt: "2026-02-03", endsAt: "2026-02-18" });
    await service.create(admin, "survey-a", { name: "Retorno", environment: "TEST", startsAt: "2026-08-11", endsAt: "2026-09-02" });
    expect(created).toHaveLength(2);
    expect(created[0]?.startsAt).not.toEqual(created[1]?.startsAt);
    expect(created.map((cycle) => cycle.name)).toEqual(["Piloto", "Retorno"]);
  });

  it("rejects creation when the survey has no published revision", async () => {
    const prisma = { $transaction: async (callback: (tx: unknown) => unknown) => callback({
      survey: { findFirst: async () => ({ id: "survey-a", revisions: [] }) },
      surveyCycle: { create: vi.fn() },
    }) } as unknown as PrismaClient;
    await expect(new CycleService(prisma).create(admin, "survey-a", { name: "Ciclo", environment: "TEST" })).rejects.toThrow("revisão publicada");
  });

  it("does not allow non-NPS surveys to create cycles", async () => {
    const cycleCreate = vi.fn();
    const prisma = { $transaction: async (callback: (tx: unknown) => unknown) => callback({
      survey: { findFirst: async () => ({ id: "survey-a", revisions: [{ id: "revision-published", type: "CUSTOM" }] }) },
      surveyCycle: { create: cycleCreate },
    }) } as unknown as PrismaClient;
    await expect(new CycleService(prisma).create(admin, "survey-a", { name: "Ciclo", environment: "TEST" })).rejects.toThrow("Somente pesquisas NPS");
    expect(cycleCreate).not.toHaveBeenCalled();
  });
});

describe("survey revision and required question invariants", () => {
  it("accepts ordered dropdown options and rejects empty or duplicate alternatives", () => {
    const question = { text: "Favorite color", type: "DROPDOWN", options: ["Blue", "Green"], required: false };
    expect(surveyDraftSchema.safeParse({ name: "Survey", type: "CUSTOM", questions: [question] }).success).toBe(true);
    expect(surveyDraftSchema.safeParse({ name: "Survey", type: "CUSTOM", questions: [{ ...question, options: ["Blue", " "] }] }).success).toBe(false);
    expect(surveyDraftSchema.safeParse({ name: "Survey", type: "CUSTOM", questions: [{ ...question, options: ["Blue", "blue"] }] }).success).toBe(false);
    expect(surveyDraftSchema.safeParse({ name: "Survey", type: "CUSTOM", questions: [{ text: "Legacy text", type: "TEXT", options: null }] }).success).toBe(true);
  });

  it("requires a survey audience before accepting audience-specific questions", () => {
    const question = { text: "Quais obstáculos você encontra?", type: "TEXT_LONG", audience: "CONSULTORIA" };
    expect(surveyDraftSchema.safeParse({ name: "Diagnóstico", type: "CUSTOM", questions: [question] }).success).toBe(false);
    expect(surveyDraftSchema.safeParse({ name: "Diagnóstico", type: "CUSTOM", targetAudience: "BOTH", questions: [question] }).success).toBe(true);
    expect(surveyDraftSchema.safeParse({ name: "Pesquisa legada", type: "NPS", questions: [{ text: "Recomendação", type: "NPS" }] }).success).toBe(true);
  });

  it("only publishes a both-audience revision when both respondent groups have questions", async () => {
    const revisionUpdate = vi.fn(async () => undefined);
    const surveyUpdate = vi.fn(async ({ data }: { data: Record<string, unknown> }) => data);
    const tx = {
      survey: {
        findFirst: async () => ({
          id: "survey-a",
          revisions: [{
            id: "revision-a",
            type: "CUSTOM",
            targetAudience: "BOTH",
            questions: [{ audience: "CONSULTORIA" }],
          }],
        }),
        update: surveyUpdate,
      },
      surveyRevision: { update: revisionUpdate },
    };
    const prisma = {
      $transaction: async (callback: (value: unknown) => unknown) => callback(tx),
    } as unknown as PrismaClient;

    await expect(new SurveyService(prisma).publish(admin, "survey-a")).rejects.toThrow("uma pergunta para consultoria e uma para clientes");
    expect(revisionUpdate).not.toHaveBeenCalled();
    expect(surveyUpdate).not.toHaveBeenCalled();
  });

  it("records the publication timestamp on successful publication", async () => {
    const revisionUpdate = vi.fn(async () => undefined);
    const surveyUpdate = vi.fn(async ({ data }: { data: Record<string, unknown> }) => data);
    const tx = {
      survey: {
        findFirst: async () => ({
          id: "survey-a",
          revisions: [{
            id: "revision-a",
            type: "CUSTOM",
            targetAudience: "BOTH",
            questions: [{ audience: "BOTH" }],
          }],
        }),
        update: surveyUpdate,
      },
      surveyRevision: { update: revisionUpdate },
      surveyForm: {
        findFirst: async () => null,
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => data),
      },
    };
    const prisma = {
      $transaction: async (callback: (value: unknown) => unknown) => callback(tx),
    } as unknown as PrismaClient;

    await new SurveyService(prisma).publish(admin, "survey-a");
    expect(revisionUpdate).toHaveBeenCalledWith({
      where: { id: "revision-a" },
      data: { status: "PUBLISHED", publishedAt: expect.any(Date) },
    });
    expect(surveyUpdate).toHaveBeenCalledWith({
      where: { id: "survey-a" },
      data: { status: "ACTIVE" },
    });
  });

  it("keeps single choice, checkboxes, and dropdown answer cardinality distinct", () => {
    const validate = (type: "SINGLE_CHOICE" | "MULTIPLE_CHOICE" | "DROPDOWN", value: unknown) => responseSubmissionSchema({
      companyId: "company-a", surveyId: "survey-a", revisionId: "revision-a", cycleId: "cycle-a",
      questions: [{ id: "question-a", type, minValue: null, maxValue: null, options: ["Blue", "Green"] }],
    }).safeParse({ cycleId: "cycle-a", integrationId: "integration-a", ingestionKey: "1234567890123456", answers: [{ questionId: "question-a", value }] }).success;
    expect(validate("SINGLE_CHOICE", "Blue")).toBe(true);
    expect(validate("SINGLE_CHOICE", ["Blue", "Green"])).toBe(false);
    expect(validate("MULTIPLE_CHOICE", ["Blue", "Green"])).toBe(true);
    expect(validate("MULTIPLE_CHOICE", "Blue")).toBe(false);
    expect(validate("DROPDOWN", "Green")).toBe(true);
    expect(validate("DROPDOWN", ["Green"])).toBe(false);
  });

  it("validates stars, email, date, yes/no, and grid answers against their dynamic configuration", () => {
    const binding = {
      companyId: "company-a",
      surveyId: "survey-a",
      revisionId: "revision-a",
      cycleId: null,
      questions: [
        { id: "stars", type: "STAR_RATING" as const, minValue: 1, maxValue: 5, options: null },
        { id: "email", type: "EMAIL" as const, minValue: null, maxValue: null, options: null },
        { id: "date", type: "DATE" as const, minValue: null, maxValue: null, options: null },
        { id: "yes-no", type: "YES_NO" as const, minValue: null, maxValue: null, options: null },
        { id: "grid", type: "MULTIPLE_CHOICE_GRID" as const, required: false, minValue: null, maxValue: null, options: null, settings: { rows: ["Uso", "Preço"], columns: ["Baixo", "Alto"], selectionMode: "SINGLE" as const } },
      ],
    };
    const validate = (questionId: string, value: unknown) => publicResponseSubmissionSchema(binding).safeParse({
      answers: [{ questionId, value }],
    }).success;

    expect(validate("stars", 4)).toBe(true);
    expect(validate("stars", 4.5)).toBe(false);
    expect(validate("email", "respondente@example.com")).toBe(true);
    expect(validate("email", "inválido")).toBe(false);
    expect(validate("date", "2026-12-17")).toBe(true);
    expect(validate("date", "17/12/2026")).toBe(false);
    expect(validate("yes-no", true)).toBe(true);
    expect(validate("yes-no", "sim")).toBe(false);
    expect(validate("grid", { Uso: "Baixo", Preço: "Alto" })).toBe(true);
    expect(validate("grid", { Uso: "Inválido", Preço: "Alto" })).toBe(false);
    expect(validate("grid", { Uso: "Baixo", Desconhecida: "Alto" })).toBe(false);
  });

  it("persists sections and grid question configuration as editable revision data", async () => {
    const questionCreateMany = vi.fn(async () => undefined);
    const sectionCreate = vi.fn(async () => ({ id: "section-a" }));
    const revisionUpdate = vi.fn(async () => undefined);
    const tx = {
      survey: {
        findFirst: async () => ({ id: "survey-a", name: "Original", description: null, status: "ACTIVE", archivedAt: null, revisions: [{ id: "revision-1", version: 1, status: "PUBLISHED", type: "CUSTOM", questions: [], sections: [] }] }),
        update: vi.fn(async () => undefined),
        findFirstOrThrow: vi.fn(async () => ({ revisions: [{ id: "revision-2", questions: [], sections: [] }] })),
      },
      surveyRevision: { create: vi.fn(async () => ({ id: "revision-2" })), update: revisionUpdate },
      question: { deleteMany: vi.fn(async () => undefined), createMany: questionCreateMany },
      surveySection: { deleteMany: vi.fn(async () => undefined), create: sectionCreate },
    };
    const prisma = { $transaction: async (callback: (value: unknown) => unknown) => callback(tx) } as unknown as PrismaClient;

    await new SurveyService(prisma).updateDraft(admin, "survey-a", {
      name: "Pesquisa dinâmica",
      type: "CUSTOM",
      targetAudience: "BOTH",
      sections: [{
        title: "Contexto",
        description: "Seção de teste",
        questions: [{
          text: "Avalie os itens",
          type: "MULTIPLE_CHOICE_GRID",
          audience: "CLIENTE",
          required: true,
          settings: { rows: ["Facilidade"], columns: ["Baixa", "Alta"], selectionMode: "SINGLE" },
        }],
      }],
    });

    expect(sectionCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ companyId: "company-a", surveyId: "survey-a", revisionId: "revision-2", title: "Contexto", position: 1 }), select: { id: true } });
    expect(questionCreateMany).toHaveBeenCalledWith({ data: [expect.objectContaining({ sectionId: "section-a", position: 1, type: "MULTIPLE_CHOICE_GRID", settings: { rows: ["Facilidade"], columns: ["Baixa", "Alta"], selectionMode: "SINGLE" }, required: true })] });
    expect(revisionUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ snapshot: expect.objectContaining({ sections: [expect.objectContaining({ title: "Contexto" })] }) }) }));
  });

  it("creates a new draft and never updates the published revision", async () => {
    const publishedRevision = { id: "revision-1", version: 1, status: "PUBLISHED", type: "CUSTOM", questions: [] };
    const revisionCreate = vi.fn(async () => ({ id: "revision-2" }));
    const revisionUpdate = vi.fn(async () => undefined);
    const surveyUpdate = vi.fn(async () => undefined);
    const questionCreateMany = vi.fn(async () => undefined);
    const surveyFindFirstOrThrow = vi.fn(async () => ({ revisions: [{ id: "revision-2", questions: [] }] }));
    const tx = {
      survey: {
        findFirst: async () => ({ id: "survey-a", name: "Original", description: null, status: "ACTIVE", archivedAt: null, revisions: [publishedRevision] }),
        update: surveyUpdate,
        findFirstOrThrow: surveyFindFirstOrThrow,
      },
      surveyRevision: { create: revisionCreate, update: revisionUpdate },
      question: { deleteMany: vi.fn(async () => undefined), createMany: questionCreateMany },
      surveySection: { deleteMany: vi.fn(async () => undefined) },
    };
    const prisma = { $transaction: async (callback: (value: unknown) => unknown) => callback(tx) } as unknown as PrismaClient;

    await new SurveyService(prisma).updateDraft(admin, "survey-a", { name: "Updated", type: "CUSTOM", targetAudience: "BOTH", questions: [{ text: "Question", type: "DROPDOWN", audience: "CONSULTORIA", required: true, options: ["Blue", "Green"] }] });
    expect(revisionCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ version: 2, status: "DRAFT" }) }));
    expect(revisionUpdate).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "revision-2" } }));
    expect(questionCreateMany).toHaveBeenCalledWith({ data: [expect.objectContaining({ companyId: "company-a", surveyId: "survey-a", revisionId: "revision-2", position: 1, required: true, type: "DROPDOWN", audience: "CONSULTORIA", options: ["Blue", "Green"] })] });
    expect(revisionUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ targetAudience: "BOTH", snapshot: expect.objectContaining({ targetAudience: "BOTH", questions: [expect.objectContaining({ type: "DROPDOWN", audience: "CONSULTORIA", options: ["Blue", "Green"] })] }) }) }));
    expect(revisionUpdate).not.toHaveBeenCalledWith(expect.objectContaining({ where: { id: "revision-1" } }));
  });

  it("rejects submissions that omit required questions", () => {
    const schema = responseSubmissionSchema({
      companyId: "company-a", surveyId: "survey-a", revisionId: "revision-a", cycleId: "cycle-a",
      questions: [{ id: "required-q", type: "TEXT_SHORT", required: true, minValue: null, maxValue: null, options: null }],
    });
    expect(schema.safeParse({ cycleId: "cycle-a", integrationId: "integration-a", ingestionKey: "1234567890123456", answers: [] }).success).toBe(false);
  });
});

describe("response creation with tenant-scoped answer rows", () => {
  it("persists response and answers in one transaction without mixing checked nested and scalar inputs", async () => {
    const responseCreate = vi.fn(async (_args: Record<string, unknown>) => ({ id: "response-a" }));
    const answerCreateMany = vi.fn(async () => ({ count: 1 }));
    const responseRead = vi.fn(async () => ({ id: "response-a", answers: [{ id: "answer-a" }] }));
    const tx = {
      surveyCycleIntegration: { findFirst: async () => ({ cycleId: "cycle-a", companyId: "company-a", surveyId: "survey-a", revisionId: "revision-a" }) },
      question: { findMany: async () => [{ id: "question-a", type: "TEXT_SHORT", required: false, minValue: null, maxValue: null, options: null }] },
      response: { findFirst: async () => null, create: responseCreate, findUniqueOrThrow: responseRead },
      responseAnswer: { createMany: answerCreateMany },
    };
    const prisma = { $transaction: async (callback: (value: unknown) => unknown) => callback(tx) } as unknown as PrismaClient;

    const result = await new ResponseService(prisma).submit(admin, {
      cycleId: "cycle-a", integrationId: "integration-a", ingestionKey: "0123456789abcdef",
      answers: [{ questionId: "question-a", value: "A response" }],
    });

    expect(result).toMatchObject({ duplicate: false, response: { id: "response-a" } });
    expect(responseCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ companyId: "company-a", surveyId: "survey-a", revisionId: "revision-a", cycleId: "cycle-a" }),
      select: { id: true },
    }));
    expect(responseCreate.mock.calls[0]?.[0]).not.toHaveProperty("data.answers");
    expect(answerCreateMany).toHaveBeenCalledWith({ data: [{ companyId: "company-a", surveyId: "survey-a", revisionId: "revision-a", cycleId: "cycle-a", responseId: "response-a", questionId: "question-a", value: "A response" }] });
    expect(responseRead).toHaveBeenCalledWith({ where: { id: "response-a" }, include: { answers: true } });
  });
});

describe("logical form and provider sources", () => {
  it("allows exactly one Forms primary and one declared linked Sheets source on one form", async () => {
    const sources: Array<Record<string, unknown>> = [];
    const legacy = vi.fn(async () => ({}));
    const integrations: Record<string, { id: string; provider: string; externalFormId: string; status: string }> = {
      forms: { id: "forms", provider: "GOOGLE_FORMS", externalFormId: "form-resource", status: "INACTIVE" },
      sheets: { id: "sheets", provider: "GOOGLE_SHEETS", externalFormId: "sheet-resource", status: "INACTIVE" },
      sheets2: { id: "sheets2", provider: "GOOGLE_SHEETS", externalFormId: "sheet-resource-2", status: "INACTIVE" },
    };
    const tx = {
      surveyForm: { findFirst: async () => ({ id: "logical-form", companyId: "company-a", cycleId: "cycle-a", surveyId: "survey-a", revisionId: "revision-a", sources }) },
      integration: { findFirst: async ({ where }: { where: { id: string; companyId: string } }) => where.companyId === "company-a" ? integrations[where.id] ?? null : null },
      surveyFormSource: { create: async ({ data }: { data: Record<string, unknown> }) => { const row = { id: `source-${sources.length}`, ...data }; sources.push(row); return row; } },
      surveyCycleIntegration: { upsert: legacy },
    };
    const prisma = { $transaction: async (callback: (value: unknown) => unknown) => callback(tx) } as unknown as PrismaClient;
    const service = new SurveyFormService(prisma);
    await service.addSource(admin, "logical-form", { integrationId: "forms", externalResourceId: "form-resource" });
    await service.addSource(admin, "logical-form", { integrationId: "sheets", externalResourceId: "sheet-resource", linkedFormExternalResourceId: "form-resource" });
    expect(sources.map((source) => source.sourceRole)).toEqual(["PRIMARY", "COMPLEMENTARY"]);
    expect(legacy).toHaveBeenCalledTimes(2);
    await expect(service.addSource(admin, "logical-form", { integrationId: "sheets", externalResourceId: "sheet-resource", linkedFormExternalResourceId: "form-resource" })).resolves.toMatchObject({ sourceRole: "COMPLEMENTARY" });
    await expect(service.addSource(admin, "logical-form", { integrationId: "sheets2", externalResourceId: "sheet-resource-2", linkedFormExternalResourceId: "form-resource" })).rejects.toThrow("já possui uma fonte complementar");
  });

  it("enforces company scope for form and integration lookups", async () => {
    const create = vi.fn();
    const tx = {
      surveyForm: { findFirst: async ({ where }: { where: { id: string; companyId: string } }) => where.companyId === "company-a" && where.id === "form-a" ? ({ id: "form-a", sources: [] }) : null },
      integration: { findFirst: async () => null },
      surveyFormSource: { create },
    };
    const prisma = { $transaction: async (callback: (value: unknown) => unknown) => callback(tx) } as unknown as PrismaClient;
    await expect(new SurveyFormService(prisma).addSource(admin, "foreign-form", { integrationId: "foreign", externalResourceId: "resource" })).rejects.toThrow("Survey form not found");
    expect(create).not.toHaveBeenCalled();
  });

  it("denies analysts from managing form sources", async () => {
    await expect(new SurveyFormService({} as PrismaClient).addSource(analyst, "form-a", { integrationId: "i", externalResourceId: "resource" })).rejects.toThrow("Permission denied");
  });

  it("keeps each administrator's survey and response queries in the selected company", async () => {
    const surveyScopes: string[] = [];
    const responseScopes: string[] = [];
    const prisma = {
      survey: { findMany: async ({ where }: { where: { companyId: string } }) => { surveyScopes.push(where.companyId); return []; } },
      response: { findMany: async ({ where }: { where: { companyId: string } }) => { responseScopes.push(where.companyId); return []; } },
    } as unknown as PrismaClient;
    await new SurveyService(prisma).list(admin);
    await new ResponseService(prisma).list(admin);
    await new SurveyService(prisma).list(otherCompanyAdmin);
    await new ResponseService(prisma).list(otherCompanyAdmin);
    expect(surveyScopes).toEqual(["company-a", "company-b"]);
    expect(responseScopes).toEqual(["company-a", "company-b"]);
  });
});



