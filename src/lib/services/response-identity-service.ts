import { createHash } from "node:crypto";
import { IntegrationProvider, Prisma, PrismaClient, type QuestionType } from "@prisma/client";
import type { TenantContext } from "@/lib/tenancy/context";
import { requirePermission } from "@/lib/permissions/policy";
import { ServiceConflictError, ServiceNotFoundError } from "@/lib/services/errors";
import { responseSubmissionSchema } from "@/lib/validations/responses";
import { importedResponseSchema, responseReconciliationResolutionSchema } from "@/lib/validations/survey-forms";

type ImportInput = ReturnType<typeof importedResponseSchema.parse>;

function sourceIngestionKey(formSourceId: string, sourceExternalResponseId: string) {
  const digest = createHash("sha256").update(`${formSourceId}\0${sourceExternalResponseId}`).digest("hex");
  return `source:${digest}`;
}

function normalizedPayload(input: ImportInput): Prisma.InputJsonValue {
  return {
    ...(input.respondentEmail ? { respondentEmail: input.respondentEmail } : {}),
    ...(input.submittedAt ? { submittedAt: input.submittedAt.toISOString() } : {}),
    answers: input.answers.map((answer) => ({ questionId: answer.questionId, value: answer.value as Prisma.InputJsonValue })),
  };
}

function submissionFor(form: {
  companyId: string; surveyId: string; revisionId: string; cycleId: string;
  revision: { questions: Array<{ id: string; type: QuestionType; required: boolean; minValue: unknown; maxValue: unknown; options: unknown }> };
}, source: { id: string; integrationId: string }, input: ImportInput) {
  const schema = responseSubmissionSchema({
    companyId: form.companyId,
    surveyId: form.surveyId,
    revisionId: form.revisionId,
    cycleId: form.cycleId,
    questions: form.revision.questions.map((question) => ({
      id: question.id,
      type: question.type,
      required: question.required,
      minValue: question.minValue == null ? null : Number(question.minValue),
      maxValue: question.maxValue == null ? null : Number(question.maxValue),
      options: question.options,
    })),
  });
  return schema.parse({
    cycleId: form.cycleId,
    integrationId: source.integrationId,
    ingestionKey: sourceIngestionKey(source.id, input.sourceExternalResponseId),
    externalResponseId: input.sourceExternalResponseId,
    respondentEmail: input.respondentEmail,
    submittedAt: input.submittedAt,
    answers: input.answers,
  });
}

function answerCreates(
  companyId: string,
  scope: { surveyId: string; revisionId: string; cycleId: string },
  answers: Array<{ questionId: string; value: unknown }>,
): Array<Omit<Prisma.ResponseAnswerCreateManyInput, "responseId">> {
  return answers.map((answer) => ({
    companyId,
    surveyId: scope.surveyId,
    revisionId: scope.revisionId,
    cycleId: scope.cycleId,
    questionId: answer.questionId,
    value: answer.value as Prisma.InputJsonValue,
  }));
}

async function createResponseWithAnswers(
  tx: Prisma.TransactionClient,
  data: Prisma.ResponseUncheckedCreateInput,
  answers: Array<Omit<Prisma.ResponseAnswerCreateManyInput, "responseId">>,
) {
  const response = await tx.response.create({ data, select: { id: true } });
  await tx.responseAnswer.createMany({ data: answers.map((answer) => ({ ...answer, responseId: response.id })) });
  return tx.response.findUniqueOrThrow({ where: { id: response.id }, include: { answers: true } });
}

export class ResponseIdentityService {
  constructor(private readonly prisma: PrismaClient) {}

