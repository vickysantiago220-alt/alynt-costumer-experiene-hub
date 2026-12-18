import { Prisma, PrismaClient } from "@prisma/client";
import type { TenantContext } from "@/lib/tenancy/context";
import { requirePermission } from "@/lib/permissions/policy";
import {
  actionPlanCreateSchema,
  clientCreateSchema,
  solutionCreateSchema,
} from "@/lib/validations/common";
import { responseSubmissionSchema } from "@/lib/validations/responses";
import { cycleCreateSchema, cycleUpdateSchema, surveyDraftSchema } from "@/lib/validations/surveys";
import { ServiceConflictError, ServiceNotFoundError } from "@/lib/services/errors";

class ForbiddenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ForbiddenError";
  }
}

const scoped = (context: TenantContext) => ({ companyId: context.companyId });

function snapshotFor(data: ReturnType<typeof surveyDraftSchema.parse>): Prisma.InputJsonValue {
  const sections = (data.sections ?? []).map((section, index) => ({
    title: section.title,
    description: section.description ?? null,
    position: index + 1,
    questions: section.questions.map((question, questionIndex) => ({
      ...questionSnapshot(question),
      position: questionIndex + 1,
    })),
  }));
  const questions = data.sections?.length
    ? sections.flatMap((section) => section.questions)
    : data.questions.map((question, index) => ({ ...questionSnapshot(question), position: index + 1 }));

  return {
    type: data.type,
    targetAudience: data.targetAudience,
    title: data.name,
    description: data.description ?? null,
    sections,
    questions,
  };
}

function questionSnapshot(question: ReturnType<typeof surveyDraftSchema.parse>["questions"][number]) {
  return {
    text: question.text,
    type: question.type,
    audience: question.audience,
    required: question.required,
    instructions: question.instructions ?? null,
    minValue: question.minValue ?? null,
    maxValue: question.maxValue ?? null,
    minSelections: question.minSelections ?? null,
    maxSelections: question.maxSelections ?? null,
    options: question.options ?? null,
    settings: question.settings ?? null,
  };
}

function questionRow(
  companyId: string,
  surveyId: string,
  revisionId: string,
  question: ReturnType<typeof surveyDraftSchema.parse>["questions"][number],
  position: number,
  sectionId: string | null,
): Prisma.QuestionCreateManyInput {
  return {
    companyId,
    surveyId,
    revisionId,
    sectionId,
    text: question.text,
    type: question.type,
    audience: question.audience,
    required: question.required,
    instructions: question.instructions ?? null,
    position,
    minValue: question.type === "NPS" ? 0 : question.minValue ?? (question.type === "CSAT" || question.type === "CES" ? 1 : null),
    maxValue: question.type === "NPS" ? 10 : question.maxValue ?? (question.type === "CSAT" || question.type === "CES" ? 5 : null),
    minSelections: question.minSelections ?? null,
    maxSelections: question.maxSelections ?? null,
    options: question.options ? question.options as Prisma.InputJsonArray : Prisma.DbNull,
    settings: question.settings ? question.settings as Prisma.InputJsonValue : Prisma.DbNull,
  };
}

async function persistDraftStructure(
  tx: Prisma.TransactionClient,
  companyId: string,
  surveyId: string,
  revisionId: string,
  data: ReturnType<typeof surveyDraftSchema.parse>,
) {
  const rows: Prisma.QuestionCreateManyInput[] = [];
  let position = 0;
  for (const [sectionIndex, section] of (data.sections ?? []).entries()) {
    const savedSection = await tx.surveySection.create({
      data: {
        companyId,
        surveyId,
        revisionId,
        title: section.title,
        description: section.description ?? null,
        position: sectionIndex + 1,
      },
      select: { id: true },
    });
    for (const question of section.questions) {
      position += 1;
      rows.push(questionRow(companyId, surveyId, revisionId, question, position, savedSection.id));
    }
  }
  if (!data.sections?.length) {
    for (const question of data.questions) {
      position += 1;
      rows.push(questionRow(companyId, surveyId, revisionId, question, position, null));
    }
  }
  if (rows.length) await tx.question.createMany({ data: rows });
}

