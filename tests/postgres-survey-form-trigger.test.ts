import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient, Prisma } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { randomUUID } from "node:crypto";
import { ResponseIdentityService } from "@/lib/services/response-identity-service";
import type { TenantContext } from "@/lib/tenancy/context";

// This suite only connects to a disposable localhost database with an explicit test prefix.
// It is skipped unless CXHUB_TEST_DATABASE_URL is deliberately configured by the operator.
const testUrl = process.env.CXHUB_TEST_DATABASE_URL;
let isolated = false;
if (testUrl) {
  let parsed: URL;
  try {
    parsed = new URL(testUrl);
  } catch {
    throw new Error("PostgreSQL integration tests require a valid isolated test URL.");
  }
  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  const localHost = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(parsed.hostname);
  isolated = localHost && databaseName.startsWith("cxhub_test_");
  if (!isolated) throw new Error("PostgreSQL integration tests require a localhost database named cxhub_test_*.");
}

const pgDescribe = isolated ? describe : describe.skip;
const prisma = isolated && testUrl
  ? new PrismaClient({ adapter: new PrismaPg({ connectionString: testUrl, max: 5, connectionTimeoutMillis: 5000 }) })
  : null;

type Fixture = {
  companyId: string;
  surveyId: string;
  revisionId: string;
  formAId: string;
  formBId: string;
  primaryAId: string;
  complementAId: string;
  formsBIntegrationId: string;
  sheetsBIntegrationId: string;
  formsASourceId: string;
  sheetsASourceId: string;
  questionId: string;
};

let fixture: Fixture;
const db = () => {
  if (!prisma) throw new Error("No isolated PostgreSQL test database configured.");
  return prisma;
};

