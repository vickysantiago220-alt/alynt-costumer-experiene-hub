import { Prisma, PrismaClient } from "@prisma/client";
import type { TenantContext } from "@/lib/tenancy/context";
import { requirePermission } from "@/lib/permissions/policy";
import { ServiceConflictError, ServiceNotFoundError } from "@/lib/services/errors";
import { directSurveyFormCreateSchema, surveyFormSourceCreateSchema } from "@/lib/validations/survey-forms";

export class SurveyFormService {
  constructor(private readonly prisma: PrismaClient) {}

  async createDirect(context: TenantContext, surveyId: string, input: unknown) {
    requirePermission(context.role, "surveys:write");
    const data = directSurveyFormCreateSchema.parse(input);
    return this.prisma.$transaction(async (tx) => {
      const survey = await tx.survey.findFirst({
        where: { id: surveyId, companyId: context.companyId, archivedAt: null, status: { in: ["ACTIVE", "PAUSED"] } },
        include: { revisions: { where: { status: "PUBLISHED" }, orderBy: { version: "desc" }, take: 1 } },
      });
      if (!survey) throw new ServiceNotFoundError("Published survey");
      const revision = survey.revisions[0];
      if (!revision) throw new ServiceConflictError("A pesquisa não possui revisão publicada.");
      if (revision.type === "NPS") throw new ServiceConflictError("Pesquisas NPS precisam utilizar ciclos.");

      const clientId = data.clientId ?? null;
      const client = clientId
        ? await tx.client.findFirst({
            where: { id: clientId, companyId: context.companyId, archivedAt: null },
            select: { id: true, name: true },
          })
        : null;
      if (clientId && !client) throw new ServiceNotFoundError("Client");

      const existing = await tx.surveyForm.findFirst({
        where: { companyId: context.companyId, surveyId, revisionId: revision.id, cycleId: null, clientId },
        select: {
          id: true,
          name: true,
          clientId: true,
          status: true,
          publicPublishedAt: true,
          publicRevokedAt: true,
          client: { select: { id: true, name: true } },
        },
      });
      if (existing) return existing;

      return tx.surveyForm.create({
        data: {
          companyId: context.companyId,
          surveyId,
          revisionId: revision.id,
          cycleId: null,
          clientId,
          name: data.name ?? `${revision.title}${client ? ` · ${client.name}` : ""}`,
          status: "DRAFT",
        },
        select: {
          id: true,
          name: true,
          clientId: true,
          status: true,
          publicPublishedAt: true,
          publicRevokedAt: true,
          client: { select: { id: true, name: true } },
        },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async getForCycle(context: TenantContext, cycleId: string, surveyId?: string) {
    requirePermission(context.role, "surveys:read");
    const form = await this.prisma.surveyForm.findFirst({
      where: { companyId: context.companyId, cycleId, ...(surveyId ? { surveyId } : {}) },
      include: {
        sources: { include: { integration: { select: { id: true, name: true, provider: true, status: true } } } },
        cycle: { select: { id: true, name: true, status: true } },
      },
    });
    if (!form) throw new ServiceNotFoundError("Survey form");
    if (!form.cycleId) throw new ServiceConflictError("Fontes de integração só podem ser vinculadas a formulários de ciclo.");
    return form;
  }

  async createForCycle(context: TenantContext, cycleId: string, name?: string, surveyId?: string) {
    requirePermission(context.role, "surveys:write");
    try {
      return await this.prisma.$transaction(async (tx) => {
        const cycle = await tx.surveyCycle.findFirst({
          where: { id: cycleId, companyId: context.companyId, archivedAt: null, ...(surveyId ? { surveyId } : {}) },
          select: { id: true, companyId: true, surveyId: true, revisionId: true, name: true },
        });
        if (!cycle) throw new ServiceNotFoundError("Cycle");
        const existing = await tx.surveyForm.findFirst({ where: { cycleId, companyId: context.companyId } });
        if (existing) return existing;
        return tx.surveyForm.create({
          data: {
            companyId: context.companyId,
            surveyId: cycle.surveyId,
            revisionId: cycle.revisionId,
            cycleId: cycle.id,
            name: name?.trim() || cycle.name,
            status: "DRAFT",
          },
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2002" || error.code === "P2034")) {
        const existing = await this.prisma.surveyForm.findFirst({ where: { cycleId, companyId: context.companyId, ...(surveyId ? { surveyId } : {}) } });
        if (existing) return existing;
      }
      throw error;
    }
  }

  async addSource(context: TenantContext, formId: string, input: unknown) {
    requirePermission(context.role, "integrations:manage");
    const data = surveyFormSourceCreateSchema.parse(input);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const form = await tx.surveyForm.findFirst({
          where: { id: formId, companyId: context.companyId, status: { not: "ARCHIVED" } },
          include: { sources: true },
        });
        if (!form) throw new ServiceNotFoundError("Survey form");
        const cycleId = form.cycleId;
        if (!cycleId) throw new ServiceConflictError("Fontes de integração só podem ser vinculadas a formulários de ciclo.");

        const integration = await tx.integration.findFirst({
          where: { id: data.integrationId, companyId: context.companyId, archivedAt: null },
          select: { id: true, provider: true, externalFormId: true, status: true },
        });
        if (!integration) throw new ServiceNotFoundError("Integration");

        const sourceRole = integration.provider === "GOOGLE_FORMS"
          ? "PRIMARY"
          : integration.provider === "GOOGLE_SHEETS"
            ? "COMPLEMENTARY"
            : null;
        if (!sourceRole) throw new ServiceConflictError("Somente Google Forms e a planilha Google Sheets vinculada podem ser fontes nesta fase.");

        const externalResourceId = data.externalResourceId;
        if (integration.externalFormId && integration.externalFormId !== externalResourceId) {
          throw new ServiceConflictError("O recurso informado não corresponde ao recurso configurado na integração.");
        }

        const existingRole = form.sources.find((source) => source.sourceRole === sourceRole);
        if (existingRole) {
          if (existingRole.integrationId === integration.id && existingRole.externalResourceId === externalResourceId) return existingRole;
          throw new ServiceConflictError(sourceRole === "PRIMARY"
            ? "Este formulário lógico já possui uma fonte principal Google Forms."
            : "Este formulário lógico já possui uma fonte complementar Google Sheets.");
        }

        let configuration: Prisma.InputJsonValue | undefined;
        if (sourceRole === "COMPLEMENTARY") {
          const primary = form.sources.find((source) => source.sourceRole === "PRIMARY");
          if (!primary) throw new ServiceConflictError("Vincule a fonte principal Google Forms antes da planilha complementar.");
          if (!data.linkedFormExternalResourceId || data.linkedFormExternalResourceId !== primary.externalResourceId) {
            throw new ServiceConflictError("A planilha precisa declarar o ID do Google Forms principal deste formulário.");
          }
          configuration = { linkedFormExternalResourceId: data.linkedFormExternalResourceId };
        } else if (data.linkedFormExternalResourceId) {
          throw new ServiceConflictError("A fonte principal não pode declarar outro Google Forms de origem.");
        }

        const source = await tx.surveyFormSource.create({
          data: {
            companyId: context.companyId,
            formId: form.id,
            integrationId: integration.id,
            sourceType: integration.provider,
            sourceRole,
            externalResourceId,
            ...(configuration ? { configuration } : {}),
            status: integration.status,
          },
        });

        // Keep the legacy relation used by existing Response foreign keys during the transition.
        await tx.surveyCycleIntegration.upsert({
          where: { cycleId_integrationId: { cycleId, integrationId: integration.id } },
          create: {
            companyId: context.companyId,
            cycleId,
            surveyId: form.surveyId,
            revisionId: form.revisionId,
            integrationId: integration.id,
          },
          update: {},
        });
        return source;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ServiceConflictError("A fonte já está vinculada ou o formulário já possui essa função de origem.");
      }
      throw error;
    }
  }
}
