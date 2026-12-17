import { createHash, randomBytes } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import type { TenantContext } from "@/lib/tenancy/context";
import { requirePermission } from "@/lib/permissions/policy";
import {
  ServiceConflictError,
  ServiceNotFoundError,
} from "@/lib/services/errors";

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export class PublicSurveyService {
  constructor(private readonly prisma: PrismaClient) {}

  async publish(context: TenantContext, formId: string, origin: string) {
    requirePermission(context.role, "surveys:write");

    const form = await this.prisma.surveyForm.findFirst({
      where: {
        id: formId,
        companyId: context.companyId,
      },
      include: {
        cycle: {
          select: {
            status: true,
            archivedAt: true,
          },
        },
        revision: {
          select: {
            status: true,
            publishedAt: true,
            type: true,
          },
        },
        survey: {
          select: {
            archivedAt: true,
          },
        },
      },
    });

    if (!form) {
      throw new ServiceNotFoundError("Survey form");
    }

    if (form.status === "ARCHIVED" || form.survey.archivedAt) {
      throw new ServiceConflictError(
        "Não é possível publicar um formulário arquivado."
      );
    }

    if (form.cycleId && (!form.cycle || form.cycle.archivedAt || form.cycle.status !== "OPEN")) {
      throw new ServiceConflictError(
        "O formulário só pode ser publicado em um ciclo aberto."
      );
    }

    if (!form.cycleId && form.revision.type === "NPS") {
      throw new ServiceConflictError("Pesquisas NPS precisam ser publicadas por meio de um ciclo.");
    }

    if (form.revision.status !== "PUBLISHED") {
      throw new ServiceConflictError(
        "A revisão da pesquisa precisa estar publicada."
      );
    }

    const token = randomBytes(32).toString("base64url");
    const publicTokenHash = hashToken(token);
    const publishedAt = new Date();

    await this.prisma.surveyForm.update({
      where: { id: form.id },
      data: {
        publicTokenHash,
        publicPublishedAt: publishedAt,
        publicRevokedAt: null,
        status: "ACTIVE",
      },
    });

    return {
      formId: form.id,
      publicUrl: new URL(
        `/pesquisa/${token}`,
        origin
      ).toString(),
      publishedAt,
    };
  }

  async revoke(context: TenantContext, formId: string) {
    requirePermission(context.role, "surveys:write");

    const form = await this.prisma.surveyForm.findFirst({
      where: {
        id: formId,
        companyId: context.companyId,
      },
      select: {
        id: true,
        publicTokenHash: true,
        publicRevokedAt: true,
      },
    });

    if (!form) {
      throw new ServiceNotFoundError("Survey form");
    }

    if (!form.publicTokenHash || form.publicRevokedAt) {
      throw new ServiceConflictError(
        "Este formulário não possui um link público ativo."
      );
    }

    await this.prisma.surveyForm.update({
      where: { id: form.id },
      data: {
        publicRevokedAt: new Date(),
      },
    });

    return {
      formId: form.id,
      revoked: true,
    };
  }
}
