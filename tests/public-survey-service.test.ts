import { describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import type { TenantContext } from "@/lib/tenancy/context";
import { PublicSurveyService } from "@/lib/services/public-survey-service";

const admin = {
  userId: "user-a",
  companyId: "company-a",
  companySlug: "evolutionsoft",
  companyName: "EvolutionSoft",
  role: "ADMIN",
  membershipId: "membership-a",
} as TenantContext;

const analyst = {
  ...admin,
  role: "ANALYST",
} as TenantContext;

function createForm(overrides: Record<string, unknown> = {}) {
  return {
    id: "form-a",
    companyId: "company-a",
    cycleId: "cycle-a",
    status: "ACTIVE",
    cycle: { status: "OPEN", archivedAt: null },
    revision: { status: "PUBLISHED", publishedAt: new Date(), type: "NPS" },
    survey: { archivedAt: null },
    ...overrides,
  };
}

function createPrisma(form: unknown = createForm()) {
  const findFirst = vi.fn(async () => form);
  const update = vi.fn(async (args: { data: Record<string, unknown> }) => args.data);

  const prisma = {
    surveyForm: { findFirst, update },
  } as unknown as PrismaClient;

  return { prisma, findFirst, update };
}

describe("PublicSurveyService", () => {
  it("publica formulário e armazena somente o hash do token", async () => {
    const { prisma, findFirst, update } = createPrisma();
    const service = new PublicSurveyService(prisma);

    const result = await service.publish(
      admin,
      "form-a",
      "http://localhost:3000"
    );

    const token = new URL(result.publicUrl).pathname.split("/").pop()!;
    const expectedHash = createHash("sha256").update(token).digest("hex");

    expect(result.formId).toBe("form-a");
    expect(result.publicUrl).toContain("/pesquisa/");
    expect(token).toHaveLength(43);

    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "form-a", companyId: "company-a" },
      })
    );

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "form-a" },
        data: expect.objectContaining({
          publicTokenHash: expectedHash,
          publicRevokedAt: null,
          status: "ACTIVE",
        }),
      })
    );

    expect(update.mock.calls[0]?.[0].data.publicTokenHash).not.toBe(token);
  });

  it("impede analista de publicar formulário", async () => {
    const { prisma, findFirst } = createPrisma();
    const service = new PublicSurveyService(prisma);

    await expect(
      service.publish(analyst, "form-a", "http://localhost:3000")
    ).rejects.toThrow("Permission denied");

    expect(findFirst).not.toHaveBeenCalled();
  });

  it("impede publicação de ciclo fechado", async () => {
    const { prisma } = createPrisma(
      createForm({ cycle: { status: "CLOSED", archivedAt: null } })
    );

    await expect(
      new PublicSurveyService(prisma).publish(
        admin,
        "form-a",
        "http://localhost:3000"
      )
    ).rejects.toThrow("ciclo aberto");
  });

  it("publica pesquisa não NPS diretamente, sem ciclo", async () => {
    const { prisma, update } = createPrisma(createForm({
      cycleId: null,
      cycle: null,
      revision: { status: "PUBLISHED", publishedAt: new Date(), type: "CUSTOM" },
    }));
    await expect(new PublicSurveyService(prisma).publish(admin, "form-a", "http://localhost:3000")).resolves.toMatchObject({ formId: "form-a" });
    expect(update).toHaveBeenCalledOnce();
  });

  it("exige ciclo para publicar uma pesquisa NPS", async () => {
    const { prisma, update } = createPrisma(createForm({
      cycleId: null,
      cycle: null,
    }));
    await expect(new PublicSurveyService(prisma).publish(admin, "form-a", "http://localhost:3000")).rejects.toThrow("NPS precisam ser publicadas por meio de um ciclo");
    expect(update).not.toHaveBeenCalled();
  });

  it("impede publicação de revisão não publicada", async () => {
    const { prisma } = createPrisma(
      createForm({ revision: { status: "DRAFT", publishedAt: null } })
    );

    await expect(
      new PublicSurveyService(prisma).publish(
        admin,
        "form-a",
        "http://localhost:3000"
      )
    ).rejects.toThrow("revisão da pesquisa");
  });

  it("impede publicação de formulário arquivado", async () => {
    const { prisma } = createPrisma(
      createForm({ status: "ARCHIVED" })
    );

    await expect(
      new PublicSurveyService(prisma).publish(
        admin,
        "form-a",
        "http://localhost:3000"
      )
    ).rejects.toThrow("arquivado");
  });

  it("impede publicação de formulário de outra empresa", async () => {
    const { prisma, findFirst } = createPrisma(null);

    await expect(
      new PublicSurveyService(prisma).publish(
        admin,
        "form-other",
        "http://localhost:3000"
      )
    ).rejects.toThrow("not found");

    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "form-other", companyId: "company-a" },
      })
    );
  });

  it("revoga link público ativo", async () => {
    const { prisma, update } = createPrisma({
      id: "form-a",
      publicTokenHash: "hashed-token",
      publicRevokedAt: null,
    });

    const result = await new PublicSurveyService(prisma).revoke(
      admin,
      "form-a"
    );

    expect(result).toEqual({ formId: "form-a", revoked: true });
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "form-a" },
        data: expect.objectContaining({
          publicRevokedAt: expect.any(Date),
        }),
      })
    );
  });

  it("impede revogação de link inexistente ou já revogado", async () => {
    const { prisma } = createPrisma({
      id: "form-a",
      publicTokenHash: "hashed-token",
      publicRevokedAt: new Date(),
    });

    await expect(
      new PublicSurveyService(prisma).revoke(admin, "form-a")
    ).rejects.toThrow("não possui um link público ativo");
  });

  it("impede analista de revogar link", async () => {
    const { prisma, findFirst } = createPrisma();

    await expect(
      new PublicSurveyService(prisma).revoke(analyst, "form-a")
    ).rejects.toThrow("Permission denied");

    expect(findFirst).not.toHaveBeenCalled();
  });
});
