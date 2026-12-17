import { createHash, randomUUID } from "node:crypto";
import { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import type { SurveyAudience } from "@prisma/client";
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
  respondentAudience: z.enum(["CONSULTORIA", "CLIENTE"]).optional(),
  answers: z.array(
    z.object({
      questionId: z.string().min(1),
      value: z.unknown(),
    }).strict()
  ).max(200),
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
                audience: true,
                required: true,
                position: true,
                minValue: true,
                maxValue: true,
                minSelections: true,
                maxSelections: true,
                options: true,
                settings: true,
              },
            },
            sections: {
              orderBy: { position: "asc" },
              include: {
                questions: {
                  orderBy: { position: "asc" },
                  select: {
                    id: true,
                    text: true,
                    type: true,
                    audience: true,
                    required: true,
                    position: true,
                    instructions: true,
                    minValue: true,
                    maxValue: true,
                    minSelections: true,
                    maxSelections: true,
                    options: true,
                    settings: true,
                  },
                },
              },
            },
          },
        },
        survey: {
          select: {
            name: true,
            description: true,
            brandingLogoUrl: true,
            archivedAt: true,
          },
        },
      },
    });

    if (!form) {
      throw new ServiceNotFoundError("Public survey");
    }

    if (form.status !== "ACTIVE" || form.publicRevokedAt || form.survey.archivedAt ||
      form.revision.status !== "PUBLISHED" ||
      (form.cycleId !== null && (!form.cycle || form.cycle.archivedAt || form.cycle.status !== "OPEN")) ||
      (form.cycleId === null && form.revision.type === "NPS")) {
      throw new ServiceNotFoundError("Public survey");
    }

    if (form.cycle) {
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
    }


    return form;
  }

  async getPublicForm(token: string, respondentAudience?: SurveyAudience) {
    const form = await this.findActiveForm(token, this.prisma);
    const targetAudience = form.revision.targetAudience;

    if (targetAudience && targetAudience !== "BOTH" && respondentAudience && respondentAudience !== targetAudience) {
      throw new ServiceNotFoundError("Public survey");
    }

    if (targetAudience === "BOTH" && respondentAudience !== "CONSULTORIA" && respondentAudience !== "CLIENTE") {
      return {
        title: form.name,
        surveyName: form.survey.name,
        surveyType: form.revision.type,
        brandingLogoUrl: form.revision.type === "CUSTOM" ? form.survey.brandingLogoUrl : null,
        description: form.survey.description,
        targetAudience,
        respondentAudience: null,
        questions: [],
        sections: [],
      };
    }

    const selectedAudience = targetAudience && targetAudience !== "BOTH"
      ? targetAudience
      : targetAudience === "BOTH" ? respondentAudience : null;

    const publicQuestion = (question: typeof form.revision.questions[number]) => ({
      id: question.id,
      text: question.text,
      type: question.type,
      audience: question.audience,
      required: question.required,
      position: question.position,
      instructions: "instructions" in question && typeof question.instructions === "string" ? question.instructions : null,
      minValue: question.minValue === null ? null : Number(question.minValue),
      maxValue: question.maxValue === null ? null : Number(question.maxValue),
      minSelections: question.minSelections,
      maxSelections: question.maxSelections,
      options: question.options,
      settings: question.settings,
    });
    const isForAudience = (question: { audience: SurveyAudience }) =>
      !selectedAudience || question.audience === "BOTH" || question.audience === selectedAudience;
    const questions = form.revision.questions.filter(isForAudience).map(publicQuestion);
    const sections = form.revision.sections
      .map((section) => ({
        id: section.id,
        title: section.title,
        description: section.description,
        position: section.position,
        questions: section.questions.filter(isForAudience).map(publicQuestion),
      }))
      .filter((section) => section.questions.length > 0);
    const sectionedQuestionIds = new Set(sections.flatMap((section) => section.questions.map((question) => question.id)));
    const unsectionedQuestions = questions.filter((question) => !sectionedQuestionIds.has(question.id));

    return {
      title: form.name,
      surveyName: form.survey.name,
      surveyType: form.revision.type,
      brandingLogoUrl: form.revision.type === "CUSTOM" ? form.survey.brandingLogoUrl : null,
      description: form.survey.description,
      targetAudience,
      respondentAudience: selectedAudience,
      questions,
      sections: [
        ...sections,
        ...(unsectionedQuestions.length ? [{ id: "unsectioned", title: "Perguntas", description: null, position: Number.MAX_SAFE_INTEGER, questions: unsectionedQuestions }] : []),
      ],
    };
  }

  async submit(token: string, input: unknown) {
    const request = publicRequestSchema.parse(input);
    const tokenHash = hashToken(token);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const form = await this.findActiveForm(token, tx);
        const targetAudience = form.revision.targetAudience;
        const respondentAudience = targetAudience
          ? targetAudience === "BOTH" ? request.respondentAudience : targetAudience
          : undefined;

        if (targetAudience && !respondentAudience) {
          throw new ServiceConflictError("Selecione o tipo de respondente antes de enviar as respostas.");
        }
        if (targetAudience === "BOTH" && respondentAudience !== "CONSULTORIA" && respondentAudience !== "CLIENTE") {
          throw new ServiceConflictError("Tipo de respondente inválido.");
        }
        if (targetAudience && targetAudience !== "BOTH" && request.respondentAudience && request.respondentAudience !== targetAudience) {
          throw new ServiceConflictError("Tipo de respondente não permitido para esta pesquisa.");
        }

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
          questions: form.revision.questions
            .filter((question) => !respondentAudience || question.audience === "BOTH" || question.audience === respondentAudience)
            .map((question) => ({
            id: question.id,
            type: question.type,
            required: question.required,
            minValue: question.minValue === null ? null : Number(question.minValue),
            maxValue: question.maxValue === null ? null : Number(question.maxValue),
            minSelections: question.minSelections,
            maxSelections: question.maxSelections,
            options: question.options,
            settings: question.settings,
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
            respondentAudience: respondentAudience ?? null,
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
