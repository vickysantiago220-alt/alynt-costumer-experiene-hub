import { z } from "zod";
import { idSchema } from "./common";

export const surveyTypes = ["NPS", "CSAT", "CES", "CUSTOM"] as const;
export const surveyAudiences = ["CONSULTORIA", "CLIENTE", "BOTH"] as const;
export const surveyQuestionTypes = [
  "NPS", "CSAT", "CES", "TEXT", "TEXT_SHORT", "TEXT_LONG", "SINGLE_CHOICE", "MULTIPLE_CHOICE", "DROPDOWN", "NUMBER", "SCALE",
] as const;
export const dynamicSurveyQuestionTypes = [
  ...surveyQuestionTypes,
  "STAR_RATING", "YES_NO", "DATE", "EMAIL", "MULTIPLE_CHOICE_GRID",
] as const;

const gridSettingsSchema = z.object({
  rows: z.array(z.string().trim().min(1).max(200)).min(1).max(50),
  columns: z.array(z.string().trim().min(1).max(200)).min(2).max(20),
  selectionMode: z.enum(["SINGLE", "MULTIPLE"]).default("SINGLE"),
}).strict();

const questionDraftSchema = z.object({
  text: z.string().trim().min(1).max(1000),
  type: z.enum(dynamicSurveyQuestionTypes),
  audience: z.enum(surveyAudiences).default("BOTH"),
  required: z.boolean().default(false),
  instructions: z.string().trim().max(1000).nullable().optional(),
  minValue: z.number().finite().nullable().optional(),
  maxValue: z.number().finite().nullable().optional(),
  minSelections: z.number().int().min(1).max(100).nullable().optional(),
  maxSelections: z.number().int().min(1).max(100).nullable().optional(),
  options: z.array(z.string().trim().min(1).max(300)).max(100).nullable().optional(),
  settings: gridSettingsSchema.nullable().optional(),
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
  if (question.type === "STAR_RATING" && (
    question.minValue == null || question.maxValue == null ||
    !Number.isInteger(question.minValue) || !Number.isInteger(question.maxValue) ||
    question.minValue < 1 || question.maxValue > 10 || question.minValue >= question.maxValue
  )) {
    ctx.addIssue({ code: "custom", path: ["maxValue"], message: "A avaliação por estrelas deve ter limites inteiros entre 1 e 10." });
  }
  if ((question.minSelections != null || question.maxSelections != null) &&
    question.type !== "MULTIPLE_CHOICE" && question.type !== "MULTIPLE_CHOICE_GRID"
  ) {
    ctx.addIssue({ code: "custom", path: ["minSelections"], message: "Limites de seleção só se aplicam a perguntas de seleção múltipla." });
  }
  if (question.minSelections != null && question.maxSelections != null && question.minSelections > question.maxSelections) {
    ctx.addIssue({ code: "custom", path: ["maxSelections"], message: "O limite máximo de seleção deve ser igual ou maior que o mínimo." });
  }
  if (question.type === "MULTIPLE_CHOICE" && question.maxSelections != null && question.maxSelections > (question.options?.length ?? 0)) {
    ctx.addIssue({ code: "custom", path: ["maxSelections"], message: "O limite máximo não pode superar o número de alternativas." });
  }
  if (question.type === "MULTIPLE_CHOICE" && question.minSelections != null && question.minSelections > (question.options?.length ?? 0)) {
    ctx.addIssue({ code: "custom", path: ["minSelections"], message: "O limite mínimo não pode superar o número de alternativas." });
  }
  if (question.type === "NUMBER" && question.minValue != null && question.maxValue != null && question.minValue > question.maxValue) {
    ctx.addIssue({ code: "custom", path: ["maxValue"], message: "O valor máximo deve ser igual ou maior que o mínimo." });
  }
  if (question.type === "MULTIPLE_CHOICE_GRID") {
    if (!question.settings) {
      ctx.addIssue({ code: "custom", path: ["settings"], message: "Configure as linhas e colunas da grade." });
    } else {
      if (new Set(question.settings.rows.map((value) => value.toLocaleLowerCase())).size !== question.settings.rows.length) {
        ctx.addIssue({ code: "custom", path: ["settings", "rows"], message: "As linhas da grade não podem se repetir." });
      }
      if (new Set(question.settings.columns.map((value) => value.toLocaleLowerCase())).size !== question.settings.columns.length) {
        ctx.addIssue({ code: "custom", path: ["settings", "columns"], message: "As colunas da grade não podem se repetir." });
      }
      if (question.settings.selectionMode === "SINGLE" && (question.minSelections != null || question.maxSelections != null)) {
        ctx.addIssue({ code: "custom", path: ["minSelections"], message: "Limites de seleção só se aplicam a grades com várias respostas por linha." });
      }
      if (question.settings.selectionMode === "MULTIPLE" && question.maxSelections != null && question.maxSelections > question.settings.columns.length) {
        ctx.addIssue({ code: "custom", path: ["maxSelections"], message: "O limite máximo não pode superar o número de colunas da grade." });
      }
      if (question.settings.selectionMode === "MULTIPLE" && question.minSelections != null && question.minSelections > question.settings.columns.length) {
        ctx.addIssue({ code: "custom", path: ["minSelections"], message: "O limite mínimo não pode superar o número de colunas da grade." });
      }
    }
  } else if (question.settings != null) {
    ctx.addIssue({ code: "custom", path: ["settings"], message: "Configurações de grade só são válidas para perguntas de grade." });
  }
});

const sectionDraftSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(1000).nullable().optional(),
  questions: z.array(questionDraftSchema).max(200).default([]),
}).strict();

const surveyDraftObjectSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(4000).nullable().optional(),
  type: z.enum(surveyTypes),
  targetAudience: z.enum(surveyAudiences).nullable().default(null),
  sections: z.array(sectionDraftSchema).max(50).optional(),
  questions: z.array(questionDraftSchema).max(200).default([]),
}).strict();

function validateSurveyAudience(
  survey: z.infer<typeof surveyDraftObjectSchema>,
  ctx: z.RefinementCtx
) {
  const questions = survey.sections?.length
    ? survey.sections.flatMap((section) => section.questions)
    : survey.questions;
  if (survey.sections?.length && survey.questions.length) {
    ctx.addIssue({ code: "custom", path: ["questions"], message: "Envie perguntas dentro das seções ou no formato legado, não nos dois." });
  }
  if (questions.length > 200) {
    ctx.addIssue({ code: "custom", path: ["sections"], message: "A pesquisa pode conter no máximo 200 perguntas." });
  }
  if (survey.targetAudience === null && questions.some((question) => question.audience !== "BOTH")) {
    ctx.addIssue({
      code: "custom",
      path: ["targetAudience"],
      message: "Defina o público participante antes de segmentar perguntas.",
    });
  }
}

export const surveyDraftSchema = surveyDraftObjectSchema.superRefine(validateSurveyAudience);

export const surveyCreateSchema = surveyDraftObjectSchema.extend({ companyId: idSchema }).superRefine(validateSurveyAudience);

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
