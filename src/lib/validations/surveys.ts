import { z } from "zod";
import { idSchema } from "./common";

export const surveyTypes = ["NPS", "CSAT", "CES", "CUSTOM"] as const;
export const surveyQuestionTypes = [
  "NPS", "CSAT", "CES", "TEXT", "TEXT_SHORT", "TEXT_LONG", "SINGLE_CHOICE", "MULTIPLE_CHOICE", "DROPDOWN", "NUMBER", "SCALE",
] as const;

const questionDraftSchema = z.object({
  text: z.string().trim().min(1).max(1000),
  type: z.enum(surveyQuestionTypes),
  required: z.boolean().default(false),
  minValue: z.number().finite().nullable().optional(),
  maxValue: z.number().finite().nullable().optional(),
  options: z.array(z.string().trim().min(1).max(300)).max(100).nullable().optional(),
}).strict().superRefine((question, ctx) => {
  if (question.type === "SINGLE_CHOICE" || question.type === "MULTIPLE_CHOICE" || question.type === "DROPDOWN") {
    const options = question.options ?? [];
    if (options.length < 2) ctx.addIssue({ code: "custom", path: ["options"], message: "Adicione pelo menos duas opções." });
    if (new Set(options.map((value) => value.toLocaleLowerCase())).size !== options.length) {
      ctx.addIssue({ code: "custom", path: ["options"], message: "As opções não podem se repetir." });
    }
  }
  if (question.type === "SCALE" && (question.minValue == null || question.maxValue == null || question.minValue >= question.maxValue)) {
    ctx.addIssue({ code: "custom", path: ["minValue"], message: "Informe limites válidos para a escala." });
  }
});

export const surveyDraftSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(4000).nullable().optional(),
  type: z.enum(surveyTypes),
  questions: z.array(questionDraftSchema).max(100).default([]),
}).strict();

export const surveyCreateSchema = surveyDraftSchema.extend({ companyId: idSchema });

export const surveyListQuerySchema = z.object({
  companyId: idSchema.optional(),
  q: z.string().trim().max(200).optional(),
  type: z.enum(surveyTypes).optional(),
  status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]).optional(),
}).strict();

const cycleFields = {
  name: z.string().trim().min(1).max(200),
  startsAt: z.coerce.date().nullable().optional(),
  endsAt: z.coerce.date().nullable().optional(),
};

function validateCycleDates(value: { startsAt?: Date | null; endsAt?: Date | null }, ctx: z.RefinementCtx) {
  if (value.startsAt && value.endsAt && value.startsAt > value.endsAt) {
    ctx.addIssue({ code: "custom", path: ["endsAt"], message: "A data final deve ser igual ou posterior à inicial." });
  }
}

export const cycleCreateSchema = z.object({
  ...cycleFields,
  environment: z.enum(["TEST", "PRODUCTION"]),
  formName: z.string().trim().min(1).max(200).optional(),
  status: z.enum(["PLANNED", "OPEN"]).default("PLANNED"),
}).strict().superRefine(validateCycleDates);

export const cycleUpdateSchema = z.object({
  ...cycleFields,
  status: z.enum(["PLANNED", "OPEN", "CLOSED", "ARCHIVED"]).optional(),
}).partial().strict().superRefine(validateCycleDates);
