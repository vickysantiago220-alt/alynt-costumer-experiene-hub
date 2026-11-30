import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import type { TenantContext } from "@/lib/tenancy/context";
import { ResponseIdentityService } from "@/lib/services/response-identity-service";

const admin = { userId: "u1", companyId: "company-a", companySlug: "evolutionsoft", companyName: "EvolutionSoft", role: "ADMIN", membershipId: "m1" } as TenantContext;

function setup() {
  const identities: Array<Record<string, unknown>> = [];
  const reconciliations: Array<Record<string, unknown>> = [];
  const responses = new Map<string, { id: string; answers: [] }>();
  const transactionOptions: Array<{ isolationLevel?: string }> = [];
  let transactionQueue: Promise<unknown> = Promise.resolve();
  const createdAnswers = vi.fn(async ({ data }: { data: Array<Record<string, unknown>> }) => data);
  const createdResponse = vi.fn(async ({ data }: { data: { canonicalExternalResponseId: string | null } }) => {
    const response = { id: `response-${responses.size + 1}`, answers: [] as [] };
    if (data.canonicalExternalResponseId) responses.set(data.canonicalExternalResponseId, response);
    return response;
  });
  const tx = {
    surveyForm: {
      findFirst: async ({ where, include }: { where: { companyId: string; id: string }; include: { sources: { where: { id: string } } } }) => {
        if (where.companyId !== "company-a" || where.id !== "form-a") return null;
        const sourceId = include.sources.where.id;
        const sourceType = sourceId === "forms-source" ? "GOOGLE_FORMS" : "GOOGLE_SHEETS";
        return {
          id: "form-a", companyId: "company-a", surveyId: "survey-a", revisionId: "revision-a", cycleId: "cycle-a", status: "ACTIVE",
          cycle: { status: "OPEN", archivedAt: null },
          revision: { questions: [{ id: "question-a", type: "TEXT_SHORT", required: false, minValue: null, maxValue: null, options: null }] },
          sources: [{ id: sourceId, integrationId: sourceType === "GOOGLE_FORMS" ? "forms-integration" : "sheets-integration", sourceType, sourceRole: sourceType === "GOOGLE_FORMS" ? "PRIMARY" : "COMPLEMENTARY", status: "ACTIVE", integration: { status: "ACTIVE", archivedAt: null } }],
        };
      },
    },
    responseSourceIdentity: {
      findFirst: async ({ where }: { where: { formSourceId: string; externalResponseId: string } }) => identities.find((item) => item.formSourceId === where.formSourceId && item.externalResponseId === where.externalResponseId) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => { identities.push(data); return data; },
    },
    responseReconciliation: {
      findFirst: async ({ where }: { where: { formSourceId: string; externalResponseId: string } }) => reconciliations.find((item) => item.formSourceId === where.formSourceId && item.externalResponseId === where.externalResponseId) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => { const item = { id: `reconciliation-${reconciliations.length + 1}`, status: "PENDING", ...data }; reconciliations.push(item); return item; },
    },
    response: {
      findFirst: async ({ where }: { where: { canonicalExternalResponseId: string } }) => responses.get(where.canonicalExternalResponseId) ?? null,
      findUniqueOrThrow: async ({ where }: { where: { id: string } }) => [...responses.values()].find((response) => response.id === where.id) ?? null,
      create: createdResponse,
    },
    responseAnswer: { createMany: createdAnswers },
  };
  const prisma = { $transaction: async (callback: (value: unknown) => unknown, options?: { isolationLevel?: string }) => {
    transactionOptions.push(options ?? {});
    const current = transactionQueue.then(() => callback(tx));
    transactionQueue = current.catch(() => undefined);
    return current;
  } } as unknown as PrismaClient;
  return { service: new ResponseIdentityService(prisma), identities, reconciliations, responses, createdResponse, createdAnswers, transactionOptions };
}

