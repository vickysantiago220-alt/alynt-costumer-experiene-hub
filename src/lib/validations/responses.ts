import { z } from "zod";
import type { QuestionType } from "@prisma/client";
import { idSchema } from "./common";

export type QuestionRule = {
  id: string;
  type: QuestionType;
  required?: boolean;
  minValue: number | null;
  maxValue: number | null;
  options: unknown;
};

export type ResponseBinding = {
  companyId: string;
  surveyId: string;
  revisionId: string;
  cycleId: string;
  questions: QuestionRule[];
};

const answerSchema = z.object({
  questionId: idSchema,
  value: z.unknown().refine(
    (value) => value !== undefined && value !== null,
    "Answer value is required"
  ),
}).strict();

const answersBase = z.array(answerSchema).min(1);

const responseSubmissionBase = z.object({
  cycleId: idSchema,
  integrationId: idSchema,
  externalResponseId: z.string().trim().min(1).max(500).optional(),
  ingestionKey: z.string().trim().min(16).max(500),
  respondentEmail: z.string().trim().email().max(320).optional(),
  submittedAt: z.coerce.date().optional(),
  answers: answersBase,
}).strict();

const publicResponseSubmissionBase = z.object({
  respondentEmail: z.string().trim().email().max(320).optional(),
  answers: answersBase,
}).strict();

function choiceValues(options: unknown): string[] {
  if (!Array.isArray(options)) return [];
  return options.filter((value): value is string => typeof value === "string");
}

function validateAnswerValue(value: unknown, question: QuestionRule): string | null {
  switch (question.type) {
    case "NPS":
      return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 10
        ? null : "NPS must be an integer from 0 to 10";

    case "CSAT":
    case "CES":
    case "SCALE":
      if (typeof value !== "number" || !Number.isFinite(value)) {
        return "Value must be a finite number";
      }
      if (question.minValue === null || question.maxValue === null || question.minValue > question.maxValue) {
        return "Question scale is not configured correctly";
      }
      return value >= question.minValue && value <= question.maxValue
        ? null : `Value must be between ${question.minValue} and ${question.maxValue}`;

    case "NUMBER":
      if (typeof value !== "number" || !Number.isFinite(value)) {
        return "Value must be a finite number";
      }
      if (question.minValue !== null && value < question.minValue) {
        return `Value must be at least ${question.minValue}`;
      }
      if (question.maxValue !== null && value > question.maxValue) {
        return `Value must be at most ${question.maxValue}`;
      }
      return null;

    case "TEXT":
    case "TEXT_SHORT":
    case "TEXT_LONG":
      return typeof value === "string" && value.trim().length > 0
        ? null : "Text answer is required";

    case "SINGLE_CHOICE":
    case "DROPDOWN": {
      const choices = choiceValues(question.options);
      return typeof value === "string" && choices.includes(value)
        ? null : "Answer is not a configured choice";
    }

    case "MULTIPLE_CHOICE": {
      const choices = choiceValues(question.options);
      return Array.isArray(value) &&
        value.length > 0 &&
        value.every((choice) => typeof choice === "string" && choices.includes(choice))
        ? null : "Answers must be configured choices";
    }
  }
}

function validateBoundAnswers(binding: ResponseBinding) {
  const questionById = new Map(
    binding.questions.map((question) => [question.id, question])
  );

  return (
    submission: { answers: Array<{ questionId: string; value: unknown }> },
    ctx: z.RefinementCtx
  ) => {
    const seen = new Set<string>();
    const submittedQuestionIds = new Set(
      submission.answers.map((answer) => answer.questionId)
    );

    binding.questions.forEach((question) => {
      if (question.required && !submittedQuestionIds.has(question.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["answers"],
          message: `Required question ${question.id} is missing`,
        });
      }
    });

    submission.answers.forEach((answer, index) => {
      if (seen.has(answer.questionId)) {
        ctx.addIssue({
          code: "custom",
          path: ["answers", index, "questionId"],
          message: "Question appears more than once",
        });
      }

      seen.add(answer.questionId);

      const question = questionById.get(answer.questionId);

      if (!question) {
        ctx.addIssue({
          code: "custom",
          path: ["answers", index, "questionId"],
          message: "Question is not part of this cycle revision",
        });
        return;
      }

      const message = validateAnswerValue(answer.value, question);

      if (message) {
        ctx.addIssue({
          code: "custom",
          path: ["answers", index, "value"],
          message,
        });
      }
    });
  };
}

/** Integration submission: requires cycle and integration identifiers. */
export function responseSubmissionSchema(binding: ResponseBinding) {
  const validateAnswers = validateBoundAnswers(binding);

  return responseSubmissionBase.superRefine((submission, ctx) => {
    if (submission.cycleId !== binding.cycleId) {
      ctx.addIssue({
        code: "custom",
        path: ["cycleId"],
        message: "Cycle does not match the authorized cycle",
      });
    }

    validateAnswers(submission, ctx);
  });
}

/** Public submission: validates answers without requiring an integration. */
export function publicResponseSubmissionSchema(binding: ResponseBinding) {
  return publicResponseSubmissionBase.superRefine(
    validateBoundAnswers(binding)
  );
}

export type ResponseSubmission = z.infer<typeof responseSubmissionBase>;
export type PublicResponseSubmission = z.infer<typeof publicResponseSubmissionBase>;