export class ClientService {
  constructor(private readonly prisma: PrismaClient) {}
  async list(context: TenantContext) {
    requirePermission(context.role, "clients:read");
    return this.prisma.client.findMany({ where: { ...scoped(context), archivedAt: null }, orderBy: { name: "asc" } });
  }
  async create(context: TenantContext, input: unknown) {
    requirePermission(context.role, "clients:write");
    const data = clientCreateSchema.parse(input);
    return this.prisma.client.create({ data: { ...data, companyId: context.companyId, metadata: data.metadata as Prisma.InputJsonValue | undefined } });
  }
}

export class SolutionService {
  constructor(private readonly prisma: PrismaClient) {}
  async list(context: TenantContext) {
    requirePermission(context.role, "solutions:read");
    return this.prisma.solution.findMany({ where: { ...scoped(context), archivedAt: null }, orderBy: { name: "asc" } });
  }
  async create(context: TenantContext, input: unknown) {
    requirePermission(context.role, "solutions:write");
    const data = solutionCreateSchema.parse(input);
    return this.prisma.solution.create({ data: { ...data, companyId: context.companyId } });
  }
}

export class SurveyService {
  constructor(private readonly prisma: PrismaClient) {}
  async list(context: TenantContext, filters: { q?: string; status?: "DRAFT" | "PUBLISHED" | "ARCHIVED" } = {}) {
    requirePermission(context.role, "surveys:read");
    const statusFilter: Prisma.SurveyWhereInput = filters.status === "ARCHIVED"
      ? { status: "ARCHIVED" as const }
      : filters.status === "DRAFT"
        ? { status: "DRAFT" as const, archivedAt: null }
        : filters.status === "PUBLISHED"
          ? { status: { in: ["ACTIVE", "PAUSED"] }, archivedAt: null }
          : {};
    return this.prisma.survey.findMany({
      where: {
        ...scoped(context),
        ...statusFilter,
        ...(filters.q ? { OR: [{ name: { contains: filters.q, mode: "insensitive" as const } }, { description: { contains: filters.q, mode: "insensitive" as const } }] } : {}),
      },
      include: {
        company: { select: { id: true, name: true, slug: true } },
        _count: { select: { cycles: true } },
        revisions: { orderBy: { version: "desc" }, take: 1, select: { id: true, version: true, type: true, status: true, _count: { select: { questions: true } } } },
      },
      orderBy: { updatedAt: "desc" },
    });
  }

