import { createHash, randomUUID } from "node:crypto";
import { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import {
  publicResponseSubmissionSchema,
  type ResponseBinding,
} from "@/lib/validations/responses";
import {
  ServiceConflictError,
  ServiceNotFoundError,
} from "@/lib/services/errors";

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

const publicRequestSchema = z.object({
  submissionKey: z.string().uuid(),
  respondentEmail: z.string().trim().email().max(320).optional(),
  answers: z.array(
    z.object({
      questionId: z.string().min(1),
      value: z.unknown(),
    }).strict()
  ).min(1),
}).strict();

export class PublicResponseService {
  constructor(private readonly prisma: PrismaClient) {}

  private async findActiveForm(token: string, db: Prisma.TransactionClient | PrismaClient) {
    if (typeof token !== "string" || token.length < 32 || token.length > 128) {
      throw new ServiceNotFoundError("Public survey");
    }

    const form = await db.surveyForm.findFirst({
      where: {
        publicTokenHash: hashToken(token),
        publicRevokedAt: null,
        status: "ACTIVE",
      },
      include: {
        cycle: {
          select: {
            id: true,
            status: true,
            startsAt: true,
            endsAt: true,
            archivedAt: true,
          },
        },
        revision: {
          include: {
            questions: {
              orderBy: { position: "asc" },
              select: {
                id: true,
                text: true,
                type: true,
                required: true,
                position: true,
                minValue: true,
                maxValue: true,
                options: true,
              },
            },
          },
        },
        survey: {
          select: {
            name: true,
            description: true,
            archivedAt: true,
          },
        },
      },
    });

    if (!form) {
      throw new ServiceNotFoundError("Public survey");
    }

    if (
      form.status !== "ACTIVE" ||
      form.publicRevokedAt ||
      form.cycle.archivedAt ||
      form.cycle.status !== "OPEN" ||
      form.survey.archivedAt ||
      form.revision.status !== "PUBLISHED"
    ) {
      throw new ServiceNotFoundError("Public survey");
    }

    const now = new Date();
    const dateParts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);

    const year = dateParts.find((part) => part.type === "year")?.value;
    const month = dateParts.find((part) => part.type === "month")?.value;
    const day = dateParts.find((part) => part.type === "day")?.value;
    const today = `${year}-${month}-${day}`;
    const startsAt = form.cycle.startsAt?.toISOString().slice(0, 10);
    const endsAt = form.cycle.endsAt?.toISOString().slice(0, 10);

    if ((startsAt && today < startsAt) || (endsAt && today > endsAt)) {
      throw new ServiceConflictError("O período de respostas desta pesquisa não está ativo.");
    }


    return form;
  }

  async getPublicForm(token: string) {
    const form = await this.findActiveForm(token, this.prisma);

    return {
      title: form.name,
      surveyName: form.survey.name,
      description: form.survey.description,
      questions: form.revision.questions.map((question) => ({
        id: question.id,
        text: question.text,
        type: question.type,
        required: question.required,
        position: question.position,
        minValue: question.minValue === null ? null : Number(question.minValue),
        maxValue: question.maxValue === null ? null : Number(question.maxValue),
        options: question.options,
      })),
    };
  }

  async submit(token: string, input: unknown) {
    const request = publicRequestSchema.parse(input);
    const tokenHash = hashToken(token);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const form = await this.findActiveForm(token, tx);

        const existing = await tx.response.findUnique({
          where: { publicSubmissionKey: request.submissionKey },
          select: {
            id: true,
            formId: true,
          },
        });

        if (existing) {
          if (existing.formId !== form.id) {
            throw new ServiceConflictError(
              "Esta chave de envio já foi utilizada em outro formulário."
            );
          }

          return {
            status: "DUPLICATE" as const,
            responseId: existing.id,
          };
        }

        const binding: ResponseBinding = {
          companyId: form.companyId,
          surveyId: form.surveyId,
          revisionId: form.revisionId,
          cycleId: form.cycleId,
          questions: form.revision.questions.map((question) => ({
            id: question.id,
            type: question.type,
            required: question.required,
            minValue: question.minValue === null ? null : Number(question.minValue),
            maxValue: question.maxValue === null ? null : Number(question.maxValue),
            options: question.options,
          })),
        };

        const parsed = publicResponseSubmissionSchema(binding).parse({
          respondentEmail: request.respondentEmail,
          answers: request.answers,
        });

        const response = await tx.response.create({
          data: {
            companyId: form.companyId,
            surveyId: form.surveyId,
            revisionId: form.revisionId,
            cycleId: form.cycleId,
            integrationId: null,
            publicSubmissionKey: request.submissionKey,
            formId: form.id,
            formSourceId: null,
            canonicalExternalResponseId: null,
            externalResponseId: null,
            ingestionKey: `public:${randomUUID()}`,
            respondentEmail: parsed.respondentEmail,
            submittedAt: new Date(),
          },
          select: {
            id: true,
            submittedAt: true,
          },
        });

        await tx.responseAnswer.createMany({
          data: parsed.answers.map((answer) => ({
            companyId: form.companyId,
            surveyId: form.surveyId,
            revisionId: form.revisionId,
            cycleId: form.cycleId,
            responseId: response.id,
            questionId: answer.questionId,
            value: answer.value as Prisma.InputJsonValue,
          })),
        });

        return {
          status: "CREATED" as const,
          responseId: response.id,
          submittedAt: response.submittedAt,
        };
      }, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        const existing = await this.prisma.response.findUnique({
          where: { publicSubmissionKey: request.submissionKey },
          select: { id: true, formId: true },
        });

        if (existing) {
          const form = await this.prisma.surveyForm.findUnique({
            where: { publicTokenHash: tokenHash },
            select: { id: true },
          });

          if (form?.id === existing.formId) {
            return {
              status: "DUPLICATE" as const,
              responseId: existing.id,
            };
          }

          throw new ServiceConflictError(
            "Esta chave de envio já foi utilizada em outro formulário."
          );
        }
      }

      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2034"
      ) {
        throw new ServiceConflictError(
          "Conflito ao registrar a resposta. Tente novamente."
        );
      }

      throw error;
    }
  }
}