  async receive(context: TenantContext, formId: string, formSourceId: string, input: unknown) {
    requirePermission(context.role, "integrations:manage");
    const data = importedResponseSchema.parse(input);

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
      return await this.prisma.$transaction(async (tx) => {
          const form = await tx.surveyForm.findFirst({
            where: { id: formId, companyId: context.companyId, status: { not: "ARCHIVED" } },
            include: {
              cycle: { select: { status: true, archivedAt: true } },
              revision: { include: { questions: { orderBy: { position: "asc" } } } },
              sources: { where: { id: formSourceId, companyId: context.companyId }, include: { integration: true } },
            },
          });
          const source = form?.sources[0];
          if (!form || !source) throw new ServiceNotFoundError("Form source");
          const cycleId = form.cycleId;
          if (!cycleId || !form.cycle || form.cycle.archivedAt || form.cycle.status !== "OPEN") {
            throw new ServiceConflictError("Fontes de integração só podem registrar respostas em ciclos abertos.");
          }
          if (source.status !== "ACTIVE" || source.integration.status !== "ACTIVE" || source.integration.archivedAt) {
            throw new ServiceConflictError("A fonte não está ativa; nenhuma conexão Google foi simulada.");
          }

          const isForms = source.sourceType === IntegrationProvider.GOOGLE_FORMS && source.sourceRole === "PRIMARY";
          const isSheets = source.sourceType === IntegrationProvider.GOOGLE_SHEETS && source.sourceRole === "COMPLEMENTARY";
          if (!isForms && !isSheets) throw new ServiceConflictError("Tipo e função da fonte são incompatíveis.");
          if (isForms && data.canonicalExternalResponseId !== data.sourceExternalResponseId) {
            throw new ServiceConflictError("A fonte principal exige o responseId oficial do Google Forms como identificador canônico.");
          }
          if (isSheets && data.canonicalExternalResponseId) {
            throw new ServiceConflictError("Sheets não pode declarar um responseId canônico do Forms sem reconciliação explícita.");
          }

          const cycleForm = { ...form, cycleId };
          const parsed = submissionFor(cycleForm, source, data);
          const previousIdentity = await tx.responseSourceIdentity.findFirst({
            where: { formSourceId: source.id, externalResponseId: data.sourceExternalResponseId },
            include: { response: { include: { answers: true } } },
          });
          if (previousIdentity) return { status: "DUPLICATE" as const, response: previousIdentity.response };

          const previousReconciliation = await tx.responseReconciliation.findFirst({
            where: { formSourceId: source.id, externalResponseId: data.sourceExternalResponseId },
          });
          if (previousReconciliation) return { status: "RECONCILIATION_PENDING" as const, reconciliation: previousReconciliation, duplicate: true };

          if (isSheets) {
            const reconciliation = await tx.responseReconciliation.create({
              data: {
                companyId: context.companyId,
                formId: form.id,
                formSourceId: source.id,
                externalResponseId: data.sourceExternalResponseId,
                payload: normalizedPayload(data),
              },
            });
            return { status: "RECONCILIATION_PENDING" as const, reconciliation, duplicate: false };
          }

          const canonicalExternalResponseId = data.canonicalExternalResponseId!;
          const existingCanonical = await tx.response.findFirst({
            where: { companyId: context.companyId, formId: form.id, canonicalExternalResponseId },
            include: { answers: true },
          });
          if (existingCanonical) {
            const identity = await tx.responseSourceIdentity.create({
              data: { companyId: context.companyId, formId: form.id, formSourceId: source.id, responseId: existingCanonical.id, externalResponseId: data.sourceExternalResponseId },
            });
            return { status: "DUPLICATE" as const, response: existingCanonical, identity };
          }

          // Each authoritative Forms response is processed by its own responseId.
          // A Sheets row has no guaranteed matching key, so its state cannot gate
          // unrelated Forms events; any uncertain Sheets row remains individually queued.
          const response = await createResponseWithAnswers(tx, {
            companyId: context.companyId,
            surveyId: form.surveyId,
            revisionId: form.revisionId,
            cycleId,
            integrationId: source.integrationId,
            formId: form.id,
            formSourceId: source.id,
            canonicalExternalResponseId,
            externalResponseId: data.sourceExternalResponseId,
            ingestionKey: parsed.ingestionKey,
            respondentEmail: parsed.respondentEmail,
            submittedAt: parsed.submittedAt,
          },
            answerCreates(context.companyId, cycleForm, parsed.answers),
          );
          await tx.responseSourceIdentity.create({
            data: { companyId: context.companyId, formId: form.id, formSourceId: source.id, responseId: response.id, externalResponseId: data.sourceExternalResponseId },
          });
          return { status: "CREATED" as const, response, duplicate: false };
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034" && attempt < 2) continue;
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
          const [identity, reconciliation, response] = await Promise.all([
            this.prisma.responseSourceIdentity.findFirst({ where: { formSourceId, externalResponseId: data.sourceExternalResponseId }, include: { response: { include: { answers: true } } } }),
            this.prisma.responseReconciliation.findFirst({ where: { formSourceId, externalResponseId: data.sourceExternalResponseId } }),
            data.canonicalExternalResponseId
              ? this.prisma.response.findFirst({ where: { companyId: context.companyId, formId, canonicalExternalResponseId: data.canonicalExternalResponseId }, include: { answers: true } })
              : Promise.resolve(null),
          ]);
          if (identity) return { status: "DUPLICATE" as const, response: identity.response };
          if (reconciliation) return { status: "RECONCILIATION_PENDING" as const, reconciliation, duplicate: true };
          if (response) return { status: "DUPLICATE" as const, response };
        }
        throw error;
      }
    }
    throw new ServiceConflictError("Concorrência ao registrar a resposta; reprocesse o mesmo identificador de origem.");
  }

  async listPending(context: TenantContext, formId: string) {
    requirePermission(context.role, "integrations:manage");
    const form = await this.prisma.surveyForm.findFirst({ where: { id: formId, companyId: context.companyId }, select: { id: true } });
    if (!form) throw new ServiceNotFoundError("Survey form");
    return this.prisma.responseReconciliation.findMany({
      where: { formId, companyId: context.companyId, status: "PENDING" },
      include: { formSource: { select: { id: true, sourceType: true, sourceRole: true, externalResourceId: true } } },
      orderBy: { createdAt: "asc" },
    });
  }

  async resolve(context: TenantContext, reconciliationId: string, formId: string, input: unknown) {
    requirePermission(context.role, "integrations:manage");
    const resolution = responseReconciliationResolutionSchema.parse(input);
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await this.prisma.$transaction(async (tx) => {
        const reconciliation = await tx.responseReconciliation.findFirst({
          where: { id: reconciliationId, formId, companyId: context.companyId },
          include: {
            formSource: { include: { integration: true } },
            form: { include: { cycle: true, revision: { include: { questions: { orderBy: { position: "asc" } } } } } },
          },
        });
        if (!reconciliation) throw new ServiceNotFoundError("Response reconciliation");
        if (resolution.action === "promote" && reconciliation.formSource.sourceType === IntegrationProvider.GOOGLE_SHEETS) {
          throw new ServiceConflictError("A complementary Sheets event must match an official Forms response; otherwise keep it in reconciliation.");
        }
        const cycleId = reconciliation.form.cycleId;
        if (!cycleId || !reconciliation.form.cycle) {
          throw new ServiceConflictError("A reconciliação exige um formulário vinculado a um ciclo.");
        }
        if (reconciliation.status === "MATCHED" || reconciliation.status === "PROMOTED") {
          if (resolution.action === "match" && reconciliation.responseId === resolution.responseId) return reconciliation;
          if (resolution.action === "promote" && reconciliation.status === "PROMOTED") return reconciliation;
          throw new ServiceConflictError("Esta reconciliação já foi resolvida de outra forma.");
        }
        if (reconciliation.status !== "PENDING") throw new ServiceConflictError("A reconciliação não está pendente.");

        const saved = reconciliation.payload as { respondentEmail?: string; submittedAt?: string; answers?: Array<{ questionId: string; value: unknown }> };
        const imported = importedResponseSchema.parse({
          sourceExternalResponseId: reconciliation.externalResponseId,
          ...(reconciliation.formSource.sourceType === IntegrationProvider.GOOGLE_FORMS
            ? { canonicalExternalResponseId: reconciliation.externalResponseId }
            : {}),
          ...(saved.respondentEmail ? { respondentEmail: saved.respondentEmail } : {}),
          ...(saved.submittedAt ? { submittedAt: saved.submittedAt } : {}),
          answers: saved.answers,
        });
        const cycleForm = { ...reconciliation.form, cycleId };
        const parsed = submissionFor(cycleForm, reconciliation.formSource, imported);

        if (resolution.action === "match") {
          const target = await tx.response.findFirst({
            where: { id: resolution.responseId, companyId: context.companyId, formId: reconciliation.formId },
            include: { answers: true },
          });
          if (!target) throw new ServiceNotFoundError("Response in this logical form");
          const formsResponseId = reconciliation.formSource.sourceType === IntegrationProvider.GOOGLE_FORMS
            ? reconciliation.externalResponseId
            : undefined;
          if (formsResponseId && target.canonicalExternalResponseId && target.canonicalExternalResponseId !== formsResponseId) {
            throw new ServiceConflictError("A resposta já possui outro identificador canônico do Google Forms.");
          }
          const response = formsResponseId && !target.canonicalExternalResponseId
            ? await tx.response.update({ where: { id: target.id }, data: { canonicalExternalResponseId: formsResponseId }, include: { answers: true } })
            : target;
          await tx.responseSourceIdentity.create({
            data: { companyId: context.companyId, formId: reconciliation.formId, formSourceId: reconciliation.formSourceId, responseId: response.id, externalResponseId: reconciliation.externalResponseId },
          });
          return tx.responseReconciliation.update({ where: { id: reconciliation.id }, data: { status: "MATCHED", responseId: response.id } });
        }

        const response = await createResponseWithAnswers(tx, {
          companyId: context.companyId,
          surveyId: reconciliation.form.surveyId,
          revisionId: reconciliation.form.revisionId,
          cycleId,
          integrationId: reconciliation.formSource.integrationId,
          formId: reconciliation.formId,
          formSourceId: reconciliation.formSourceId,
          canonicalExternalResponseId: reconciliation.formSource.sourceType === IntegrationProvider.GOOGLE_FORMS ? reconciliation.externalResponseId : null,
          externalResponseId: reconciliation.externalResponseId,
          ingestionKey: parsed.ingestionKey,
          respondentEmail: parsed.respondentEmail,
          submittedAt: parsed.submittedAt,
        },
          answerCreates(context.companyId, cycleForm, parsed.answers),
        );
        await tx.responseSourceIdentity.create({
          data: { companyId: context.companyId, formId: reconciliation.formId, formSourceId: reconciliation.formSourceId, responseId: response.id, externalResponseId: reconciliation.externalResponseId },
        });
        return tx.responseReconciliation.update({ where: { id: reconciliation.id }, data: { status: "PROMOTED", responseId: response.id } });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2002" || error.code === "P2034")) {
        const current = await this.prisma.responseReconciliation.findFirst({
          where: { id: reconciliationId, formId, companyId: context.companyId },
        });
        const sameResolution = current && (
          (resolution.action === "match" && current.status === "MATCHED" && current.responseId === resolution.responseId) ||
          (resolution.action === "promote" && current.status === "PROMOTED")
        );
        if (sameResolution) return current;
        if (error.code === "P2034" && attempt < 2) continue;
        if (error.code === "P2034") throw new ServiceConflictError("Concurrent reconciliation conflict; retry this operation.");
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ServiceConflictError("A identidade de origem ou resposta canônica já foi registrada.");
      }
      throw error;
    }
    }
    throw new ServiceConflictError("Concurrent reconciliation conflict; retry this operation.");
  }
}