  async create(context: TenantContext, input: unknown) {
    requirePermission(context.role, "surveys:write");
    const data = surveyDraftSchema.parse(input);
    return this.prisma.$transaction(async (tx) => {
      const survey = await tx.survey.create({
        data: { companyId: context.companyId, name: data.name, description: data.description ?? null, status: "DRAFT" },
      });
      const revision = await tx.surveyRevision.create({
        data: {
          companyId: context.companyId,
          surveyId: survey.id,
          version: 1,
          type: data.type,
          targetAudience: data.targetAudience,
          status: "DRAFT",
          title: data.name,
          description: data.description ?? null,
          snapshot: snapshotFor(data),
          publishedAt: null,
        },
      });
      await persistDraftStructure(tx, context.companyId, survey.id, revision.id, data);
      return tx.survey.findFirstOrThrow({
        where: { id: survey.id, companyId: context.companyId },
        include: { revisions: { where: { id: revision.id }, include: {
          questions: { orderBy: { position: "asc" } },
          sections: { orderBy: { position: "asc" }, include: { questions: { orderBy: { position: "asc" } } } },
        } } },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async get(context: TenantContext, surveyId: string) {
    requirePermission(context.role, "surveys:read");
    const survey = await this.prisma.survey.findFirst({
      where: { id: surveyId, ...scoped(context) },
      include: {
        company: { select: { id: true, name: true, slug: true } },
        revisions: { orderBy: { version: "desc" }, include: {
          questions: { orderBy: { position: "asc" } },
          sections: { orderBy: { position: "asc" }, include: { questions: { orderBy: { position: "asc" } } } },
        } },
        cycles: {
          where: { archivedAt: null },
          include: {
            _count: { select: { integrations: true } },
            form: { select: { id: true, name: true, status: true, publicPublishedAt: true, publicRevokedAt: true, sources: { include: { integration: { select: { id: true, name: true, provider: true, status: true } } } } } },
          },
          orderBy: [{ startsAt: "desc" }, { createdAt: "desc" }],
        },
        forms: {
          where: { cycleId: null },
          select: {
            id: true,
            name: true,
            clientId: true,
            status: true,
            publicPublishedAt: true,
            publicRevokedAt: true,
            client: { select: { id: true, name: true } },
          },
          orderBy: { createdAt: "desc" },
        },
      },
    });
    if (!survey) throw new ServiceNotFoundError("Survey");
    return survey;
  }

  async updateDraft(context: TenantContext, surveyId: string, input: unknown) {
    requirePermission(context.role, "surveys:write");
    const data = surveyDraftSchema.parse(input);
    return this.prisma.$transaction(async (tx) => {
      const survey = await tx.survey.findFirst({
        where: { id: surveyId, companyId: context.companyId },
        include: { revisions: { orderBy: { version: "desc" }, include: {
          questions: { orderBy: { position: "asc" } },
          sections: { orderBy: { position: "asc" }, include: { questions: { orderBy: { position: "asc" } } } },
        } } },
      });
      if (!survey || survey.archivedAt || survey.status === "ARCHIVED") throw new ServiceNotFoundError("Survey");

      let draftId = survey.revisions.find((revision) => revision.status === "DRAFT")?.id;
      if (!draftId) {
        const version = Math.max(0, ...survey.revisions.map((revision) => revision.version)) + 1;
        const createdDraft = await tx.surveyRevision.create({
          data: {
            companyId: context.companyId,
            surveyId: survey.id,
            version,
            type: data.type,
            targetAudience: data.targetAudience,
            status: "DRAFT",
            title: data.name,
            description: data.description ?? null,
            snapshot: snapshotFor(data),
            publishedAt: null,
          },
        });
        draftId = createdDraft.id;
      }
      await tx.question.deleteMany({ where: { companyId: context.companyId, surveyId: survey.id, revisionId: draftId } });
      await tx.surveySection.deleteMany({ where: { companyId: context.companyId, surveyId: survey.id, revisionId: draftId } });
      await persistDraftStructure(tx, context.companyId, survey.id, draftId, data);
      await tx.surveyRevision.update({
        where: { id: draftId },
        data: { type: data.type, targetAudience: data.targetAudience, title: data.name, description: data.description ?? null, snapshot: snapshotFor(data) },
      });
      await tx.survey.update({
        where: { id: survey.id },
        data: { name: data.name, description: data.description ?? null, ...(survey.status === "DRAFT" && survey.revisions.some((revision) => revision.status === "PUBLISHED") ? { status: "ACTIVE" } : {}) },
      });
      return tx.survey.findFirstOrThrow({
        where: { id: survey.id, companyId: context.companyId },
        include: { revisions: { where: { id: draftId }, include: {
          questions: { orderBy: { position: "asc" } },
          sections: { orderBy: { position: "asc" }, include: { questions: { orderBy: { position: "asc" } } } },
        } } },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async publish(context: TenantContext, surveyId: string) {
    requirePermission(context.role, "surveys:write");
    return this.prisma.$transaction(async (tx) => {
      const survey = await tx.survey.findFirst({
        where: { id: surveyId, companyId: context.companyId, archivedAt: null, status: { not: "ARCHIVED" } },
        include: { revisions: { where: { status: "DRAFT" }, orderBy: { version: "desc" }, take: 1, include: { questions: true } } },
      });
      if (!survey) throw new ServiceNotFoundError("Survey");
      const revision = survey.revisions[0];
      if (!revision) throw new ServiceConflictError("Não há revisão em rascunho para publicar.");
      if (revision.questions.length === 0) throw new ServiceConflictError("Adicione ao menos uma pergunta antes de publicar.");
      if (revision.type !== "CUSTOM" && !revision.questions.some((question) => question.type === revision.type)) {
        throw new ServiceConflictError(`A revisão precisa conter uma pergunta do tipo ${revision.type}.`);
      }
      if (revision.targetAudience === "BOTH" && (
        !revision.questions.some((question) => question.audience === "BOTH" || question.audience === "CONSULTORIA") ||
        !revision.questions.some((question) => question.audience === "BOTH" || question.audience === "CLIENTE")
      )) {
        throw new ServiceConflictError("Inclua ao menos uma pergunta para consultoria e uma para clientes antes de publicar.");
      }
      if (revision.targetAudience && revision.targetAudience !== "BOTH" &&
        !revision.questions.some((question) => question.audience === "BOTH" || question.audience === revision.targetAudience)
      ) {
        throw new ServiceConflictError("Inclua ao menos uma pergunta destinada ao público participante antes de publicar.");
      }
      await tx.surveyRevision.update({ where: { id: revision.id }, data: { status: "PUBLISHED", publishedAt: new Date() } });
      const publishedSurvey = await tx.survey.update({ where: { id: survey.id }, data: { status: "ACTIVE" } });
      if (revision.type !== "NPS") {
        const directForm = await tx.surveyForm.findFirst({
          where: {
            companyId: context.companyId,
            surveyId: survey.id,
            revisionId: revision.id,
            cycleId: null,
            clientId: null,
          },
          select: { id: true },
        });
        if (!directForm) {
          await tx.surveyForm.create({
            data: {
              companyId: context.companyId,
              surveyId: survey.id,
              revisionId: revision.id,
              cycleId: null,
              clientId: null,
              name: revision.title,
              status: "DRAFT",
            },
          });
        }
      }
      return publishedSurvey;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async archive(context: TenantContext, surveyId: string) {
    requirePermission(context.role, "surveys:write");
    const result = await this.prisma.survey.updateMany({
      where: { id: surveyId, companyId: context.companyId, archivedAt: null },
      data: { status: "ARCHIVED", archivedAt: new Date() },
    });
    if (result.count === 0) throw new ServiceNotFoundError("Survey");
    return { archived: true };
  }

  async delete(context: TenantContext, surveyId: string) {
    if (context.role !== "ADMIN") throw new ForbiddenError("Apenas usuários ADMIN podem excluir pesquisas permanentemente.");

    return this.prisma.$transaction(async (tx) => {
      const survey = await tx.survey.findFirst({
        where: { id: surveyId, companyId: context.companyId },
        select: { id: true, name: true },
      });
      if (!survey) throw new ServiceNotFoundError("Survey");

      const [cycleCount, formCount, revisions] = await Promise.all([
        tx.surveyCycle.count({ where: { companyId: context.companyId, surveyId } }),
        tx.surveyForm.count({ where: { companyId: context.companyId, surveyId } }),
        tx.surveyRevision.findMany({
          where: { companyId: context.companyId, surveyId },
          select: { id: true, status: true, publishedAt: true },
        }),
      ]);
      const revisionIds = revisions.map((revision) => revision.id);
      const mappingCount = revisionIds.length
        ? await tx.integrationQuestionMapping.count({ where: { companyId: context.companyId, revisionId: { in: revisionIds } } })
        : 0;
      const hasPublishedHistory = revisions.some((revision) => revision.status === "PUBLISHED" || revision.publishedAt !== null);

      if (cycleCount > 0 || formCount > 0 || mappingCount > 0 || hasPublishedHistory) {
        throw new ServiceConflictError(
          "Esta pesquisa possui ciclos, formulários, integrações ou histórico de publicação. Para preservar os dados, arquive a pesquisa em vez de excluí-la."
        );
      }

      // As perguntas pertencem às revisões em rascunho; removemos primeiro os registros dependentes.
      await tx.question.deleteMany({ where: { companyId: context.companyId, surveyId } });
      await tx.surveySection.deleteMany({ where: { companyId: context.companyId, surveyId } });
      await tx.surveyRevision.deleteMany({ where: { companyId: context.companyId, surveyId } });
      await tx.survey.delete({ where: { id: survey.id } });

      return { deleted: true, surveyId: survey.id };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
}

export class CycleService {
  constructor(private readonly prisma: PrismaClient) {}
  async list(context: TenantContext, surveyId?: string) {
    requirePermission(context.role, "cycles:read");
    return this.prisma.surveyCycle.findMany({
      where: { ...scoped(context), archivedAt: null, ...(surveyId ? { surveyId } : {}) },
      orderBy: [{ year: "desc" }, { startsAt: "desc" }],
      include: {
        _count: { select: { integrations: true } },
        form: { select: { id: true, name: true, status: true, publicPublishedAt: true, publicRevokedAt: true, sources: { include: { integration: { select: { id: true, name: true, provider: true, status: true } } } } } },
      },
    });
  }

  async create(context: TenantContext, surveyId: string, input: unknown) {
    requirePermission(context.role, "cycles:write");
    const data = cycleCreateSchema.parse(input);
    return this.prisma.$transaction(async (tx) => {
      const survey = await tx.survey.findFirst({
        where: { id: surveyId, companyId: context.companyId, archivedAt: null, status: { in: ["ACTIVE", "PAUSED"] } },
        include: { revisions: { where: { status: "PUBLISHED" }, orderBy: { version: "desc" }, take: 1 } },
      });
      if (!survey) throw new ServiceConflictError("Publique uma revisão da pesquisa antes de criar ciclos.");
      const revision = survey.revisions[0];
      if (!revision) throw new ServiceConflictError("A pesquisa não possui revisão publicada.");
      if (revision.type !== "NPS") {
        throw new ServiceConflictError("Somente pesquisas NPS podem utilizar ciclos. Pesquisas não NPS usam publicação direta.");
      }
      const startsAt = data.startsAt ?? null;
      const endsAt = data.endsAt ?? null;
      const cycle = await tx.surveyCycle.create({
        data: {
          companyId: context.companyId,
          surveyId: survey.id,
          revisionId: revision.id,
          year: (startsAt ?? new Date()).getUTCFullYear(),
          name: data.name,
          environment: data.environment,
          status: data.status,
          startsAt,
          endsAt,
        },
        include: { _count: { select: { integrations: true } } },
      });
      const form = await tx.surveyForm.create({
        data: {
          companyId: context.companyId,
          surveyId: survey.id,
          revisionId: revision.id,
          cycleId: cycle.id,
          name: data.formName ?? data.name,
          status: "DRAFT",
        },
      });
      return { ...cycle, form: { ...form, sources: [] } };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async update(context: TenantContext, cycleId: string, input: unknown, surveyId?: string) {
    requirePermission(context.role, "cycles:write");
    const data = cycleUpdateSchema.parse(input);
    const cycle = await this.prisma.surveyCycle.findFirst({ where: { id: cycleId, ...scoped(context), ...(surveyId ? { surveyId } : {}), archivedAt: null } });
    if (!cycle) throw new ServiceNotFoundError("Cycle");
    const startsAt = data.startsAt === undefined ? cycle.startsAt : data.startsAt;
    const endsAt = data.endsAt === undefined ? cycle.endsAt : data.endsAt;
    if (startsAt && endsAt && startsAt > endsAt) throw new ServiceConflictError("A data final deve ser igual ou posterior à inicial.");
    const status = data.status ?? cycle.status;
    return this.prisma.surveyCycle.update({
      where: { id: cycle.id },
      data: {
        ...(data.name === undefined ? {} : { name: data.name }),
        startsAt,
        endsAt,
        status,
        archivedAt: status === "ARCHIVED" ? new Date() : null,
        ...(startsAt ? { year: startsAt.getUTCFullYear() } : {}),
      },
      include: { _count: { select: { integrations: true } } },
    });
  }

  async delete(context: TenantContext, surveyId: string, cycleId: string) {
    if (context.role !== "ADMIN") throw new ForbiddenError("Apenas usuários ADMIN podem excluir ciclos permanentemente.");

    return this.prisma.$transaction(async (tx) => {
      const cycle = await tx.surveyCycle.findFirst({
        where: { id: cycleId, surveyId, companyId: context.companyId },
        select: { id: true, name: true },
      });
      if (!cycle) throw new ServiceNotFoundError("Cycle");

      const [integrationCount, responseCount, form] = await Promise.all([
        tx.surveyCycleIntegration.count({ where: { companyId: context.companyId, cycleId } }),
        tx.response.count({ where: { companyId: context.companyId, cycleId } }),
        tx.surveyForm.findFirst({
          where: { companyId: context.companyId, cycleId },
          select: {
            id: true,
            publicPublishedAt: true,
            _count: { select: { sources: true, responses: true, reviews: true, responseIdentities: true, reconciliations: true } },
          },
        }),
      ]);

      const formHasHistory = Boolean(form && (
        form.publicPublishedAt !== null ||
        form._count.sources > 0 ||
        form._count.responses > 0 ||
        form._count.reviews > 0 ||
        form._count.responseIdentities > 0 ||
        form._count.reconciliations > 0
      ));

      if (integrationCount > 0 || responseCount > 0 || formHasHistory) {
        throw new ServiceConflictError(
          "Este ciclo possui integrações, respostas, fontes ou histórico de publicação. Para preservar os dados, arquive o ciclo em vez de excluí-lo."
        );
      }

      // O formulário lógico vazio é criado junto com o ciclo e pode ser removido com segurança.
      if (form) await tx.surveyForm.delete({ where: { id: form.id } });
      await tx.surveyCycle.delete({ where: { id: cycle.id } });

      return { deleted: true, cycleId: cycle.id };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
}

export class QuestionService {
  constructor(private readonly prisma: PrismaClient) {}
  async list(context: TenantContext, revisionId: string) {
    requirePermission(context.role, "questions:read");
    return this.prisma.question.findMany({ where: { ...scoped(context), revisionId }, orderBy: { position: "asc" } });
  }

  async replaceDraft(context: TenantContext, surveyId: string, input: unknown) {
    requirePermission(context.role, "questions:write");
    return new SurveyService(this.prisma).updateDraft(context, surveyId, input);
  }
}

export class ResponseService {
  constructor(private readonly prisma: PrismaClient) {}


  async list(context: TenantContext, cycleId?: string) {
    requirePermission(context.role, "responses:read");

    const responses = await this.prisma.response.findMany({
      where: { ...scoped(context), ...(cycleId ? { cycleId } : {}) },
      include: {
        answersByScope: {
          include: {
            question: {
              select: { id: true, text: true, type: true, position: true },
            },
          },
        },
        formScope: {
          include: {
            survey: { select: { id: true, name: true } },
            cycle: {
              include: {
                client: { select: { id: true, name: true } },
              },
            },
          },
        },
        cycleIntegration: {
          include: {
            cycle: {
              include: {
                survey: { select: { id: true, name: true } },
                client: { select: { id: true, name: true } },
              },
            },
          },
        },
      },
      orderBy: { submittedAt: "desc" },
    });

    return responses.map(({ answersByScope, formScope, ...response }) => ({
      ...response,
      answers: answersByScope,
      form: formScope,
    }));
  }
async submit(context: TenantContext, input: unknown) {
    requirePermission(context.role, "responses:write");
    try {
      return await this.prisma.$transaction(async (tx) => {
      const draft = input as { cycleId?: unknown; integrationId?: unknown };
      if (typeof draft.cycleId !== "string" || typeof draft.integrationId !== "string") {
        throw new Error("cycleId and integrationId are required");
      }
      const cycleIntegration = await tx.surveyCycleIntegration.findFirst({
        where: {
          companyId: context.companyId,
          cycleId: draft.cycleId,
          integrationId: draft.integrationId,
          cycle: { is: { archivedAt: null, status: "OPEN" } },
          integration: { is: { archivedAt: null, status: "ACTIVE" } },
        },
        select: { cycleId: true, companyId: true, surveyId: true, revisionId: true },
      });
      if (!cycleIntegration) throw new Error("Active cycle/integration not found in authorized company");

      const questions = await tx.question.findMany({
        where: {
          companyId: context.companyId,
          surveyId: cycleIntegration.surveyId,
          revisionId: cycleIntegration.revisionId,
        },
        select: { id: true, type: true, required: true, minValue: true, maxValue: true, options: true },
      });
      const parsed = responseSubmissionSchema({
        ...cycleIntegration,
        questions: questions.map((question) => ({
          ...question,
          minValue: question.minValue === null ? null : Number(question.minValue),
          maxValue: question.maxValue === null ? null : Number(question.maxValue),
        })),
      }).parse(input);

      const existing = await tx.response.findFirst({
        where: {
          companyId: context.companyId,
          integrationId: parsed.integrationId,
          OR: [
            ...(parsed.externalResponseId ? [{ externalResponseId: parsed.externalResponseId }] : []),
            { ingestionKey: parsed.ingestionKey },
          ],
        },
        include: { answers: true },
      });
      if (existing) return { response: existing, duplicate: true as const };

      const createdResponse = await tx.response.create({
        data: {
          companyId: context.companyId,
          surveyId: cycleIntegration.surveyId,
          revisionId: cycleIntegration.revisionId,
          cycleId: cycleIntegration.cycleId,
          integrationId: parsed.integrationId,
          externalResponseId: parsed.externalResponseId,
          ingestionKey: parsed.ingestionKey,
          respondentEmail: parsed.respondentEmail,
          submittedAt: parsed.submittedAt,
        },
        select: { id: true },
      });
      await tx.responseAnswer.createMany({
        data: parsed.answers.map((answer) => ({
          companyId: context.companyId,
          surveyId: cycleIntegration.surveyId,
          revisionId: cycleIntegration.revisionId,
          cycleId: cycleIntegration.cycleId,
          responseId: createdResponse.id,
          questionId: answer.questionId,
          value: answer.value as Prisma.InputJsonValue,
        })),
      });
      const response = await tx.response.findUniqueOrThrow({ where: { id: createdResponse.id }, include: { answers: true } });
        return { response, duplicate: false as const };
      });
    } catch (error) {
      const candidate = input as { integrationId?: unknown; externalResponseId?: unknown; ingestionKey?: unknown };
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002" &&
          typeof candidate.integrationId === "string" && typeof candidate.ingestionKey === "string") {
        const duplicate = await this.prisma.response.findFirst({
          where: {
            companyId: context.companyId,
            integrationId: candidate.integrationId,
            OR: [
              ...(typeof candidate.externalResponseId === "string" ? [{ externalResponseId: candidate.externalResponseId }] : []),
              { ingestionKey: candidate.ingestionKey },
            ],
          },
          include: { answers: true },
        });
        if (duplicate) return { response: duplicate, duplicate: true as const };
      }
      throw error;
    }
  }
}

export class ActionPlanService {
  constructor(private readonly prisma: PrismaClient) {}
  async list(context: TenantContext) {
    requirePermission(context.role, "actionPlans:read");
    return this.prisma.actionPlan.findMany({
      where: { ...scoped(context), archivedAt: null },
      include: {
        feedback: {
          include: {
            answers: {
              include: {
                question: {
                  select: { id: true, text: true, type: true, position: true },
                },
              },
            },
            form: {
              include: {
                survey: { select: { id: true, name: true } },
                cycle: {
                  include: {
                    client: { select: { id: true, name: true } },
                  },
                },
              },
            },
            cycleIntegration: {
              include: {
                cycle: {
                  include: {
                    survey: { select: { id: true, name: true } },
                    client: { select: { id: true, name: true } },
                  },
                },
              },
            },
          },
        },
        feedbackAnswer: {
          include: {
            question: {
              select: { id: true, text: true, type: true },
            },
          },
        },
        assignee: {
          include: {
            user: { select: { id: true, name: true, email: true } },
          },
        },
        tasks: {
          orderBy: { position: "asc" },
          include: {
            assignee: {
              include: {
                user: { select: { id: true, name: true, email: true } },
              },
            },
          },
        },
        events: {
          orderBy: { createdAt: "desc" },
          take: 20,
          include: {
            actor: {
              include: {
                user: { select: { id: true, name: true, email: true } },
              },
            },
          },
        },
      },
      orderBy: [{ dueAt: "asc" }, { createdAt: "desc" }],
    });
  }
  async create(context: TenantContext, input: unknown) {
    requirePermission(context.role, "actionPlans:write");
    const data = actionPlanCreateSchema.parse(input);
    const feedback = await this.prisma.response.findFirst({
      where: { id: data.responseId, companyId: context.companyId },
      select: { id: true, companyId: true, surveyId: true, revisionId: true, cycleId: true },
    });
    if (!feedback) throw new Error("Feedback response not found in authorized company");
    if (data.feedbackAnswerId) {
      const answer = await this.prisma.responseAnswer.findFirst({
        where: { id: data.feedbackAnswerId, companyId: context.companyId, responseId: feedback.id },
        select: { id: true },
      });
      if (!answer) throw new Error("Feedback answer does not belong to selected response");
    }
    if (data.assigneeMembershipId) {
      const membership = await this.prisma.membership.findFirst({
        where: { id: data.assigneeMembershipId, companyId: context.companyId, revokedAt: null },
        select: { id: true },
      });
      if (!membership) throw new Error("Assignee must have an active membership in this company");
    }
    return this.prisma.actionPlan.create({
      data: {
        ...data,
        companyId: context.companyId,
        responseSurveyId: feedback.surveyId,
        responseRevisionId: feedback.revisionId,
        responseCycleId: feedback.cycleId,
      },
    });
  }
}

export class IntegrationService {
  constructor(private readonly prisma: PrismaClient) {}
  async list(context: TenantContext) {
    requirePermission(context.role, "integrations:read");
    // Explicit allowlist: encrypted credentials are never selected for ordinary API reads.
    return this.prisma.integration.findMany({
      where: { ...scoped(context), archivedAt: null },
      select: { id: true, companyId: true, provider: true, name: true, externalFormId: true, status: true, lastSyncedAt: true, createdAt: true, updatedAt: true },
      orderBy: { name: "asc" },
    });
  }

}