pgDescribe("survey response PostgreSQL invariants", () => {
  beforeAll(async () => {
    const result = await db().$queryRaw<Array<{ database_name: string; trigger_present: boolean }>>`
      SELECT current_database() AS database_name,
        EXISTS (
          SELECT 1 FROM pg_trigger
          WHERE tgname = 'SurveyFormSource_complement_requires_primary'
            AND NOT tgisinternal
        ) AS trigger_present
    `;
    expect(result[0]?.database_name.startsWith("cxhub_test_")).toBe(true);
    expect(result[0]?.trigger_present).toBe(true);
  });

  beforeEach(async () => {
    const client = db();
    const suffix = randomUUID().replaceAll("-", "");
    const company = await client.company.create({ data: { name: "Isolated trigger test", slug: `cxhub-test-${suffix}` } });
    const survey = await client.survey.create({ data: { companyId: company.id, name: "Trigger test" } });
    const revision = await client.surveyRevision.create({
      data: { companyId: company.id, surveyId: survey.id, version: 1, type: "CUSTOM", status: "PUBLISHED", title: "Trigger test", snapshot: { questions: [] }, publishedAt: new Date() },
    });
    const cycleA = await client.surveyCycle.create({ data: { companyId: company.id, surveyId: survey.id, revisionId: revision.id, year: 2026, name: "A", status: "OPEN" } });
    const cycleB = await client.surveyCycle.create({ data: { companyId: company.id, surveyId: survey.id, revisionId: revision.id, year: 2026, name: "B", status: "OPEN" } });
    const question = await client.question.create({ data: { companyId: company.id, surveyId: survey.id, revisionId: revision.id, text: "Question", type: "TEXT_SHORT", position: 1 } });
    const formA = await client.surveyForm.create({ data: { companyId: company.id, surveyId: survey.id, revisionId: revision.id, cycleId: cycleA.id, name: "A" } });
    const formB = await client.surveyForm.create({ data: { companyId: company.id, surveyId: survey.id, revisionId: revision.id, cycleId: cycleB.id, name: "B" } });
    const formsA = await client.integration.create({ data: { companyId: company.id, provider: "GOOGLE_FORMS", name: "Forms A", externalFormId: `forms-a-${suffix}`, status: "ACTIVE" } });
    const sheetsA = await client.integration.create({ data: { companyId: company.id, provider: "GOOGLE_SHEETS", name: "Sheets A", externalFormId: `sheets-a-${suffix}`, status: "ACTIVE" } });
    const formsB = await client.integration.create({ data: { companyId: company.id, provider: "GOOGLE_FORMS", name: "Forms B", externalFormId: `forms-b-${suffix}`, status: "ACTIVE" } });
    const sheetsB = await client.integration.create({ data: { companyId: company.id, provider: "GOOGLE_SHEETS", name: "Sheets B", externalFormId: `sheets-b-${suffix}`, status: "ACTIVE" } });
    const primaryA = await client.surveyFormSource.create({ data: { companyId: company.id, formId: formA.id, integrationId: formsA.id, sourceType: "GOOGLE_FORMS", sourceRole: "PRIMARY", externalResourceId: `forms-a-${suffix}`, status: "ACTIVE" } });
    const complementA = await client.surveyFormSource.create({ data: { companyId: company.id, formId: formA.id, integrationId: sheetsA.id, sourceType: "GOOGLE_SHEETS", sourceRole: "COMPLEMENTARY", externalResourceId: `sheets-a-${suffix}`, status: "ACTIVE" } });
    await client.surveyCycleIntegration.createMany({ data: [
      { companyId: company.id, cycleId: cycleA.id, surveyId: survey.id, revisionId: revision.id, integrationId: formsA.id },
      { companyId: company.id, cycleId: cycleA.id, surveyId: survey.id, revisionId: revision.id, integrationId: sheetsA.id },
    ] });
    fixture = { companyId: company.id, surveyId: survey.id, revisionId: revision.id, formAId: formA.id, formBId: formB.id, primaryAId: primaryA.id, complementAId: complementA.id, formsBIntegrationId: formsB.id, sheetsBIntegrationId: sheetsB.id, formsASourceId: primaryA.id, sheetsASourceId: complementA.id, questionId: question.id };
  });

  afterEach(async () => {
    if (!fixture) return;
    const client = db();
    await client.responseReconciliation.deleteMany({ where: { companyId: fixture.companyId } });
    await client.responseSourceIdentity.deleteMany({ where: { companyId: fixture.companyId } });
    await client.actionPlanEvidence.deleteMany({ where: { companyId: fixture.companyId } });
    await client.actionPlan.deleteMany({ where: { companyId: fixture.companyId } });
    await client.responseAnswer.deleteMany({ where: { companyId: fixture.companyId } });
    await client.response.deleteMany({ where: { companyId: fixture.companyId } });
    await client.surveyFormSource.deleteMany({ where: { companyId: fixture.companyId } });
    await client.surveyCycleIntegration.deleteMany({ where: { companyId: fixture.companyId } });
    await client.surveyForm.deleteMany({ where: { companyId: fixture.companyId } });
    await client.surveyCycle.deleteMany({ where: { companyId: fixture.companyId } });
    await client.question.deleteMany({ where: { companyId: fixture.companyId } });
    await client.integration.deleteMany({ where: { companyId: fixture.companyId } });
    await client.surveyRevision.deleteMany({ where: { companyId: fixture.companyId } });
    await client.survey.deleteMany({ where: { companyId: fixture.companyId } });
    await client.company.delete({ where: { id: fixture.companyId } });
  });

  afterAll(async () => { await prisma?.$disconnect(); });

  it("rejects moving a primary when the old form would retain an orphan complement", async () => {
    await expect(db().$transaction(async (tx) => {
      await tx.surveyFormSource.update({ where: { id: fixture.primaryAId }, data: { formId: fixture.formBId } });
    })).rejects.toBeDefined();
    await expect(db().surveyFormSource.findUnique({ where: { id: fixture.primaryAId } })).resolves.toMatchObject({ formId: fixture.formAId });
  });

  it("allows moving a complement when both old and new forms remain valid", async () => {
    await db().surveyFormSource.create({ data: { companyId: fixture.companyId, formId: fixture.formBId, integrationId: fixture.formsBIntegrationId, sourceType: "GOOGLE_FORMS", sourceRole: "PRIMARY", externalResourceId: `forms-b-${fixture.formBId}` } });
    await db().surveyFormSource.update({ where: { id: fixture.complementAId }, data: { formId: fixture.formBId } });
    await expect(db().surveyFormSource.findUnique({ where: { id: fixture.complementAId } })).resolves.toMatchObject({ formId: fixture.formBId });
  });

  it("allows a safe source update and deleting a complement", async () => {
    await db().surveyFormSource.update({ where: { id: fixture.complementAId }, data: { configuration: { note: "test-only" } } });
    await db().surveyFormSource.delete({ where: { id: fixture.complementAId } });
    await expect(db().surveyFormSource.findUnique({ where: { id: fixture.complementAId } })).resolves.toBeNull();
  });

  it("rejects deleting the primary while its complementary source remains", async () => {
    await expect(db().$transaction(async (tx) => {
      await tx.surveyFormSource.delete({ where: { id: fixture.primaryAId } });
    })).rejects.toBeDefined();
    await expect(db().surveyFormSource.findUnique({ where: { id: fixture.primaryAId } })).resolves.toBeDefined();
  });

  it("enforces provider-role and one-form-per-cycle constraints", async () => {
    await expect(db().surveyFormSource.create({ data: { companyId: fixture.companyId, formId: fixture.formAId, integrationId: fixture.sheetsBIntegrationId, sourceType: "GOOGLE_SHEETS", sourceRole: "PRIMARY", externalResourceId: "invalid-role" } })).rejects.toBeDefined();
    await expect(db().surveyForm.create({ data: { companyId: fixture.companyId, surveyId: fixture.surveyId, revisionId: fixture.revisionId, cycleId: (await db().surveyForm.findUniqueOrThrow({ where: { id: fixture.formAId }, select: { cycleId: true } })).cycleId, name: "Duplicate form" } })).rejects.toBeDefined();
  });

  it("preserves cycle scope while allowing direct responses and their dependent records", async () => {
    const client = db();
    const suffix = randomUUID().replaceAll("-", "");
    const directForm = await client.surveyForm.create({
      data: { companyId: fixture.companyId, surveyId: fixture.surveyId, revisionId: fixture.revisionId, name: "Direct form" },
    });
    const directResponse = await client.response.create({
      data: {
        companyId: fixture.companyId,
        surveyId: fixture.surveyId,
        revisionId: fixture.revisionId,
        formId: directForm.id,
        publicSubmissionKey: `direct-submission-${suffix}`,
        ingestionKey: `direct-response-${suffix}`,
      },
    });
    expect(directResponse).toMatchObject({ cycleId: null, hasCycle: false });

    const directAnswer = await client.responseAnswer.create({
      data: {
        companyId: fixture.companyId,
        surveyId: fixture.surveyId,
        revisionId: fixture.revisionId,
        responseId: directResponse.id,
        questionId: fixture.questionId,
        value: "Direct answer",
      },
    });
    expect(directAnswer).toMatchObject({ cycleId: null, hasCycle: false });

    const directPlan = await client.actionPlan.create({
      data: {
        companyId: fixture.companyId,
        responseId: directResponse.id,
        responseSurveyId: fixture.surveyId,
        responseRevisionId: fixture.revisionId,
        title: "Direct response plan",
      },
    });
    expect(directPlan).toMatchObject({ responseCycleId: null, hasCycle: false });

    const directEvidence = await client.actionPlanEvidence.create({
      data: {
        companyId: fixture.companyId,
        actionPlanId: directPlan.id,
        responseId: directResponse.id,
        responseSurveyId: fixture.surveyId,
        responseRevisionId: fixture.revisionId,
        responseAnswerId: directAnswer.id,
      },
    });
    expect(directEvidence).toMatchObject({ responseCycleId: null, hasCycle: false });

    await expect(client.response.create({
      data: {
        companyId: fixture.companyId,
        surveyId: fixture.surveyId,
        revisionId: fixture.revisionId,
        formId: fixture.formAId,
        publicSubmissionKey: `missing-cycle-submission-${suffix}`,
        ingestionKey: `missing-cycle-${suffix}`,
      },
    })).rejects.toBeDefined();

    const cycle = await client.surveyForm.findUniqueOrThrow({
      where: { id: fixture.formAId },
      select: { cycleId: true },
    });
    const cycleResponse = await client.response.create({
      data: {
        companyId: fixture.companyId,
        surveyId: fixture.surveyId,
        revisionId: fixture.revisionId,
        formId: fixture.formAId,
        cycleId: cycle.cycleId!,
        publicSubmissionKey: `cycle-submission-${suffix}`,
        ingestionKey: `cycle-response-${suffix}`,
      },
    });
    expect(cycleResponse.hasCycle).toBe(true);

    await expect(client.responseAnswer.create({
      data: {
        companyId: fixture.companyId,
        surveyId: fixture.surveyId,
        revisionId: fixture.revisionId,
        responseId: cycleResponse.id,
        questionId: fixture.questionId,
        value: "Mismatched cycle answer",
      },
    })).rejects.toBeDefined();

    await expect(client.actionPlan.create({
      data: {
        companyId: fixture.companyId,
        responseId: cycleResponse.id,
        responseSurveyId: fixture.surveyId,
        responseRevisionId: fixture.revisionId,
        title: "Missing cycle plan",
      },
    })).rejects.toBeDefined();

    await expect(client.actionPlanEvidence.create({
      data: {
        companyId: fixture.companyId,
        actionPlanId: directPlan.id,
        responseId: directResponse.id,
        responseSurveyId: fixture.surveyId,
        responseRevisionId: fixture.revisionId,
        responseCycleId: cycle.cycleId,
        responseAnswerId: directAnswer.id,
      },
    })).rejects.toBeDefined();

    let anotherSurveyId: string | undefined;
    let anotherRevisionId: string | undefined;
    let otherFormId: string | undefined;
    try {
      const anotherSurvey = await client.survey.create({ data: { companyId: fixture.companyId, name: "Other survey" } });
      anotherSurveyId = anotherSurvey.id;
      const anotherRevision = await client.surveyRevision.create({
        data: { companyId: fixture.companyId, surveyId: anotherSurvey.id, version: 1, type: "CUSTOM", status: "PUBLISHED", title: "Other survey", snapshot: { questions: [] }, publishedAt: new Date() },
      });
      anotherRevisionId = anotherRevision.id;
      const otherForm = await client.surveyForm.create({
        data: { companyId: fixture.companyId, surveyId: anotherSurvey.id, revisionId: anotherRevision.id, name: "Other form" },
      });
      otherFormId = otherForm.id;

      await expect(client.response.create({
        data: {
          companyId: fixture.companyId,
          surveyId: anotherSurvey.id,
          revisionId: fixture.revisionId,
          formId: directForm.id,
          publicSubmissionKey: `wrong-survey-submission-${suffix}`,
          ingestionKey: `wrong-survey-${suffix}`,
        },
      })).rejects.toBeDefined();
      await expect(client.response.create({
        data: {
          companyId: fixture.companyId,
          surveyId: fixture.surveyId,
          revisionId: anotherRevision.id,
          formId: directForm.id,
          publicSubmissionKey: `wrong-revision-submission-${suffix}`,
          ingestionKey: `wrong-revision-${suffix}`,
        },
      })).rejects.toBeDefined();
      await expect(client.response.create({
        data: {
          companyId: fixture.companyId,
          surveyId: fixture.surveyId,
          revisionId: fixture.revisionId,
          formId: otherForm.id,
          publicSubmissionKey: `wrong-form-scope-submission-${suffix}`,
          ingestionKey: `wrong-form-scope-${suffix}`,
        },
      })).rejects.toBeDefined();
    } finally {
      if (otherFormId) await client.surveyForm.delete({ where: { id: otherFormId } });
      if (anotherRevisionId) await client.surveyRevision.delete({ where: { id: anotherRevisionId } });
      if (anotherSurveyId) await client.survey.delete({ where: { id: anotherSurveyId } });
    }

    const foreignCompany = await client.company.create({
      data: { name: "Foreign response scope", slug: `cxhub-response-foreign-${suffix}` },
    });
    try {
      const foreignSurvey = await client.survey.create({ data: { companyId: foreignCompany.id, name: "Foreign survey" } });
      const foreignRevision = await client.surveyRevision.create({
        data: { companyId: foreignCompany.id, surveyId: foreignSurvey.id, version: 1, type: "CUSTOM", status: "PUBLISHED", title: "Foreign survey", snapshot: { questions: [] }, publishedAt: new Date() },
      });
      const foreignForm = await client.surveyForm.create({
        data: { companyId: foreignCompany.id, surveyId: foreignSurvey.id, revisionId: foreignRevision.id, name: "Foreign form" },
      });
      await expect(client.response.create({
        data: {
          companyId: fixture.companyId,
          surveyId: fixture.surveyId,
          revisionId: fixture.revisionId,
          formId: foreignForm.id,
          publicSubmissionKey: `foreign-form-submission-${suffix}`,
          ingestionKey: `foreign-form-${suffix}`,
        },
      })).rejects.toBeDefined();
    } finally {
      await client.surveyForm.deleteMany({ where: { companyId: foreignCompany.id } });
      await client.surveyRevision.deleteMany({ where: { companyId: foreignCompany.id } });
      await client.survey.deleteMany({ where: { companyId: foreignCompany.id } });
      await client.company.delete({ where: { id: foreignCompany.id } });
    }
  });

  it("preserves NPS responses and answers through their cycle integration", async () => {
    const client = db();
    const suffix = randomUUID().replaceAll("-", "");
    const revision = await client.surveyRevision.create({
      data: {
        companyId: fixture.companyId,
        surveyId: fixture.surveyId,
        version: 2,
        type: "NPS",
        status: "PUBLISHED",
        title: "NPS cycle test",
        snapshot: { questions: [] },
        publishedAt: new Date(),
      },
    });
    const cycle = await client.surveyCycle.create({
      data: { companyId: fixture.companyId, surveyId: fixture.surveyId, revisionId: revision.id, year: 2026, name: "NPS cycle", status: "OPEN" },
    });
    const question = await client.question.create({
      data: { companyId: fixture.companyId, surveyId: fixture.surveyId, revisionId: revision.id, text: "Recommendation", type: "NPS", position: 1 },
    });
    const integration = await client.integration.create({
      data: { companyId: fixture.companyId, provider: "GOOGLE_FORMS", name: "NPS Forms", externalFormId: `nps-forms-${suffix}`, status: "ACTIVE" },
    });
    await client.surveyCycleIntegration.create({
      data: { companyId: fixture.companyId, cycleId: cycle.id, surveyId: fixture.surveyId, revisionId: revision.id, integrationId: integration.id },
    });

    const response = await client.response.create({
      data: {
        companyId: fixture.companyId,
        surveyId: fixture.surveyId,
        revisionId: revision.id,
        cycleId: cycle.id,
        integrationId: integration.id,
        ingestionKey: `nps-cycle-${suffix}`,
      },
      include: { cycleIntegration: true },
    });
    expect(response).toMatchObject({
      cycleId: cycle.id,
      hasCycle: true,
      integrationId: integration.id,
      cycleIntegration: { cycleId: cycle.id, integrationId: integration.id },
    });

    const answer = await client.responseAnswer.create({
      data: {
        companyId: fixture.companyId,
        surveyId: fixture.surveyId,
        revisionId: revision.id,
        cycleId: cycle.id,
        responseId: response.id,
        questionId: question.id,
        value: 9,
      },
    });
    expect(answer).toMatchObject({ cycleId: cycle.id, hasCycle: true, responseId: response.id, questionId: question.id, value: 9 });
  });

  it("rejects a source whose company differs from its logical form", async () => {
    const client = db();
    const suffix = randomUUID().replaceAll("-", "");
    const foreignCompany = await client.company.create({ data: { name: "Foreign test scope", slug: `cxhub-foreign-${suffix}` } });
    const foreignIntegration = await client.integration.create({ data: { companyId: foreignCompany.id, provider: "GOOGLE_FORMS", name: "Foreign Forms", externalFormId: `foreign-${suffix}` } });
    try {
      await expect(client.surveyFormSource.create({
        data: { companyId: foreignCompany.id, formId: fixture.formAId, integrationId: foreignIntegration.id, sourceType: "GOOGLE_FORMS", sourceRole: "PRIMARY", externalResourceId: `foreign-${suffix}` },
      })).rejects.toBeDefined();
    } finally {
      await client.integration.delete({ where: { id: foreignIntegration.id } });
      await client.company.delete({ where: { id: foreignCompany.id } });
    }
  });

  it("serializes concurrent primary deletion and complementary insertion", async () => {
    const primary = await db().surveyFormSource.create({
      data: { companyId: fixture.companyId, formId: fixture.formBId, integrationId: fixture.formsBIntegrationId, sourceType: "GOOGLE_FORMS", sourceRole: "PRIMARY", externalResourceId: `primary-${fixture.formBId}` },
    });
    let arrivals = 0;
    let release!: () => void;
    const barrier = new Promise<void>((resolve) => { release = resolve; });
    const atBarrier = (operation: "DELETE_PRIMARY" | "INSERT_COMPLEMENT") => db().$transaction(async (tx) => {
      if (operation === "DELETE_PRIMARY") {
        await tx.surveyFormSource.delete({ where: { id: primary.id } });
      } else {
        await tx.surveyFormSource.create({
          data: { companyId: fixture.companyId, formId: fixture.formBId, integrationId: fixture.sheetsBIntegrationId, sourceType: "GOOGLE_SHEETS", sourceRole: "COMPLEMENTARY", externalResourceId: `complement-${fixture.formBId}` },
        });
      }
      arrivals++;
      if (arrivals === 2) release();
      await barrier;
    }, { isolationLevel: "Serializable" as Prisma.TransactionIsolationLevel });
    const results = await Promise.allSettled([atBarrier("DELETE_PRIMARY"), atBarrier("INSERT_COMPLEMENT")]);
    expect(results.some((result) => result.status === "fulfilled")).toBe(true);
    const rows = await db().surveyFormSource.findMany({ where: { formId: fixture.formBId } });
    expect(!rows.some((row) => row.sourceRole === "COMPLEMENTARY") || rows.some((row) => row.sourceRole === "PRIMARY")).toBe(true);
  });

  it("deduplicates concurrent retries and keeps distinct official Forms IDs separate", async () => {
    const context = { userId: "postgres-test-user", companyId: fixture.companyId, companySlug: "cxhub-test", companyName: "Test", role: "ADMIN", membershipId: "test-membership" } as TenantContext;
    const service = new ResponseIdentityService(db());
    const event = (responseId: string) => ({ sourceExternalResponseId: responseId, canonicalExternalResponseId: responseId, respondentEmail: "same@example.test", answers: [{ questionId: fixture.questionId, value: "same answer" }] });
    const sameEvent = await Promise.all([
      service.receive(context, fixture.formAId, fixture.formsASourceId, event("forms-same-id")),
      service.receive(context, fixture.formAId, fixture.formsASourceId, event("forms-same-id")),
    ]);
    expect(sameEvent.some((result) => result.status === "CREATED")).toBe(true);
    expect(sameEvent.some((result) => result.status === "DUPLICATE")).toBe(true);

    await Promise.all([
      service.receive(context, fixture.formAId, fixture.formsASourceId, event("forms-distinct-1")),
      service.receive(context, fixture.formAId, fixture.formsASourceId, event("forms-distinct-2")),
    ]);
    const responses = await db().response.findMany({ where: { companyId: fixture.companyId, formId: fixture.formAId } });
    expect(responses).toHaveLength(3);
    expect(new Set(responses.map((response) => response.canonicalExternalResponseId)).size).toBe(3);
  });

  it("keeps multiple Sheets events pending and matches only the selected row", async () => {
    const context = { userId: "postgres-test-user", companyId: fixture.companyId, companySlug: "cxhub-test", companyName: "Test", role: "ADMIN", membershipId: "test-membership" } as TenantContext;
    const service = new ResponseIdentityService(db());
    const formsEvent = { sourceExternalResponseId: "forms-id-match", canonicalExternalResponseId: "forms-id-match", answers: [{ questionId: fixture.questionId, value: "answer" }] };
    const forms = await service.receive(context, fixture.formAId, fixture.formsASourceId, formsEvent);
    const sheetEvent = (id: string) => ({ sourceExternalResponseId: id, answers: [{ questionId: fixture.questionId, value: "answer" }] });
    const sheetOne = await service.receive(context, fixture.formAId, fixture.sheetsASourceId, sheetEvent("sheet-row-one"));
    const sheetTwo = await service.receive(context, fixture.formAId, fixture.sheetsASourceId, sheetEvent("sheet-row-two"));
    expect(sheetOne.status).toBe("RECONCILIATION_PENDING");
    expect(sheetTwo.status).toBe("RECONCILIATION_PENDING");
    if (forms.status !== "CREATED" || sheetOne.status !== "RECONCILIATION_PENDING" || sheetTwo.status !== "RECONCILIATION_PENDING") throw new Error("Unexpected response state in isolated PostgreSQL test.");
    const queue = await db().responseReconciliation.findMany({ where: { companyId: fixture.companyId, formId: fixture.formAId, status: "PENDING" } });
    expect(queue).toHaveLength(2);
    await service.resolve(context, sheetOne.reconciliation.id, fixture.formAId, { action: "match", responseId: forms.response.id });
    await expect(db().responseReconciliation.findUnique({ where: { id: sheetOne.reconciliation.id } })).resolves.toMatchObject({ status: "MATCHED", responseId: forms.response.id });
    await expect(db().responseReconciliation.findUnique({ where: { id: sheetTwo.reconciliation.id } })).resolves.toMatchObject({ status: "PENDING", responseId: null });
    await expect(db().responseSourceIdentity.count({ where: { companyId: fixture.companyId, responseId: forms.response.id } })).resolves.toBe(2);
  });
});