describe("logical response identity (service behavior; PostgreSQL constraints require an integration DB)", () => {
  const payload = (sourceExternalResponseId: string, canonicalExternalResponseId?: string) => ({
    sourceExternalResponseId,
    ...(canonicalExternalResponseId ? { canonicalExternalResponseId } : {}),
    respondentEmail: "same@example.test",
    answers: [{ questionId: "question-a", value: "same answer" }],
  });

  it("keeps Forms first and queues Sheets later without a second response", async () => {
    const state = setup();
    const forms = await state.service.receive(admin, "form-a", "forms-source", payload("forms-id-1", "forms-id-1"));
    expect(forms.status).toBe("CREATED");
    expect(state.createdResponse).toHaveBeenCalledWith(expect.objectContaining({ select: { id: true }, data: expect.not.objectContaining({ answers: expect.anything() }) }));
    expect(state.createdAnswers).toHaveBeenCalledWith({ data: [expect.objectContaining({ companyId: "company-a", surveyId: "survey-a", revisionId: "revision-a", cycleId: "cycle-a", responseId: "response-1", questionId: "question-a" })] });
    const sheet = await state.service.receive(admin, "form-a", "sheets-source", payload("sheet-row-1"));
    expect(sheet.status).toBe("RECONCILIATION_PENDING");
    expect(state.responses.size).toBe(1);
    expect(state.reconciliations).toHaveLength(1);
  });

  it("keeps Sheets first in quarantine and later accepts the authoritative Forms response", async () => {
    const state = setup();
    const sheet = await state.service.receive(admin, "form-a", "sheets-source", payload("sheet-row-1"));
    const forms = await state.service.receive(admin, "form-a", "forms-source", payload("forms-id-1", "forms-id-1"));
    expect(sheet.status).toBe("RECONCILIATION_PENDING");
    expect(forms.status).toBe("CREATED");
    expect(state.responses.size).toBe(1);
    expect(state.reconciliations).toHaveLength(1);
  });

  it("lets independent Forms events through despite a promoted Sheets row without canonical identity", async () => {
    const state = setup();
    state.reconciliations.push({ id: "old-promoted-sheet", formId: "form-a", formSourceId: "sheets-source", externalResponseId: "sheet-row-old", status: "PROMOTED", responseId: "sheet-response-without-canonical" });
    const first = await state.service.receive(admin, "form-a", "forms-source", payload("forms-id-1", "forms-id-1"));
    const second = await state.service.receive(admin, "form-a", "forms-source", payload("forms-id-2", "forms-id-2"));
    expect(first.status).toBe("CREATED");
    expect(second.status).toBe("CREATED");
    expect(state.responses.size).toBe(2);
  });

  it("keeps multiple Sheets events pending independently and idempotently", async () => {
    const state = setup();
    const firstInput = payload("sheet-row-1");
    const secondInput = payload("sheet-row-2");
    const first = await state.service.receive(admin, "form-a", "sheets-source", firstInput);
    const replay = await state.service.receive(admin, "form-a", "sheets-source", firstInput);
    const second = await state.service.receive(admin, "form-a", "sheets-source", secondInput);
    expect(first.status).toBe("RECONCILIATION_PENDING");
    expect(replay).toMatchObject({ status: "RECONCILIATION_PENDING", duplicate: true });
    expect(second.status).toBe("RECONCILIATION_PENDING");
    expect(state.reconciliations).toHaveLength(2);
  });

  it("makes same-source retries idempotent and does not merge distinct response IDs", async () => {
    const state = setup();
    await state.service.receive(admin, "form-a", "forms-source", payload("forms-id-1", "forms-id-1"));
    const replay = await state.service.receive(admin, "form-a", "forms-source", payload("forms-id-1", "forms-id-1"));
    await state.service.receive(admin, "form-a", "forms-source", payload("forms-id-2", "forms-id-2"));
    expect(replay.status).toBe("DUPLICATE");
    expect(state.createdResponse).toHaveBeenCalledTimes(2);
    expect(state.responses.size).toBe(2);
  });

  it("serializes concurrent retries and uses serializable transaction isolation", async () => {
    const state = setup();
    const results = await Promise.all([
      state.service.receive(admin, "form-a", "forms-source", payload("forms-id-1", "forms-id-1")),
      state.service.receive(admin, "form-a", "forms-source", payload("forms-id-1", "forms-id-1")),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual(["CREATED", "DUPLICATE"]);
    expect(state.createdResponse).toHaveBeenCalledTimes(1);
    expect(state.transactionOptions).toHaveLength(2);
    expect(state.transactionOptions.every((option) => option.isolationLevel === "Serializable")).toBe(true);
  });

  it("keeps ambiguous Sheets responses pending for operator reconciliation", async () => {
    const state = setup();
    const result = await state.service.receive(admin, "form-a", "sheets-source", payload("sheet-row-1"));
    expect(result.status).toBe("RECONCILIATION_PENDING");
    expect(state.createdResponse).not.toHaveBeenCalled();
    expect(state.identities).toHaveLength(0);
  });

  it("rejects a form from another tenant before touching response identity", async () => {
    const state = setup();
    await expect(state.service.receive({ ...admin, companyId: "company-b" }, "form-a", "forms-source", payload("id", "id"))).rejects.toThrow("Form source not found");
    expect(state.createdResponse).not.toHaveBeenCalled();
  });

  it("reconciles one selected Sheets row to a response in the same form", async () => {
    const pending = {
      id: "reconciliation-1", companyId: "company-a", formId: "form-a", formSourceId: "sheets-source", externalResponseId: "sheet-row-1", status: "PENDING",
      payload: { answers: [{ questionId: "question-a", value: "same answer" }], respondentEmail: "same@example.test" },
      formSource: { id: "sheets-source", integrationId: "sheets-integration", sourceType: "GOOGLE_SHEETS", sourceRole: "COMPLEMENTARY", integration: { status: "ACTIVE", archivedAt: null } },
      form: { id: "form-a", companyId: "company-a", surveyId: "survey-a", revisionId: "revision-a", cycleId: "cycle-a", cycle: { status: "OPEN", archivedAt: null }, revision: { questions: [{ id: "question-a", type: "TEXT_SHORT", required: false, minValue: null, maxValue: null, options: null }] } },
    };
    const targetResponse = { id: "forms-response-row", companyId: "company-a", formId: "form-a", canonicalExternalResponseId: "forms-id-1", answers: [] };
    const identityCreate = vi.fn(async ({ data }: { data: Record<string, unknown> }) => data);
    const reconciliationUpdate = vi.fn(async ({ data }: { data: Record<string, unknown> }) => Object.assign(pending, data));
    const tx = {
      responseReconciliation: {
        findFirst: async () => pending,
        update: reconciliationUpdate,
      },
      response: { findFirst: async () => targetResponse },
      responseSourceIdentity: { create: identityCreate },
    };
    const prisma = { $transaction: async (callback: (value: unknown) => unknown, options: unknown) => { expect(options).toMatchObject({ isolationLevel: "Serializable" }); return callback(tx); } } as unknown as PrismaClient;
    const result = await new ResponseIdentityService(prisma).resolve(admin, pending.id, pending.formId, { action: "match", responseId: targetResponse.id });
    expect(result).toMatchObject({ status: "MATCHED", responseId: targetResponse.id });
    expect(identityCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ formSourceId: "sheets-source", externalResponseId: "sheet-row-1", responseId: targetResponse.id }) });
  });

  it("does not promote a complementary Sheets row without an authoritative Forms response", async () => {
    const tx = {
      responseReconciliation: { findFirst: async () => ({ id: "recon-sheet", status: "PENDING", formSource: { sourceType: "GOOGLE_SHEETS" } }) },
    };
    const prisma = { $transaction: async (callback: (value: unknown) => unknown) => callback(tx) } as unknown as PrismaClient;
    await expect(new ResponseIdentityService(prisma).resolve(admin, "recon-sheet", "form-a", { action: "promote" })).rejects.toThrow("must match an official Forms response");
  });
});
