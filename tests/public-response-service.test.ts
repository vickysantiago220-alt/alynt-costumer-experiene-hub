import { describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { PublicResponseService } from "@/lib/services/public-response-service";

const token = "a".repeat(43);
const tokenHash = createHash("sha256").update(token).digest("hex");
const submissionKey = "550e8400-e29b-41d4-a716-446655440000";

function createForm(overrides: Record<string, unknown> = {}) {
  return {
    id: "form-a",
    name: "Pesquisa de satisfação",
    companyId: "company-a",
    surveyId: "survey-a",
    revisionId: "revision-a",
    cycleId: "cycle-a",
    status: "ACTIVE",
    publicTokenHash: tokenHash,
    publicRevokedAt: null,
    cycle: {
      id: "cycle-a",
      status: "OPEN",
      startsAt: null,
      endsAt: null,
      archivedAt: null,
    },
    revision: {
      status: "PUBLISHED",
      type: "NPS",
      questions: [
        {
          id: "question-a",
          text: "Quanto você recomendaria nossa empresa?",
          type: "NPS",
          audience: "BOTH",
          required: true,
          position: 1,
          minValue: null,
          maxValue: null,
          minSelections: null,
          maxSelections: null,
          options: null,
          settings: null,
        },
      ],
      sections: [],
    },
    survey: {
      name: "Experiência do Cliente",
      description: "Pesquisa de satisfação",
      archivedAt: null,
    },
    ...overrides,
  };
}

function createPrisma(form: unknown = createForm()) {
  const findFirst = vi.fn().mockResolvedValue(form);
  const findUnique = vi.fn().mockResolvedValue(null);
  const responseCreate = vi.fn().mockResolvedValue({
    id: "response-a",
    submittedAt: new Date("2026-11-27T12:00:00.000Z"),
  });
  const createMany = vi.fn().mockResolvedValue({ count: 1 });

  const tx = {
    surveyForm: { findFirst },
    response: { findUnique, create: responseCreate },
    responseAnswer: { createMany },
  };

  const transaction = vi.fn(
    async (
      callback: (client: Prisma.TransactionClient) => Promise<unknown>
    ) => callback(tx as unknown as Prisma.TransactionClient)
  );

  const prisma = {
    surveyForm: { findFirst },
    response: { findUnique },
    $transaction: transaction,
  } as unknown as PrismaClient;

  return {
    prisma,
    findFirst,
    findUnique,
    responseCreate,
    createMany,
    transaction,
  };
}

const validSubmission = {
  submissionKey,
  answers: [{ questionId: "question-a", value: 9 }],
};

describe("PublicResponseService", () => {
  it("carrega pesquisa pública ativa pelo hash do token", async () => {
    const { prisma, findFirst } = createPrisma();
    const service = new PublicResponseService(prisma);

    const result = await service.getPublicForm(token);

    expect(result.title).toBe("Pesquisa de satisfação");
    expect(result.surveyName).toBe("Experiência do Cliente");
    expect(result.questions).toHaveLength(1);
    expect(result.questions[0]?.id).toBe("question-a");

    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          publicTokenHash: tokenHash,
          publicRevokedAt: null,
          status: "ACTIVE",
        },
      })
    );
  });

  it("exibe logotipo apenas em pesquisas personalizadas", async () => {
    const customForm = createForm({
      cycleId: null,
      cycle: null,
      revision: {
        status: "PUBLISHED",
        type: "CUSTOM",
        questions: [],
        sections: [],
      },
      survey: {
        name: "Pesquisa personalizada",
        description: null,
        brandingLogoUrl: "https://store.public.blob.vercel-storage.com/logo.png",
        archivedAt: null,
      },
    });
    const customService = new PublicResponseService(createPrisma(customForm).prisma);
    await expect(customService.getPublicForm(token)).resolves.toMatchObject({
      surveyType: "CUSTOM",
      brandingLogoUrl: "https://store.public.blob.vercel-storage.com/logo.png",
    });

    const npsService = new PublicResponseService(createPrisma(createForm({
      survey: {
        name: "Pesquisa NPS",
        description: null,
        brandingLogoUrl: "https://store.public.blob.vercel-storage.com/should-not-show.png",
        archivedAt: null,
      },
    })).prisma);
    await expect(npsService.getPublicForm(token)).resolves.toMatchObject({
      surveyType: "NPS",
      brandingLogoUrl: null,
    });
  });

  it("não revela perguntas antes da identificação e filtra pelo público selecionado", async () => {
    const form = createForm({
      revision: {
        status: "PUBLISHED",
        targetAudience: "BOTH",
        sections: [],
        questions: [
          { id: "shared", text: "Pergunta comum", type: "TEXT_SHORT", audience: "BOTH", required: false, position: 1, minValue: null, maxValue: null, options: null },
          { id: "consulting", text: "Pergunta consultoria", type: "TEXT_SHORT", audience: "CONSULTORIA", required: false, position: 2, minValue: null, maxValue: null, options: null },
          { id: "client", text: "Pergunta cliente", type: "TEXT_SHORT", audience: "CLIENTE", required: false, position: 3, minValue: null, maxValue: null, options: null },
        ],
      },
    });
    const { prisma } = createPrisma(form);
    const service = new PublicResponseService(prisma);

    await expect(service.getPublicForm(token)).resolves.toMatchObject({
      targetAudience: "BOTH",
      respondentAudience: null,
      questions: [],
    });
    await expect(service.getPublicForm(token, "CONSULTORIA")).resolves.toMatchObject({
      respondentAudience: "CONSULTORIA",
      questions: [{ id: "shared" }, { id: "consulting" }],
    });
    await expect(service.getPublicForm(token, "CLIENTE")).resolves.toMatchObject({
      respondentAudience: "CLIENTE",
      questions: [{ id: "shared" }, { id: "client" }],
    });
  });

  it("rejeita token inválido sem consultar o banco", async () => {
    const { prisma, findFirst } = createPrisma();
    const service = new PublicResponseService(prisma);

    await expect(service.getPublicForm("token-invalido"))
      .rejects.toThrow("not found");

    expect(findFirst).not.toHaveBeenCalled();
  });

  it("não encontra pesquisa com token inexistente", async () => {
    const { prisma } = createPrisma(null);
    const service = new PublicResponseService(prisma);

    await expect(service.getPublicForm(token))
      .rejects.toThrow("not found");
  });

  it("impede acesso a pesquisa fora do período de respostas", async () => {
    const { prisma } = createPrisma(
      createForm({
        cycle: {
          id: "cycle-a",
          status: "OPEN",
          startsAt: new Date(Date.now() + 86400000),
          endsAt: null,
          archivedAt: null,
        },
      })
    );

    const service = new PublicResponseService(prisma);

    await expect(service.getPublicForm(token))
      .rejects.toThrow("período de respostas");
  });

  it("aceita respostas até o final do último dia em São Paulo", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-22T02:59:59.999Z"));

    try {
      const { prisma } = createPrisma(createForm({
        cycle: {
          id: "cycle-a",
          status: "OPEN",
          startsAt: new Date("2026-12-07T00:00:00.000Z"),
          endsAt: new Date("2026-12-21T00:00:00.000Z"),
          archivedAt: null,
        },
      }));

      const service = new PublicResponseService(prisma);
      await expect(service.getPublicForm(token)).resolves.toBeDefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("bloqueia respostas após o último dia em São Paulo", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-22T03:00:00.000Z"));

    try {
      const { prisma } = createPrisma(createForm({
        cycle: {
          id: "cycle-a",
          status: "OPEN",
          startsAt: new Date("2026-12-07T00:00:00.000Z"),
          endsAt: new Date("2026-12-21T00:00:00.000Z"),
          archivedAt: null,
        },
      }));

      const service = new PublicResponseService(prisma);
      await expect(service.getPublicForm(token))
        .rejects.toThrow("período de respostas");
    } finally {
      vi.useRealTimers();
    }
  });
  it("registra resposta pública e suas respostas vinculadas", async () => {
    const {
      prisma,
      responseCreate,
      createMany,
      transaction,
    } = createPrisma();

    const service = new PublicResponseService(prisma);
    const result = await service.submit(token, validSubmission);

    expect(result.status).toBe("CREATED");
    expect(result.responseId).toBe("response-a");
    expect(transaction).toHaveBeenCalledOnce();

    expect(responseCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          companyId: "company-a",
          surveyId: "survey-a",
          revisionId: "revision-a",
          cycleId: "cycle-a",
          integrationId: null,
          publicSubmissionKey: submissionKey,
          formId: "form-a",
        }),
      })
    );

    expect(createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          companyId: "company-a",
          surveyId: "survey-a",
          revisionId: "revision-a",
          cycleId: "cycle-a",
          responseId: "response-a",
          questionId: "question-a",
          value: 9,
        }),
      ],
    });
  });

  it("persiste o público do respondente e rejeita respostas de perguntas de outro público", async () => {
      const form = createForm({
        revision: {
          status: "PUBLISHED",
          targetAudience: "BOTH",
          questions: [
            { id: "consulting", text: "Pergunta consultoria", type: "TEXT_SHORT", audience: "CONSULTORIA", required: true, position: 1, minValue: null, maxValue: null, options: null },
            { id: "client", text: "Pergunta cliente", type: "TEXT_SHORT", audience: "CLIENTE", required: true, position: 2, minValue: null, maxValue: null, options: null },
          ],
        },
      });
      const { prisma, responseCreate, createMany } = createPrisma(form);
      const service = new PublicResponseService(prisma);

      await expect(service.submit(token, {
        ...validSubmission,
        respondentAudience: "CONSULTORIA",
        answers: [{ questionId: "client", value: "Resposta privada" }],
      })).rejects.toThrow();
      expect(responseCreate).not.toHaveBeenCalled();

      await service.submit(token, {
        ...validSubmission,
        respondentAudience: "CONSULTORIA",
        answers: [{ questionId: "consulting", value: "Resposta" }],
      });
      expect(responseCreate).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ respondentAudience: "CONSULTORIA" }),
      }));
      expect(createMany).toHaveBeenCalledWith({
        data: [expect.objectContaining({ questionId: "consulting" })],
    });
  });

  it("rejeita nota NPS fora do intervalo de 0 a 10", async () => {
    const { prisma, responseCreate, createMany } = createPrisma();
    const service = new PublicResponseService(prisma);

    await expect(
      service.submit(token, {
        ...validSubmission,
        answers: [{ questionId: "question-a", value: 11 }],
      })
    ).rejects.toThrow();

    expect(responseCreate).not.toHaveBeenCalled();
    expect(createMany).not.toHaveBeenCalled();
  });

  it("não grava novamente uma chave já utilizada no mesmo formulário", async () => {
    const { prisma, findUnique, responseCreate, createMany } = createPrisma();

    findUnique.mockResolvedValue({
      id: "response-existing",
      formId: "form-a",
    });

    const service = new PublicResponseService(prisma);
    const result = await service.submit(token, validSubmission);

    expect(result).toEqual({
      status: "DUPLICATE",
      responseId: "response-existing",
    });

    expect(responseCreate).not.toHaveBeenCalled();
    expect(createMany).not.toHaveBeenCalled();
  });

  it("impede reutilizar chave de envio em outro formulário", async () => {
    const { prisma, findUnique, responseCreate } = createPrisma();

    findUnique.mockResolvedValue({
      id: "response-existing",
      formId: "form-other",
    });

    const service = new PublicResponseService(prisma);

    await expect(
      service.submit(token, validSubmission)
    ).rejects.toThrow("outro formulário");

    expect(responseCreate).not.toHaveBeenCalled();
  });
});

