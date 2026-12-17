import { z } from "zod";
import type { QuestionType } from "@prisma/client";
import { idSchema } from "./common";

export type QuestionRule = {
  id: string;
  type: QuestionType;
  required?: boolean;
  minValue: number | null;
  maxValue: number | null;
  minSelections?: number | null;
  maxSelections?: number | null;
  options: unknown;
  settings?: unknown;
};

export type ResponseBinding = {
  companyId: string;
  surveyId: string;
  revisionId: string;
  cycleId: string | null;
  questions: QuestionRule[];
};

const answerSchema = z.object({
  questionId: idSchema,
  value: z.unknown().refine(
    (value) => value !== undefined && value !== null,
    "Answer value is required"
  ),
}).strict();

const answersBase = z.array(answerSchema).min(1).max(200);
const publicAnswersBase = z.array(answerSchema).max(200);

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
  answers: publicAnswersBase,
}).strict();

function choiceValues(options: unknown): string[] {
  if (!Array.isArray(options)) return [];
  return options.filter((value): value is string => typeof value === "string");
}

function gridSettings(value: unknown): { rows: string[]; columns: string[]; selectionMode: "SINGLE" | "MULTIPLE" } | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const settings = value as Record<string, unknown>;
  if (!Array.isArray(settings.rows) || !Array.isArray(settings.columns) ||
      (settings.selectionMode !== "SINGLE" && settings.selectionMode !== "MULTIPLE") ||
      !settings.rows.every((row) => typeof row === "string") ||
      !settings.columns.every((column) => typeof column === "string")) {
    return null;
  }
  return { rows: settings.rows, columns: settings.columns, selectionMode: settings.selectionMode };
}

function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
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

    case "STAR_RATING":
      if (typeof value !== "number" || !Number.isInteger(value)) {
        return "Star rating must be an integer";
      }
      if (question.minValue === null || question.maxValue === null ||
          !Number.isInteger(question.minValue) || !Number.isInteger(question.maxValue) ||
          question.minValue < 1 || question.maxValue > 10 || question.minValue >= question.maxValue) {
        return "Star rating limits are not configured correctly";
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
      if (!Array.isArray(value) || !value.every((choice) => typeof choice === "string" && choices.includes(choice)) ||
          new Set(value).size !== value.length) {
        return "Answers must be configured choices";
      }
      const minimum = question.minSelections ?? 1;
      const maximum = question.maxSelections ?? choices.length;
      return value.length >= minimum && value.length <= maximum
        ? null : `Select between ${minimum} and ${maximum} choices`;
    }

    case "YES_NO":
      return typeof value === "boolean" ? null : "Answer must be yes or no";

    case "DATE":
      return isIsoDate(value) ? null : "Date answer must use YYYY-MM-DD";

    case "EMAIL":
      return typeof value === "string" && z.string().email().safeParse(value).success
        ? null : "Answer must be a valid email address";

    case "MULTIPLE_CHOICE_GRID": {
      const settings = gridSettings(question.settings);
      if (!settings || typeof value !== "object" || value === null || Array.isArray(value)) {
        return "Grid answer is invalid";
      }
      const answers = value as Record<string, unknown>;
      const rowNames = new Set(settings.rows);
      if (Object.keys(answers).some((row) => !rowNames.has(row))) return "Grid contains an unknown row";
      for (const row of settings.rows) {
        const selected = answers[row];
        if (selected === undefined) {
          if (question.required) return "Every required grid row must be answered";
          continue;
        }
        if (settings.selectionMode === "SINGLE") {
          if (typeof selected !== "string" || !settings.columns.includes(selected)) return "Grid selection is invalid";
          continue;
        }
        if (!Array.isArray(selected) || !selected.every((item) => typeof item === "string" && settings.columns.includes(item)) ||
            new Set(selected).size !== selected.length) {
          return "Grid selections are invalid";
        }
        const minimum = question.minSelections ?? 1;
        const maximum = question.maxSelections ?? settings.columns.length;
        if (selected.length < minimum || selected.length > maximum) return "Grid selection limits are invalid";
      }
      return null;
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
