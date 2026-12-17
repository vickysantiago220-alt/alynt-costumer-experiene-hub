"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import Image from "next/image";
import { ArrowDown, ArrowLeft, ArrowUp, Archive, BarChart3, CalendarDays, ChevronDown, ChevronRight, ClipboardList, Copy, Download, Eye, FilePlus2, GripVertical, HelpCircle, Layers3, LoaderCircle, Monitor, Plus, Save, Search, Send, Smartphone, Trash2, X } from "lucide-react";
import { dynamicSurveyQuestionTypes, surveyAudiences, surveyTypes } from "@/lib/validations/surveys";
import type { CompanyKey } from "@/lib/mock-data";

type Role = "OWNER" | "DIRECTOR" | "ADMIN" | "ANALYST" | "VIEWER";
type CompanyOption = { companyId: string; slug: string; name: string; key: CompanyKey; role: Role };
type SurveyType = typeof surveyTypes[number];
type SurveyAudience = typeof surveyAudiences[number];
type QuestionType = typeof dynamicSurveyQuestionTypes[number];
type GridSettings = { rows: string[]; columns: string[]; selectionMode: "SINGLE" | "MULTIPLE" };
type QuestionDraft = {
  text: string;
  type: QuestionType;
  audience: SurveyAudience;
  required: boolean;
  instructions: string;
  minValue: number | null;
  maxValue: number | null;
  minSelections: number | null;
  maxSelections: number | null;
  options: string[];
  settings: GridSettings | null;
};
type SectionDraft = { id: string; title: string; description: string; questions: QuestionDraft[] };
type SurveyDraft = { name: string; description: string; type: SurveyType; targetAudience: SurveyAudience | null; sections: SectionDraft[] };
type ImportedQuestionDraft = Omit<QuestionDraft, "instructions" | "minValue" | "maxValue" | "minSelections" | "maxSelections" | "options" | "settings"> & {
  instructions?: string | null;
  minValue?: number | null;
  maxValue?: number | null;
  minSelections?: number | null;
  maxSelections?: number | null;
  options?: string[] | null;
  settings?: GridSettings | null;
};
type SurveyListItem = {
  id: string;
  name: string;
  description: string | null;
  status: string;
  companyId: string;
  company: { id: string; name: string; slug: string };
  createdAt: string;
  updatedAt: string;
  _count: { cycles: number };
  revisions: Array<{ id: string; version: number; type: SurveyType; status: "DRAFT" | "PUBLISHED"; _count: { questions: number } }>;
};
type SurveyDetail = Omit<SurveyListItem, "revisions"> & {
  brandingLogoUrl: string | null;
  revisions: Array<{
    id: string;
    version: number;
    type: SurveyType;
    targetAudience: SurveyAudience | null;
    status: "DRAFT" | "PUBLISHED";
    title: string;
    description: string | null;
    publishedAt: string | null;
    questions: Array<Omit<QuestionDraft, "instructions" | "settings"> & { id: string; position: number; instructions: string | null; settings: GridSettings | null }>;
    sections: Array<{ id: string; title: string; description: string | null; position: number; questions: SurveyDetail["revisions"][number]["questions"] }>;
  }>;
  cycles: Array<CycleItem>;
  forms: Array<{ id: string; name: string; clientId: string | null; client: { id: string; name: string } | null; status: string; publicPublishedAt: string | null; publicRevokedAt: string | null }>;
};
type CycleItem = {
  id: string;
  revisionId: string;
  name: string;
  environment: "TEST" | "PRODUCTION" | null;
  status: "PLANNED" | "OPEN" | "CLOSED" | "ARCHIVED";
  startsAt: string | null;
  endsAt: string | null;
  year: number;
  _count: { integrations: number };
  form: null | { id: string; name: string; status: string; publicPublishedAt: string | null; publicRevokedAt: string | null; sources: Array<{ id: string; sourceType: "GOOGLE_FORMS" | "GOOGLE_SHEETS" | "WEBHOOK"; sourceRole: "PRIMARY" | "COMPLEMENTARY"; status: "INACTIVE" | "ACTIVE" | "ERROR"; integration: { name: string; status: "INACTIVE" | "ACTIVE" | "ERROR" } }> };
};
type Tab = "Visão geral" | "Perguntas" | "Ciclos" | "Integrações" | "Respostas";
type SurveyAnalytics = {
  totalParticipants: number;
  totalAnswers: number;
  participationByAudience: Array<{ audience: string; count: number }>;
  questions: Array<{
    id: string;
    text: string;
    type: QuestionType;
    audience: SurveyAudience;
    answerCount: number;
    objectiveDistribution: Array<{ value: string; count: number }>;
    textResponses: Array<{ value: unknown; submittedAt: string; audience: SurveyAudience | null }>;
  }>;
};

const manageable = (role: Role) => ["OWNER", "DIRECTOR", "ADMIN"].includes(role);
const typeLabel: Record<SurveyType, string> = { NPS: "NPS", CSAT: "CSAT", CES: "CES", CUSTOM: "Personalizada" };
const audienceLabel: Record<SurveyAudience, string> = { CONSULTORIA: "Consultoria", CLIENTE: "Cliente", BOTH: "Consultoria e cliente" };
const questionLabel: Record<QuestionType, string> = {
  NPS: "NPS · 0 a 10", CSAT: "CSAT", CES: "CES", TEXT: "Texto", TEXT_SHORT: "Texto curto", TEXT_LONG: "Texto longo",
  SINGLE_CHOICE: "Múltipla escolha", MULTIPLE_CHOICE: "Caixas de seleção", DROPDOWN: "Lista suspensa", NUMBER: "Número", SCALE: "Escala numérica",
  STAR_RATING: "Avaliação por estrelas", YES_NO: "Sim ou não", DATE: "Data", EMAIL: "E-mail", MULTIPLE_CHOICE_GRID: "Grade de múltipla escolha",
};
const statusLabel: Record<string, string> = { DRAFT: "Rascunho", ACTIVE: "Publicada", PAUSED: "Publicada · pausada", ARCHIVED: "Arquivada" };
const cycleStatusLabel: Record<CycleItem["status"], string> = { PLANNED: "Planejado", OPEN: "Aberto", CLOSED: "Encerrado", ARCHIVED: "Arquivado" };
const cycleEnvironmentLabel: Record<"TEST" | "PRODUCTION", string> = { TEST: "Homologação", PRODUCTION: "Produção" };
const sourceLabel: Record<string, string> = { GOOGLE_FORMS: "Google Forms", GOOGLE_SHEETS: "Google Sheets", WEBHOOK: "Webhook" };
const sourceStatusLabel: Record<string, string> = { INACTIVE: "Não conectada", ACTIVE: "Conectada", ERROR: "Erro" };

const emptyDraft = (): SurveyDraft => ({ name: "", description: "", type: "CUSTOM", targetAudience: "BOTH", sections: [{ id: crypto.randomUUID(), title: "Seção 1", description: "", questions: [] }] });
const blankQuestion = (type: QuestionType = "TEXT_SHORT"): QuestionDraft => ({
  text: "", type, audience: "BOTH", required: false, instructions: "",
  minValue: type === "NPS" ? 0 : type === "STAR_RATING" || type === "CSAT" || type === "CES" || type === "SCALE" ? 1 : null,
  maxValue: type === "NPS" ? 10 : type === "CSAT" || type === "CES" || type === "SCALE" ? 5 : type === "STAR_RATING" ? 5 : null,
  minSelections: null,
  maxSelections: null,
  options: isChoiceType(type) ? ["", ""] : [],
  settings: type === "MULTIPLE_CHOICE_GRID" ? { rows: ["", ""], columns: ["", ""], selectionMode: "SINGLE" } : null,
});

function isChoiceType(type: QuestionType) {
  return type === "SINGLE_CHOICE" || type === "MULTIPLE_CHOICE" || type === "DROPDOWN";
}

function validateDraftOptions(draft: SurveyDraft) {
  let questionNumber = 0;
  for (const question of draft.sections.flatMap((section) => section.questions)) {
    questionNumber += 1;
    const options = question.type === "MULTIPLE_CHOICE_GRID"
      ? question.settings?.columns ?? []
      : question.options;
    if (!isChoiceType(question.type) && question.type !== "MULTIPLE_CHOICE_GRID") continue;
    const values = options.map((option) => option.trim());
    if (values.length < 2) return `A pergunta ${questionNumber} precisa de pelo menos duas alternativas ou colunas.`;
    if (values.some((option) => !option)) return `Preencha ou remova as alternativas vazias da pergunta ${questionNumber}.`;
    if (values.some((option) => option.length > 300)) return `Cada alternativa da pergunta ${questionNumber} pode ter no máximo 300 caracteres.`;
    if (new Set(values.map((option) => option.toLocaleLowerCase())).size !== values.length) return `Remova as alternativas repetidas da pergunta ${questionNumber}.`;
    if (values.length > 100) return `A pergunta ${questionNumber} pode ter no máximo 100 alternativas.`;
    if (question.type === "MULTIPLE_CHOICE_GRID") {
      const rows = question.settings?.rows ?? [];
      if (rows.length < 1 || rows.some((row) => !row.trim())) return `Configure ao menos uma linha na grade da pergunta ${questionNumber}.`;
      if (new Set(rows.map((row) => row.trim().toLocaleLowerCase())).size !== rows.length) return `Remova as linhas repetidas da grade da pergunta ${questionNumber}.`;
    }
  }
  return null;
}

function formatDate(value: string | null | undefined) {
  if (!value) return "—";

  const datePart = value.slice(0, 10);
  const [year, month, day] = datePart.split("-").map(Number);

  if (!year || !month || !day) return "—";

  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "medium",
  }).format(new Date(year, month - 1, day));
}

function toEditorQuestion(question: SurveyDetail["revisions"][number]["questions"][number]): QuestionDraft {
  return {
    text: question.text,
    type: question.type,
    audience: question.audience,
    required: question.required,
    instructions: question.instructions ?? "",
    minValue: question.minValue == null ? null : Number(question.minValue),
    maxValue: question.maxValue == null ? null : Number(question.maxValue),
    minSelections: question.minSelections,
    maxSelections: question.maxSelections,
    options: Array.isArray(question.options) ? question.options.map(String) : [],
    settings: question.settings,
  };
}

function toImportedQuestion(question: ImportedQuestionDraft): QuestionDraft {
  return {
    ...blankQuestion(question.type),
    ...question,
    instructions: question.instructions ?? "",
    minValue: question.minValue ?? null,
    maxValue: question.maxValue ?? null,
    minSelections: question.minSelections ?? null,
    maxSelections: question.maxSelections ?? null,
    options: question.options ?? [],
    settings: question.settings ?? null,
  };
}

function surveyDraftPayload(draft: SurveyDraft) {
  const { sections, ...survey } = draft;
  return {
    ...survey,
    sections: sections.map(({ id: _id, ...section }) => section),
    questions: [],
  };
}

function statusPill(status: string) {
  const label = statusLabel[status] ?? status;
  const styles = status === "DRAFT" ? "bg-amber-50 text-amber-700" : status === "ARCHIVED" ? "bg-slate-100 text-slate-600" : "bg-emerald-50 text-emerald-700";
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold ${styles}`}>{label}</span>;
}

function ChoiceOptionsEditor({ question, disabled, onChange }: { question: QuestionDraft; disabled: boolean; onChange: (options: string[]) => void }) {
  const inputRefs = useRef<Record<number, HTMLInputElement | null>>({});
  const [focusOption, setFocusOption] = useState<number | null>(null);
  const [draggingOption, setDraggingOption] = useState<number | null>(null);

  useEffect(() => {
    if (focusOption === null) return;
    inputRefs.current[focusOption]?.focus();
    setFocusOption(null);
  }, [focusOption, question.options.length]);

  const addOption = (value = "") => {
    if (disabled || question.options.length >= 100) return;
    const nextIndex = question.options.length;
    onChange([...question.options, value]);
    setFocusOption(nextIndex);
  };

  const moveOption = (from: number, to: number) => {
    if (disabled || to < 0 || to >= question.options.length) return;
    const options = [...question.options];
    const [option] = options.splice(from, 1);
    options.splice(to, 0, option);
    onChange(options);
  };

  const addOther = () => {
    const otherIndex = question.options.findIndex((option) => option.trim().toLocaleLowerCase() === "outro");
    if (otherIndex >= 0) {
      setFocusOption(otherIndex);
      return;
    }
    addOption("Outro");
  };

  const isMultiple = question.type === "MULTIPLE_CHOICE";
  const isDropdown = question.type === "DROPDOWN";
  const typeDescription = isDropdown ? "Opções exibidas em um menu suspenso" : isMultiple ? "A pessoa poderá selecionar várias respostas" : "A pessoa poderá selecionar uma resposta";

  return <div className="mt-4">
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
      <div><h4 className="text-xs font-semibold text-slate-700">Alternativas</h4><p className="mt-0.5 text-[11px] text-slate-500">{typeDescription}</p></div>
      {isDropdown && <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-500">Selecionar <ChevronDown size={13}/></span>}
    </div>
    <div className="space-y-1.5" role="list" aria-label="Alternativas da pergunta">
      {question.options.map((option, optionIndex) => <div
        key={optionIndex}
        role="listitem"
        onDragOver={(event) => { if (!disabled && draggingOption !== null) event.preventDefault(); }}
        onDrop={(event) => { event.preventDefault(); if (draggingOption !== null) moveOption(draggingOption, optionIndex); setDraggingOption(null); }}
        className={`group flex min-w-0 items-center gap-2 rounded-lg px-1.5 py-1 transition-colors hover:bg-slate-50 ${draggingOption === optionIndex ? "opacity-50" : ""}`}
      >
        {!disabled && <button type="button" draggable onDragStart={(event) => { event.dataTransfer.effectAllowed = "move"; setDraggingOption(optionIndex); }} onDragEnd={() => setDraggingOption(null)} className="cursor-grab touch-none rounded p-1 text-slate-300 hover:bg-slate-100 hover:text-slate-500 active:cursor-grabbing" aria-label={`Arrastar alternativa ${optionIndex + 1}`} title="Arraste para reordenar"><GripVertical size={16}/></button>}
        {isDropdown ? <span aria-hidden="true" className="grid h-7 w-8 shrink-0 place-items-center rounded border border-slate-200 bg-white text-slate-400"><ChevronDown size={14}/></span> : <span aria-hidden="true" className={`mx-1 h-4 w-4 shrink-0 border-2 border-slate-300 bg-white ${isMultiple ? "rounded-[4px]" : "rounded-full"}`}/>}
        <input
          ref={(element) => { inputRefs.current[optionIndex] = element; }}
          disabled={disabled}
          value={option}
          maxLength={300}
          onChange={(event) => onChange(question.options.map((current, index) => index === optionIndex ? event.target.value : current))}
          className="min-w-0 flex-1 border-0 bg-transparent px-1 py-2 text-sm text-slate-700 outline-none placeholder:text-slate-400 focus:ring-0"
          placeholder={`Alternativa ${optionIndex + 1}`}
          aria-label={`Alternativa ${optionIndex + 1}`}
        />
        {!disabled && <div className="flex shrink-0 items-center gap-0.5 opacity-70 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <button type="button" disabled={optionIndex === 0} onClick={() => moveOption(optionIndex, optionIndex - 1)} className="rounded p-1.5 text-slate-400 hover:bg-indigo-50 hover:text-indigo-700 disabled:invisible" aria-label={`Mover alternativa ${optionIndex + 1} para cima`}><ArrowUp size={14}/></button>
          <button type="button" disabled={optionIndex === question.options.length - 1} onClick={() => moveOption(optionIndex, optionIndex + 1)} className="rounded p-1.5 text-slate-400 hover:bg-indigo-50 hover:text-indigo-700 disabled:invisible" aria-label={`Mover alternativa ${optionIndex + 1} para baixo`}><ArrowDown size={14}/></button>
          <button type="button" onClick={() => onChange(question.options.filter((_, index) => index !== optionIndex))} className="rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label={`Remover alternativa ${optionIndex + 1}`}><X size={15}/></button>
        </div>}
      </div>)}
    </div>
    {!disabled && <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 pl-1">
      <button type="button" disabled={question.options.length >= 100} onClick={() => addOption()} className="inline-flex items-center gap-1.5 rounded-md py-1.5 text-xs font-medium text-indigo-700 hover:text-indigo-900 disabled:opacity-40"><Plus size={14}/> Adicionar opção</button>
      <button type="button" disabled={question.options.length >= 100} onClick={addOther} className="rounded-md py-1.5 text-xs font-medium text-slate-500 hover:text-indigo-700 disabled:opacity-40">Adicionar “Outro”</button>
    </div>}
  </div>;
}

function QuestionEditor({ questions, setQuestions, disabled = false, allowSegmentation = true, maxQuestions = 200 }: { questions: QuestionDraft[]; setQuestions: (questions: QuestionDraft[]) => void; disabled?: boolean; allowSegmentation?: boolean; maxQuestions?: number }) {
  const patchQuestion = (index: number, patch: Partial<QuestionDraft>) => setQuestions(questions.map((question, i) => i === index ? { ...question, ...patch } : question));
  const move = (index: number, offset: number) => {
    const target = index + offset;
    if (target < 0 || target >= questions.length) return;
    const reordered = [...questions];
    [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
    setQuestions(reordered);
  };

  return <div className="space-y-4">
    {questions.map((question, index) => <section key={index} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-4 flex items-center justify-between"><div className="text-xs font-semibold text-slate-500">Pergunta {index + 1}</div><div className="flex items-center gap-1">
        <button type="button" disabled={disabled || index === 0} onClick={() => move(index, -1)} className="rounded-md px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 disabled:opacity-30" aria-label="Mover pergunta para cima">↑</button>
        <button type="button" disabled={disabled || index === questions.length - 1} onClick={() => move(index, 1)} className="rounded-md px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 disabled:opacity-30" aria-label="Mover pergunta para baixo">↓</button>
        <button type="button" disabled={disabled || questions.length >= maxQuestions} onClick={() => setQuestions([...questions.slice(0, index + 1), { ...question, options: [...question.options], settings: question.settings ? { ...question.settings, rows: [...question.settings.rows], columns: [...question.settings.columns] } : null }, ...questions.slice(index + 1)])} className="rounded-md p-1.5 text-slate-400 hover:bg-indigo-50 hover:text-indigo-600 disabled:opacity-30" aria-label="Duplicar pergunta"><Copy size={14}/></button>
        <button type="button" disabled={disabled} onClick={() => setQuestions(questions.filter((_, i) => i !== index))} className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30" aria-label="Remover pergunta"><Trash2 size={15}/></button>
      </div></div>
      <label className="mb-3 block"><span className="mb-1.5 block text-xs font-medium text-slate-600">Enunciado</span><input disabled={disabled} value={question.text} onChange={(event) => patchQuestion(index, { text: event.target.value })} maxLength={1000} required className="field" placeholder="Escreva a pergunta"/></label>
      <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <label className="block"><span className="mb-1.5 block text-xs font-medium text-slate-600">Tipo de resposta</span><select disabled={disabled} value={question.type} onChange={(event) => { const nextType = event.target.value as QuestionType; const nextQuestion = blankQuestion(nextType); patchQuestion(index, { ...nextQuestion, text: question.text, required: question.required, options: isChoiceType(nextType) ? (isChoiceType(question.type) ? question.options : ["", ""]) : [] }); }} className="field">{dynamicSurveyQuestionTypes.map((type) => <option key={type} value={type}>{questionLabel[type]}</option>)}</select></label>
        <label className="flex h-10 items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs text-slate-600"><input disabled={disabled} type="checkbox" checked={question.required} onChange={(event) => patchQuestion(index, { required: event.target.checked })} className="accent-indigo-600"/> Obrigatória</label>
      </div>
      <label className="mt-3 block max-w-sm"><span className="mb-1.5 block text-xs font-medium text-slate-600">Público desta pergunta</span><select disabled={disabled || !allowSegmentation} value={question.audience} onChange={(event) => patchQuestion(index, { audience: event.target.value as SurveyAudience })} className="field"><option value="BOTH">Consultoria e cliente</option><option value="CONSULTORIA">Somente consultoria</option><option value="CLIENTE">Somente cliente</option></select></label>
      <label className="mt-3 block"><span className="mb-1.5 block text-xs font-medium text-slate-600">Instruções (opcional)</span><textarea disabled={disabled} value={question.instructions} onChange={(event) => patchQuestion(index, { instructions: event.target.value })} maxLength={1000} rows={2} className="field resize-y" placeholder="Orientações para responder"/></label>
      {(question.type === "CSAT" || question.type === "CES" || question.type === "SCALE" || question.type === "NUMBER" || question.type === "STAR_RATING") && <div className="mt-3 grid grid-cols-2 gap-3">
        <label className="text-xs text-slate-600">Valor mínimo<input disabled={disabled} type="number" value={question.minValue ?? ""} onChange={(event) => patchQuestion(index, { minValue: event.target.value === "" ? null : Number(event.target.value) })} className="field mt-1.5"/></label>
        <label className="text-xs text-slate-600">Valor máximo<input disabled={disabled} type="number" value={question.maxValue ?? ""} onChange={(event) => patchQuestion(index, { maxValue: event.target.value === "" ? null : Number(event.target.value) })} className="field mt-1.5"/></label>
      </div>}
      {question.type === "STAR_RATING" && <p className="mt-2 text-[11px] text-slate-500">A escala aceita somente valores inteiros entre 1 e 10.</p>}
      {question.type === "NPS" && <p className="mt-3 rounded-lg bg-indigo-50 px-3 py-2 text-[11px] text-indigo-700">Escala fixa de 0 a 10.</p>}
      {isChoiceType(question.type) && <ChoiceOptionsEditor question={question} disabled={disabled} onChange={(options) => patchQuestion(index, { options })}/>}
      {question.type === "MULTIPLE_CHOICE" && <div className="mt-3 grid grid-cols-2 gap-3">
        <label className="text-xs text-slate-600">Mínimo de seleções<input disabled={disabled} type="number" min={1} max={100} value={question.minSelections ?? ""} onChange={(event) => patchQuestion(index, { minSelections: event.target.value === "" ? null : Number(event.target.value) })} className="field mt-1.5"/></label>
        <label className="text-xs text-slate-600">Máximo de seleções<input disabled={disabled} type="number" min={1} max={100} value={question.maxSelections ?? ""} onChange={(event) => patchQuestion(index, { maxSelections: event.target.value === "" ? null : Number(event.target.value) })} className="field mt-1.5"/></label>
      </div>}
      {question.type === "MULTIPLE_CHOICE_GRID" && question.settings && <div className="mt-4 grid gap-3 md:grid-cols-2">
        <label className="text-xs font-medium text-slate-600">Linhas da grade (uma por linha)<textarea disabled={disabled} value={question.settings.rows.join("\n")} onChange={(event) => patchQuestion(index, { settings: { ...question.settings!, rows: event.target.value.split("\n") } })} rows={4} className="field mt-1.5 resize-y" placeholder={"Atendimento\nPreço"}/></label>
        <label className="text-xs font-medium text-slate-600">Colunas / alternativas (uma por linha)<textarea disabled={disabled} value={question.settings.columns.join("\n")} onChange={(event) => patchQuestion(index, { settings: { ...question.settings!, columns: event.target.value.split("\n") } })} rows={4} className="field mt-1.5 resize-y" placeholder={"Ruim\nRegular\nBom"}/></label>
        <label className="text-xs font-medium text-slate-600 md:col-span-2">Seleção por linha<select disabled={disabled} value={question.settings.selectionMode} onChange={(event) => patchQuestion(index, { settings: { ...question.settings!, selectionMode: event.target.value as GridSettings["selectionMode"] } })} className="field mt-1.5 max-w-sm"><option value="SINGLE">Uma resposta</option><option value="MULTIPLE">Várias respostas</option></select></label>
        {question.settings.selectionMode === "MULTIPLE" && <div className="grid grid-cols-2 gap-3 md:col-span-2">
          <label className="text-xs text-slate-600">Mínimo por linha<input disabled={disabled} type="number" min={1} max={100} value={question.minSelections ?? ""} onChange={(event) => patchQuestion(index, { minSelections: event.target.value === "" ? null : Number(event.target.value) })} className="field mt-1.5"/></label>
          <label className="text-xs text-slate-600">Máximo por linha<input disabled={disabled} type="number" min={1} max={100} value={question.maxSelections ?? ""} onChange={(event) => patchQuestion(index, { maxSelections: event.target.value === "" ? null : Number(event.target.value) })} className="field mt-1.5"/></label>
        </div>}
      </div>}
    </section>)}
    {!disabled && <button type="button" disabled={questions.length >= maxQuestions} onClick={() => setQuestions([...questions, blankQuestion()])} className="inline-flex items-center gap-2 rounded-lg border border-dashed border-indigo-300 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-40"><Plus size={14}/> Adicionar pergunta</button>}
    {disabled && questions.length === 0 && <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-sm text-slate-400">Esta revisão não possui perguntas.</div>}
  </div>;
}

function SectionEditor({ sections, setSections, allowSegmentation }: { sections: SectionDraft[]; setSections: (sections: SectionDraft[]) => void; allowSegmentation: boolean }) {
  const patchSection = (index: number, patch: Partial<SectionDraft>) => setSections(sections.map((section, i) => i === index ? { ...section, ...patch } : section));
  const moveSection = (index: number, offset: number) => {
    const target = index + offset;
    if (target < 0 || target >= sections.length) return;
    const reordered = [...sections];
    [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
    setSections(reordered);
  };
  const totalQuestions = sections.reduce((total, section) => total + section.questions.length, 0);

  return <div className="space-y-4">
    {sections.map((section, index) => <section key={section.id} className="rounded-2xl border border-indigo-100 bg-indigo-50/40 p-4 sm:p-5">
      <div className="mb-4 flex items-center justify-between gap-3"><h4 className="text-xs font-bold uppercase tracking-wider text-indigo-700">Seção {index + 1}</h4><div className="flex items-center gap-1">
        <button type="button" disabled={index === 0} onClick={() => moveSection(index, -1)} className="rounded-md px-2 py-1 text-xs text-slate-500 hover:bg-white disabled:opacity-30" aria-label="Mover seção para cima">↑</button>
        <button type="button" disabled={index === sections.length - 1} onClick={() => moveSection(index, 1)} className="rounded-md px-2 py-1 text-xs text-slate-500 hover:bg-white disabled:opacity-30" aria-label="Mover seção para baixo">↓</button>
        <button type="button" disabled={sections.length <= 1} onClick={() => setSections(sections.filter((_, i) => i !== index))} className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30" aria-label="Remover seção"><Trash2 size={15}/></button>
      </div></div>
      <div className="grid gap-3 md:grid-cols-2">
        <label className="text-xs font-medium text-slate-600">Título da seção<input required maxLength={200} value={section.title} onChange={(event) => patchSection(index, { title: event.target.value })} className="field mt-1.5" placeholder={`Seção ${index + 1}`}/></label>
        <label className="text-xs font-medium text-slate-600">Descrição da seção<textarea rows={1} maxLength={1000} value={section.description} onChange={(event) => patchSection(index, { description: event.target.value })} className="field mt-1.5 resize-y" placeholder="Contexto opcional"/></label>
      </div>
      <div className="mt-4"><QuestionEditor questions={section.questions} setQuestions={(questions) => patchSection(index, { questions })} allowSegmentation={allowSegmentation} maxQuestions={200 - totalQuestions + section.questions.length}/></div>
    </section>)}
    <button type="button" disabled={sections.length >= 50 || totalQuestions >= 200} onClick={() => setSections([...sections, { id: crypto.randomUUID(), title: `Seção ${sections.length + 1}`, description: "", questions: [] }])} className="inline-flex items-center gap-2 rounded-lg border border-dashed border-indigo-300 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-40"><Plus size={14}/> Adicionar seção</button>
  </div>;
}

function SurveyPreview({ title, description, sections, logoUrl, onClose }: {
  title: string; description: string; sections: Array<Pick<SectionDraft, "title" | "description" | "questions">>; logoUrl?: string | null; onClose: () => void;
}) {
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [answers, setAnswers] = useState<Record<number, unknown>>({});
  const [checked, setChecked] = useState(false);
  const field = "mt-3 w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none focus:border-indigo-400";
  const questions = sections.flatMap((section) => section.questions);
  const setAnswer = (i: number, v: unknown) => setAnswers((a) => ({ ...a, [i]: v }));
  const missing = (i: number) => {
    const v = answers[i];
    return v === undefined || v === "" || (Array.isArray(v) && v.length === 0) || (typeof v === "object" && v !== null && Object.keys(v).length === 0);
  };
  const missingCount = questions.filter((q, i) => q.required && missing(i)).length;

  const fieldFor = (q: QuestionDraft, i: number) => {
    const v = answers[i];
    const opts = q.options.filter((o) => o.trim());
    if (q.type === "NPS") return <div className="mt-4"><div className="grid grid-cols-6 gap-2 sm:grid-cols-11">{Array.from({length:11},(_,n)=><button key={n} type="button" onClick={()=>setAnswer(i,n)} className={`rounded-lg border py-3 text-sm font-semibold ${v===n?"border-indigo-600 bg-indigo-600 text-white":"border-slate-200 bg-white text-slate-600"}`}>{n}</button>)}</div><div className="mt-2 flex justify-between text-[11px] text-slate-400"><span>Pouco provável</span><span>Muito provável</span></div></div>;
    if (["CSAT","CES","SCALE"].includes(q.type)) {
      const min=q.minValue??1, max=q.maxValue??5, count=Math.min(50,Math.max(0,Math.floor(max-min)+1));
      return <div className="mt-4"><div className="flex flex-wrap gap-2">{Array.from({length:count},(_,n)=>min+n).map(n=><button key={n} type="button" onClick={()=>setAnswer(i,n)} className={`min-w-10 flex-1 rounded-lg border px-3 py-3 text-sm font-semibold ${v===n?"border-indigo-600 bg-indigo-600 text-white":"border-slate-200 bg-white text-slate-600"}`}>{n}</button>)}</div><div className="mt-2 flex justify-between text-[11px] text-slate-400"><span>{min}</span><span>{max}</span></div></div>;
    }
    if(q.type==="STAR_RATING") return <div className="mt-4 flex gap-2" role="group" aria-label="Avaliação por estrelas">{Array.from({length:Math.max(1,Math.min(10,(q.maxValue??5)-(q.minValue??1)+1))},(_,n)=>(q.minValue??1)+n).map(n=><button key={n} type="button" onClick={()=>setAnswer(i,n)} className={`text-2xl ${typeof v==="number"&&v>=n?"text-amber-400":"text-slate-300"}`} aria-label={`${n} estrela(s)`}>★</button>)}</div>;
    if(q.type==="YES_NO") return <div className="mt-3 flex gap-3">{["Sim","Não"].map(option=><button key={option} type="button" onClick={()=>setAnswer(i,option==="Sim")} className={`rounded-xl border px-5 py-3 text-sm ${v===(option==="Sim")?"border-indigo-600 bg-indigo-50 text-indigo-700":"border-slate-200 text-slate-600"}`}>{option}</button>)}</div>;
    if (q.type==="SINGLE_CHOICE" || q.type==="MULTIPLE_CHOICE") {
      const multi=q.type==="MULTIPLE_CHOICE", selected=Array.isArray(v)?v:[];
      return <div className="mt-3 space-y-2">{opts.map(o=>{const active=multi?selected.includes(o):v===o;return <label key={o} className="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-200 p-3 text-sm"><input type={multi?"checkbox":"radio"} name={`preview-${i}`} checked={active} onChange={e=>multi?setAnswer(i,e.target.checked?[...selected,o]:selected.filter(x=>x!==o)):setAnswer(i,o)}/>{o}</label>})}</div>;
    }
    if(q.type==="MULTIPLE_CHOICE_GRID"&&q.settings) {
      const gridValue=typeof v==="object"&&v!==null?v as Record<string, unknown>:{};
      return <div className="mt-3 overflow-x-auto"><table className="w-full border-collapse text-xs"><thead><tr><th className="p-2 text-left"/>{q.settings.columns.filter(Boolean).map(column=><th key={column} className="p-2 text-center">{column}</th>)}</tr></thead><tbody>{q.settings.rows.filter(Boolean).map(row=><tr key={row} className="border-t border-slate-200"><th className="p-2 text-left font-medium">{row}</th>{q.settings!.columns.filter(Boolean).map(column=>{const selected=Array.isArray(gridValue[row])?gridValue[row] as string[]:gridValue[row];return <td key={column} className="p-2 text-center"><input type={q.settings!.selectionMode==="SINGLE"?"radio":"checkbox"} name={`grid-${i}-${row}`} checked={q.settings!.selectionMode==="SINGLE"?selected===column:Array.isArray(selected)&&selected.includes(column)} onChange={event=>{const next={...gridValue,[row]:q.settings!.selectionMode==="SINGLE"?column:event.target.checked?[...(Array.isArray(selected)?selected:[]),column]:(Array.isArray(selected)?selected.filter(value=>value!==column):[])};setAnswer(i,next)}} aria-label={`${row}: ${column}`}/></td>})}</tr>)}</tbody></table></div>;
    }
    if(q.type==="DROPDOWN") return <select className={field} value={typeof v==="string"?v:""} onChange={e=>setAnswer(i,e.target.value)}><option value="">Selecione uma opção</option>{opts.map(o=><option key={o}>{o}</option>)}</select>;
    if(q.type==="NUMBER") return <input type="number" className={field} min={q.minValue??undefined} max={q.maxValue??undefined} value={v===undefined?"":String(v)} onChange={e=>setAnswer(i,e.target.value)} placeholder="Digite sua resposta"/>;
    if(q.type==="DATE") return <input type="date" className={field} value={typeof v==="string"?v:""} onChange={e=>setAnswer(i,e.target.value)}/>;
    if(q.type==="EMAIL") return <input type="email" className={field} value={typeof v==="string"?v:""} onChange={e=>setAnswer(i,e.target.value)} placeholder="nome@exemplo.com"/>;
    if(q.type==="TEXT_SHORT") return <input className={field} value={typeof v==="string"?v:""} onChange={e=>setAnswer(i,e.target.value)} placeholder="Digite sua resposta"/>;
    return <textarea rows={4} className={`${field} resize-y`} value={typeof v==="string"?v:""} onChange={e=>setAnswer(i,e.target.value)} placeholder="Escreva sua resposta..."/>;
  };

  return <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-2 sm:p-5" role="dialog" aria-modal="true" aria-label="Prévia da pesquisa">
    <div className="flex max-h-[96vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-6">
        <div><h2 className="text-sm font-bold text-slate-900">Prévia do formulário</h2><p className="mt-1 text-xs text-slate-500">Simulação · nenhuma resposta será registrada</p></div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={()=>setDevice("desktop")} className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs ${device==="desktop"?"border-indigo-200 bg-indigo-50 text-indigo-700":"border-slate-200 text-slate-500"}`}><Monitor size={14}/> Desktop</button>
          <button type="button" onClick={()=>setDevice("mobile")} className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs ${device==="mobile"?"border-indigo-200 bg-indigo-50 text-indigo-700":"border-slate-200 text-slate-500"}`}><Smartphone size={14}/> Celular</button>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Fechar"><X size={18}/></button>
        </div>
      </header>
      <div className="flex-1 overflow-y-auto bg-[#F6F7F9] p-3 sm:p-6"><div className={`mx-auto transition-all ${device==="mobile"?"max-w-[390px]":"max-w-2xl"}`}>
        <div className="mb-5 flex items-center justify-between">{logoUrl ? <Image src={logoUrl} alt="Logotipo da pesquisa" width={240} height={80} unoptimized className="max-h-12 max-w-[190px] object-contain"/> : <span className="text-lg font-bold text-slate-900">ALYNT</span>}<span className="text-[10px] tracking-widest text-slate-400">CUSTOMER INTELLIGENCE</span></div>
        <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm"><div className="h-2 bg-gradient-to-r from-indigo-500 via-blue-700 to-indigo-300"/><div className="p-5 sm:p-9">
          <span className="inline-flex rounded-full bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700">PESQUISA DE EXPERIÊNCIA</span>
          <h1 className="mt-5 text-2xl font-bold text-slate-900">{title.trim()||"Título da pesquisa"}</h1>
          {description.trim()&&<p className="mt-3 whitespace-pre-wrap text-sm leading-7 text-slate-600">{description}</p>}
          <div className="my-7 border-t border-slate-100"/>
          {questions.length===0?<div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-400">Adicione perguntas no editor para visualizar o formulário.</div>:
          <div className="space-y-6">{sections.map((section, sectionIndex)=><section key={`${section.title}-${sectionIndex}`}><h2 className="text-lg font-bold text-slate-800">{section.title||`Seção ${sectionIndex+1}`}</h2>{section.description&&<p className="mt-1 text-sm text-slate-500">{section.description}</p>}<div className="mt-3 space-y-5">{section.questions.map(q=>{const i=questions.indexOf(q);return <div key={i} className="rounded-2xl border border-slate-100 bg-[#F6F7F9]/70 p-4 sm:p-6"><div className="flex items-start gap-3"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-indigo-100 text-xs font-bold text-indigo-700">{i+1}</span><div className="min-w-0 flex-1"><h3 className="text-sm font-semibold leading-6 text-slate-800">{q.text.trim()||`Pergunta ${i+1}`}{q.required&&<span className="ml-1 text-rose-500">*</span>}</h3>{q.instructions&&<p className="mt-1 text-xs text-slate-500">{q.instructions}</p>}{fieldFor(q,i)}{checked&&q.required&&missing(i)&&<p className="mt-2 text-xs text-rose-600">Esta pergunta é obrigatória.</p>}</div></div></div>})}</div></section>)}
            {checked&&missingCount>0&&<div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{missingCount} pergunta(s) obrigatória(s) sem resposta.</div>}
            {checked&&missingCount===0&&<div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800"><strong>Simulação concluída!</strong><p className="mt-1">Nenhuma resposta foi registrada ou enviada.</p></div>}
            <button type="button" onClick={()=>setChecked(true)} className="w-full rounded-xl bg-indigo-600 px-6 py-4 text-sm font-semibold text-white hover:bg-indigo-700">Testar envio das respostas →</button>
            <p className="text-center text-xs text-slate-400">Esta é apenas uma simulação, sem gravação de dados.</p>
          </div>}
        </div></section><footer className="py-6 text-center text-xs text-slate-400">Pesquisa desenvolvida com tecnologia ALYNT</footer>
      </div></div>
    </div>
  </div>;
}

export default function SurveysWorkspace({ companies, activeCompanyId }: { companies: CompanyOption[]; activeCompanyId?: string }) {
  const canManageActiveCompany = companies.some((company) => company.companyId === activeCompanyId && manageable(company.role));
  const [surveys, setSurveys] = useState<SurveyListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SurveyDetail | null>(null);
  const [tab, setTab] = useState<Tab>("Visão geral");
  const [view, setView] = useState<"list" | "create" | "detail">("list");
  const [draft, setDraft] = useState<SurveyDraft>(emptyDraft);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreviewUrl, setLogoPreviewUrl] = useState<string | null>(null);
  const [logoRemovalRequested, setLogoRemovalRequested] = useState(false);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [cycleName, setCycleName] = useState("");
  const [cycleEnvironment, setCycleEnvironment] = useState<"TEST" | "PRODUCTION">("TEST");
  const [cycleFormName, setCycleFormName] = useState("");
  const [cycleStart, setCycleStart] = useState("");
  const [cycleEnd, setCycleEnd] = useState("");
  const [publicLinks, setPublicLinks] = useState<Record<string, string>>({});
  const [publicBusyFormId, setPublicBusyFormId] = useState<string | null>(null);
  const [clients, setClients] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedClientId, setSelectedClientId] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [importWarnings, setImportWarnings] = useState<string[]>([]);
  const [wordImported, setWordImported] = useState(false);
  const [importingWord, setImportingWord] = useState(false);
  const wordInputRef = useRef<HTMLInputElement>(null);
  const [analytics, setAnalytics] = useState<SurveyAnalytics | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState("");
  const [responseAudienceFilter, setResponseAudienceFilter] = useState<"all" | "CONSULTORIA" | "CLIENTE">("all");
  const [analyticsCycleFilter, setAnalyticsCycleFilter] = useState("all");

  useEffect(() => {
    if (!logoFile) {
      setLogoPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(logoFile);
    setLogoPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [logoFile]);

  const loadSurveys = useCallback(async () => {
    if (!activeCompanyId) {
      setSurveys([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError("");
    const query = `?companyId=${encodeURIComponent(activeCompanyId)}`;
    try {
      const response = await fetch(`/api/surveys${query}`, { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Não foi possível carregar pesquisas.");
      setSurveys(body.surveys as SurveyListItem[]);
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : "Não foi possível carregar pesquisas.");
    } finally {
      setLoading(false);
    }
  }, [activeCompanyId]);

  useEffect(() => { void loadSurveys(); }, [loadSurveys]);

  const loadDetail = useCallback(async (surveyId: string, companyId: string) => {
    const response = await fetch(`/api/surveys/${encodeURIComponent(surveyId)}?companyId=${encodeURIComponent(companyId)}`, { cache: "no-store" });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error ?? "Não foi possível abrir a pesquisa.");
    setDetail(body.survey as SurveyDetail);
  }, []);

  useEffect(() => {
    if (view !== "detail" || tab !== "Respostas" || !detail) return;
    let active = true;
    async function loadAnalytics() {
      setAnalyticsLoading(true);
      setAnalyticsError("");
      const params = new URLSearchParams({
        companyId: detail!.companyId,
        ...(responseAudienceFilter !== "all" ? { audience: responseAudienceFilter } : {}),
        ...(analyticsCycleFilter !== "all" ? { cycleId: analyticsCycleFilter } : {}),
      });
      try {
        const response = await fetch(`/api/surveys/${encodeURIComponent(detail!.id)}/responses?${params}`, { cache: "no-store" });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? "Não foi possível carregar as respostas.");
        if (active) setAnalytics(body as SurveyAnalytics);
      } catch (cause) {
        if (active) setAnalyticsError(cause instanceof Error ? cause.message : "Não foi possível carregar as respostas.");
      } finally {
        if (active) setAnalyticsLoading(false);
      }
    }
    void loadAnalytics();
    return () => { active = false; };
  }, [analyticsCycleFilter, detail, responseAudienceFilter, tab, view]);

  const openSurvey = async (survey: SurveyListItem) => {
    setSelectedId(survey.id);
    setLogoFile(null);
    setLogoRemovalRequested(false);
    setView("detail");
    setTab("Visão geral");
    setEditing(false);
    setError("");
    try { await loadDetail(survey.id, survey.companyId); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível abrir a pesquisa."); }
  };

  const refreshSelected = async () => {
    if (selectedId && detail) await loadDetail(selectedId, detail.companyId);
    await loadSurveys();
  };

  const filtered = surveys.filter((survey) => {
    const normalized = search.trim().toLocaleLowerCase();
    const revision = survey.revisions[0];
    const statusMatch = statusFilter === "all" || (statusFilter === "PUBLISHED" ? ["ACTIVE", "PAUSED"].includes(survey.status) : survey.status === statusFilter);
    return (!normalized || `${survey.name} ${survey.description ?? ""} ${survey.company.name}`.toLocaleLowerCase().includes(normalized))
      && (typeFilter === "all" || revision?.type === typeFilter)
      && statusMatch;
  });
  const counts = {
    total: filtered.length,
    drafts: filtered.filter((survey) => survey.status === "DRAFT").length,
    published: filtered.filter((survey) => ["ACTIVE", "PAUSED"].includes(survey.status)).length,
    cycles: filtered.reduce((sum, survey) => sum + survey._count.cycles, 0),
  };

  const detailRole = detail ? companies.find((company) => company.companyId === detail.companyId)?.role : undefined;
  const canManageDetail = detailRole ? manageable(detailRole) : false;
  const canDeleteDetail = detailRole === "ADMIN";
  const currentRevision = detail?.revisions[0];
  const canEdit = canManageDetail && detail?.status !== "ARCHIVED";
  const logoPreviewForDraft = logoFile
    ? logoPreviewUrl
    : logoRemovalRequested
      ? null
      : detail?.brandingLogoUrl ?? null;

  useEffect(() => {
    if (!detail || !canManageDetail || currentRevision?.type === "NPS") {
      setClients([]);
      return;
    }
    let active = true;
    fetch(`/api/companies/${encodeURIComponent(detail.companyId)}/clients`, { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? "Não foi possível carregar clientes.");
        if (active) setClients(body.clients.map((client: { id: string; name: string }) => ({ id: client.id, name: client.name })));
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Não foi possível carregar clientes.");
      });
    return () => { active = false; };
  }, [canManageDetail, currentRevision?.type, detail]);

  function startNew() {
    setDetail(null);
    setSelectedId(null);
    setDraft(emptyDraft());
    setLogoFile(null);
    setLogoRemovalRequested(false);
    setError("");
    setNotice("");
    setImportWarnings([]);
    setWordImported(false);
    setView("create");
  }

  function startEditing() {
    if (!detail || !currentRevision) return;
    setLogoFile(null);
    setLogoRemovalRequested(false);
    setDraft({
      name: detail.name,
      description: detail.description ?? "",
      type: currentRevision.type,
      targetAudience: currentRevision.targetAudience,
      sections: currentRevision.sections.length
        ? currentRevision.sections.map((section) => ({
            id: section.id,
            title: section.title,
            description: section.description ?? "",
            questions: section.questions.map(toEditorQuestion),
          }))
        : [{ id: crypto.randomUUID(), title: "Perguntas", description: "", questions: currentRevision.questions.map(toEditorQuestion) }],
    });
    setEditing(true);
    setImportWarnings([]);
    setWordImported(false);
    setNotice("");
    setError("");
  }

  function chooseLogo(file: File | undefined) {
    if (!file) return;
    const extension = file.name.toLowerCase().split(".").pop();
    const expectedTypes: Record<string, string[]> = {
      png: ["image/png"],
      jpg: ["image/jpeg", "image/jpg"],
      jpeg: ["image/jpeg", "image/jpg"],
      svg: ["image/svg+xml"],
    };
    if (!expectedTypes[extension ?? ""] || (file.type && !expectedTypes[extension ?? ""].includes(file.type))) {
      setLogoFile(null);
      setLogoRemovalRequested(false);
      setError("Selecione um arquivo PNG, JPG, JPEG ou SVG válido.");
      return;
    }
    if (file.size === 0 || file.size > 2 * 1024 * 1024) {
      setLogoFile(null);
      setLogoRemovalRequested(false);
      setError("O logotipo deve ter entre 1 byte e 2 MB.");
      return;
    }
    setLogoFile(file);
    setLogoRemovalRequested(false);
    setError("");
    setNotice("");
  }

  function changeDraftType(type: SurveyType) {
    setDraft({ ...draft, type });
    if (type === "NPS") {
      setLogoFile(null);
      setLogoRemovalRequested(false);
    }
  }

  async function persistLogoChanges(surveyId: string, companyId: string) {
    if (logoFile) {
      const formData = new FormData();
      formData.append("file", logoFile);
      const response = await fetch(`/api/surveys/${encodeURIComponent(surveyId)}/logo?companyId=${encodeURIComponent(companyId)}`, {
        method: "POST",
        body: formData,
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Não foi possível salvar o logotipo.");
      setLogoFile(null);
      setLogoRemovalRequested(false);
      return Boolean(body.cleanupWarning);
    }
    if (logoRemovalRequested) {
      const response = await fetch(`/api/surveys/${encodeURIComponent(surveyId)}/logo?companyId=${encodeURIComponent(companyId)}`, {
        method: "DELETE",
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Não foi possível remover o logotipo.");
      setLogoRemovalRequested(false);
      return Boolean(body.cleanupWarning);
    }
    return false;
  }

  async function importWordFile(file: File | undefined) {
    if (!file) return;
    if (!activeCompanyId) {
      setError("Selecione uma empresa antes de importar o formulário.");
      return;
    }
    if (!file.name.toLocaleLowerCase().endsWith(".docx")) {
      setError("Selecione um arquivo .docx.");
      return;
    }
    const hasExistingContent = draft.name.trim() || draft.sections.some((section) => section.questions.length > 0);
    if (hasExistingContent && !window.confirm("Importar este Word substituirá o conteúdo atual do editor. Deseja continuar?")) return;

    setImportingWord(true);
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const formData = new FormData();
      formData.append("file", file);
      const response = await fetch(`/api/surveys/import-word?companyId=${encodeURIComponent(activeCompanyId)}`, {
        method: "POST",
        body: formData,
      });
      const body = await response.json() as {
        error?: string;
        draft: { name: string; description: string | null; type: SurveyType; targetAudience: SurveyAudience | null; sections: Array<{ title: string; description: string | null; questions: ImportedQuestionDraft[] }> };
        warnings: string[];
      };
      if (!response.ok) throw new Error(body.error ?? "Não foi possível importar o documento Word.");
      setDraft({
        name: body.draft.name,
        description: body.draft.description ?? "",
        type: body.draft.type,
        targetAudience: body.draft.targetAudience,
        sections: body.draft.sections.map((section) => ({
          id: crypto.randomUUID(),
          title: section.title,
          description: section.description ?? "",
          questions: section.questions.map(toImportedQuestion),
        })),
      });
      setImportWarnings(body.warnings);
      setWordImported(true);
      setNotice("Conteúdo extraído para revisão. Nada foi salvo ou publicado; confira e ajuste cada seção e pergunta antes de salvar o rascunho.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível importar o documento Word.");
    } finally {
      setImportingWord(false);
      setBusy(false);
      if (wordInputRef.current) wordInputRef.current.value = "";
    }
  }

  async function saveNew(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const optionError = validateDraftOptions(draft);
    if (optionError) { setError(optionError); return; }
    setBusy(true); setError("");
    try {
      if (!activeCompanyId) throw new Error("Selecione uma empresa antes de criar a pesquisa.");
      const response = await fetch("/api/surveys", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ companyId: activeCompanyId, ...surveyDraftPayload(draft) }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Não foi possível criar a pesquisa.");
      const created = body.survey as { id: string; companyId: string };
      setSelectedId(created.id);
      await loadDetail(created.id, created.companyId);
      const cleanupWarning = await persistLogoChanges(created.id, created.companyId);
      await loadDetail(created.id, created.companyId);
      await loadSurveys();
      setView("detail"); setEditing(false); setTab("Visão geral");
      setNotice(cleanupWarning
        ? "Pesquisa criada; o logotipo foi salvo, mas a limpeza de uma versão anterior do arquivo requer revisão."
        : "Pesquisa criada em rascunho.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível criar a pesquisa.");
    } finally { setBusy(false); }
  }

  async function saveChanges(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail) return;
    const optionError = validateDraftOptions(draft);
    if (optionError) { setError(optionError); return; }
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/surveys/${encodeURIComponent(detail.id)}?companyId=${encodeURIComponent(detail.companyId)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(surveyDraftPayload(draft)) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Não foi possível salvar a revisão.");
      const cleanupWarning = await persistLogoChanges(detail.id, detail.companyId);
      setEditing(false);
      setNotice(cleanupWarning
        ? "Rascunho salvo; a limpeza de uma versão anterior do logotipo requer revisão."
        : "Rascunho da revisão salvo. A revisão publicada continua preservada.");
      await refreshSelected();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível salvar a revisão.");
    } finally { setBusy(false); }
  }

  async function publish() {
    if (!detail) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/surveys/${encodeURIComponent(detail.id)}/publish?companyId=${encodeURIComponent(detail.companyId)}`, { method: "POST" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Não foi possível publicar.");
      setNotice("Revisão publicada. Ciclos existentes continuam vinculados à revisão anterior.");
      await refreshSelected();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível publicar.");
    } finally { setBusy(false); }
  }

  async function archive() {
    if (!detail || !window.confirm("Arquivar esta pesquisa? O histórico e as respostas serão preservados.")) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/surveys/${encodeURIComponent(detail.id)}/archive?companyId=${encodeURIComponent(detail.companyId)}`, { method: "POST" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Não foi possível arquivar.");
      setView("list"); setDetail(null); setSelectedId(null); await loadSurveys();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível arquivar."); }
    finally { setBusy(false); }
  }

  async function deleteSurvey() {
    if (!detail || !canDeleteDetail) return;
    const confirmed = window.confirm(`Excluir permanentemente a pesquisa "${detail.name}"? Esta ação não poderá ser desfeita.`);
    if (!confirmed) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/surveys/${encodeURIComponent(detail.id)}?companyId=${encodeURIComponent(detail.companyId)}`, { method: "DELETE" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Não foi possível excluir a pesquisa.");
      setView("list"); setDetail(null); setSelectedId(null); setEditing(false);
      await loadSurveys();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível excluir a pesquisa.");
    } finally { setBusy(false); }
  }

  async function deleteCycle(cycle: CycleItem) {
    if (!detail || !canDeleteDetail) return;
    const confirmed = window.confirm(`Excluir permanentemente o ciclo "${cycle.name}"? Esta ação não poderá ser desfeita.`);
    if (!confirmed) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/surveys/${encodeURIComponent(detail.id)}/cycles/${encodeURIComponent(cycle.id)}?companyId=${encodeURIComponent(detail.companyId)}`, { method: "DELETE" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Não foi possível excluir o ciclo.");
      setNotice("Ciclo excluído permanentemente.");
      await refreshSelected();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível excluir o ciclo.");
    } finally { setBusy(false); }
  }

  async function createCycle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/surveys/${encodeURIComponent(detail.id)}/cycles?companyId=${encodeURIComponent(detail.companyId)}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: cycleName, environment: cycleEnvironment, formName: cycleFormName || undefined, startsAt: cycleStart || null, endsAt: cycleEnd || null }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Não foi possível criar o ciclo.");
      setCycleName(""); setCycleEnvironment("TEST"); setCycleFormName(""); setCycleStart(""); setCycleEnd(""); setNotice("Ciclo e formulário lógico criados. As fontes ainda não estão conectadas.");
      await refreshSelected();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível criar o ciclo."); }
    finally { setBusy(false); }
  }

  async function createDirectForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/surveys/${encodeURIComponent(detail.id)}/forms?companyId=${encodeURIComponent(detail.companyId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientId: selectedClientId || null }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Não foi possível criar o formulário.");
      setNotice("Formulário direto criado para a revisão publicada.");
      await refreshSelected();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível criar o formulário.");
    } finally { setBusy(false); }
  }

  async function updateCycleStatus(cycleId: string, status: CycleItem["status"]) {
    if (!detail) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/surveys/${encodeURIComponent(detail.id)}/cycles/${encodeURIComponent(cycleId)}?companyId=${encodeURIComponent(detail.companyId)}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Não foi possível atualizar o ciclo.");
      await refreshSelected();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível atualizar o ciclo."); }
    finally { setBusy(false); }
  }

  async function generatePublicLink(formId: string, replacingActive: boolean) {
    if (!detail) return;
    if (replacingActive && !window.confirm("Já existe um link público ativo. Gerar outro link invalidará o endereço anterior. Deseja continuar?")) return;

    setPublicBusyFormId(formId);
    setError("");
    setNotice("");

    try {
      const response = await fetch(`/api/survey-forms/${encodeURIComponent(formId)}/public?companyId=${encodeURIComponent(detail.companyId)}`, {
        method: "POST",
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Não foi possível gerar o link público.");

      setPublicLinks((current) => ({ ...current, [formId]: body.publicUrl }));
      setNotice("Link público gerado! Copie e guarde o endereço. Ele não poderá ser recuperado depois que esta tela for atualizada.");
      await refreshSelected();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível gerar o link público.");
    } finally {
      setPublicBusyFormId(null);
    }
  }

  async function copyPublicLink(formId: string) {
    const link = publicLinks[formId];
    if (!link) return;

    try {
      await navigator.clipboard.writeText(link);
      setNotice("Link público copiado para a área de transferência.");
      setError("");
    } catch {
      setError("Não foi possível copiar automaticamente. Selecione e copie o endereço exibido.");
    }
  }

  async function revokePublicLink(formId: string) {
    if (!detail) return;
    if (!window.confirm("Deseja revogar este link? Quem tiver o endereço não poderá mais responder à pesquisa.")) return;

    setPublicBusyFormId(formId);
    setError("");
    setNotice("");

    try {
      const response = await fetch(`/api/survey-forms/${encodeURIComponent(formId)}/public?companyId=${encodeURIComponent(detail.companyId)}`, {
        method: "DELETE",
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Não foi possível revogar o link.");

      setPublicLinks((current) => {
        const next = { ...current };
        delete next[formId];
        return next;
      });
      setNotice("Link público revogado com sucesso.");
      await refreshSelected();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível revogar o link.");
    } finally {
      setPublicBusyFormId(null);
    }
  }

  async function exportResponses() {
    if (!detail) return;
    setAnalyticsError("");
    try {
      const params = new URLSearchParams({
        companyId: detail.companyId,
        format: "csv",
        ...(responseAudienceFilter !== "all" ? { audience: responseAudienceFilter } : {}),
        ...(analyticsCycleFilter !== "all" ? { cycleId: analyticsCycleFilter } : {}),
      });
      const response = await fetch(`/api/surveys/${encodeURIComponent(detail.id)}/responses?${params}`);
      if (!response.ok) {
        const body = await response.json();
        throw new Error(body.error ?? "Não foi possível exportar as respostas.");
      }
      const fileUrl = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = fileUrl;
      link.download = `${detail.name.replace(/[^a-z0-9-_]/gi, "-").toLocaleLowerCase()}-respostas.csv`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(fileUrl), 1000);
    } catch (cause) {
      setAnalyticsError(cause instanceof Error ? cause.message : "Não foi possível exportar as respostas.");
    }
  }

  const renderEditor = (onSubmit: (event: FormEvent<HTMLFormElement>) => void) => <form onSubmit={onSubmit} className="space-y-6">
    <div className="flex flex-wrap justify-end gap-2">
      <input ref={wordInputRef} type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="hidden" onChange={(event) => void importWordFile(event.target.files?.[0])}/>
      <button type="button" disabled={busy} onClick={() => wordInputRef.current?.click()} className="button-secondary"><FilePlus2 size={15}/>{importingWord ? "Importando…" : "Importar formulário Word"}</button>
      <button type="button" onClick={() => setPreviewOpen(true)} className="button-secondary"><Eye size={15}/> Visualizar formulário</button>
    </div>
    {wordImported && <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
      <h3 className="text-sm font-semibold text-amber-900">Importação pendente de revisão</h3>
      <p className="mt-1 text-xs leading-5 text-amber-800">Confira o conteúdo extraído, corrija os tipos e alternativas e só então salve como rascunho. O arquivo original não foi armazenado e a pesquisa não foi publicada.</p>
      {importWarnings.length > 0 && <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-amber-900">{importWarnings.map((warning, index) => <li key={`${index}-${warning}`}>{warning}</li>)}</ul>}
    </div>}
    <div className="grid gap-4 md:grid-cols-2">
      <label className="block"><span className="mb-1.5 block text-xs font-medium text-slate-600">Nome da pesquisa</span><input required maxLength={200} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} className="field" placeholder="Ex.: Experiência pós-atendimento"/></label>
      <label className="block"><span className="mb-1.5 block text-xs font-medium text-slate-600">Tipo</span><select value={draft.type} onChange={(event) => changeDraftType(event.target.value as SurveyType)} className="field">{surveyTypes.map((type) => <option key={type} value={type}>{typeLabel[type]}</option>)}</select></label>
    </div>
    <label className="block max-w-md"><span className="mb-1.5 block text-xs font-medium text-slate-600">Público participante</span><select value={draft.targetAudience ?? ""} onChange={(event) => setDraft({ ...draft, targetAudience: event.target.value ? event.target.value as SurveyAudience : null, sections: event.target.value ? draft.sections : draft.sections.map((section) => ({ ...section, questions: section.questions.map((question) => ({ ...question, audience: "BOTH" })) })) })} className="field"><option value="">Não segmentada (pesquisas existentes)</option><option value="BOTH">Consultoria e cliente</option><option value="CONSULTORIA">Somente consultoria</option><option value="CLIENTE">Somente cliente</option></select><p className="mt-1 text-[11px] text-slate-500">Para pesquisas segmentadas, o formulário identificará o perfil do respondente antes de exibir as perguntas.</p></label>
    <label className="block"><span className="mb-1.5 block text-xs font-medium text-slate-600">Descrição</span><textarea rows={3} maxLength={4000} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} className="field resize-y" placeholder="Objetivo e contexto da pesquisa"/></label>
    {draft.type === "CUSTOM" && <section className="rounded-xl border border-slate-200 p-4">
      <div>
        <h3 className="text-sm font-semibold text-slate-800">Identidade visual da pesquisa</h3>
        <p className="mt-1 text-xs text-slate-500">Logotipo exclusivo desta pesquisa personalizada. PNG, JPG, JPEG ou SVG, até 2 MB.</p>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-4">
        <div className="grid h-20 min-w-36 place-items-center rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4">
          {logoPreviewForDraft
            ? <Image src={logoPreviewForDraft} alt="Prévia do logotipo da pesquisa" width={240} height={80} unoptimized className="max-h-14 max-w-48 object-contain"/>
            : <span className="text-xs font-semibold text-slate-500">Identidade visual ALYNT</span>}
        </div>
        <div className="flex flex-wrap gap-2">
          <label className="button-secondary cursor-pointer">
            <input
              type="file"
              accept="image/png,image/jpeg,image/svg+xml,.png,.jpg,.jpeg,.svg"
              className="sr-only"
              onChange={(event) => { chooseLogo(event.target.files?.[0]); event.currentTarget.value = ""; }}
            />
            {logoFile ? "Substituir logotipo" : "Enviar logotipo"}
          </label>
          {logoFile && <button type="button" onClick={() => setLogoFile(null)} className="button-secondary">Descartar arquivo</button>}
          {!logoFile && detail?.brandingLogoUrl && !logoRemovalRequested && <button type="button" onClick={() => setLogoRemovalRequested(true)} className="button-secondary text-rose-700">Remover logotipo</button>}
          {logoRemovalRequested && <button type="button" onClick={() => setLogoRemovalRequested(false)} className="button-secondary">Cancelar remoção</button>}
        </div>
      </div>
      {logoFile && <p className="mt-3 text-xs text-slate-500">Prévia local: {logoFile.name}. O arquivo só será enviado ao salvar.</p>}
      {logoRemovalRequested && <p className="mt-3 text-xs text-amber-700">O logotipo será removido ao salvar.</p>}
    </section>}
    <div><div className="mb-3 flex items-center justify-between"><div><h3 className="text-sm font-semibold text-slate-800">Seções e perguntas</h3><p className="mt-1 text-[11px] text-slate-500">Reordene as seções e perguntas pela posição no formulário.</p></div><span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-600">{draft.sections.reduce((total, section) => total + section.questions.length, 0)} pergunta(s) · {draft.sections.length} seção(ões)</span></div><SectionEditor sections={draft.sections} setSections={(sections) => setDraft({ ...draft, sections })} allowSegmentation={draft.targetAudience !== null}/></div>
    {error && <div role="alert" className="rounded-lg bg-rose-50 px-4 py-3 text-xs text-rose-700">{error}</div>}
    <div className="flex justify-end gap-2 border-t border-slate-100 pt-4"><button type="button" onClick={() => { setView(detail ? "detail" : "list"); setEditing(false); setLogoFile(null); setLogoRemovalRequested(false); setError(""); }} className="button-secondary">Cancelar</button><button disabled={busy || !draft.name.trim()} className="button-primary"><Save size={15}/>{busy ? "Salvando…" : "Salvar rascunho"}</button></div>
    {previewOpen && <SurveyPreview title={draft.name} description={draft.description} sections={draft.sections} logoUrl={draft.type === "CUSTOM" ? logoPreviewForDraft : null} onClose={() => setPreviewOpen(false)}/>}
  </form>;

  if (!activeCompanyId) return <section className="panel mx-auto max-w-2xl p-8 text-center"><h1 className="text-lg font-bold text-slate-900">Selecione uma empresa</h1><p className="mt-2 text-sm text-slate-500">Pesquisas e ciclos são independentes. Escolha EvolutionSoft ou Evolution MKT no seletor do cabeçalho para consultar um único contexto.</p></section>;

  if (view === "create") return <section className="mx-auto max-w-4xl">
    <button onClick={() => setView("list")} className="mb-5 inline-flex items-center gap-2 text-xs font-semibold text-slate-500 hover:text-slate-800"><ArrowLeft size={15}/> Voltar para pesquisas</button>
    <div className="panel p-6 md:p-8"><div className="mb-6"><div className="text-[10px] font-semibold uppercase tracking-[.16em] text-indigo-600">Nova pesquisa · rascunho</div><h1 className="mt-2 text-2xl font-bold text-slate-900">Configure a pesquisa</h1><p className="mt-1 text-sm text-slate-500">Defina o conteúdo e as perguntas. Nada será publicado até você confirmar.</p></div>{!canManageActiveCompany ? <p className="text-sm text-slate-500">Sua membership permite consultar pesquisas, mas não criar ou editar nesta empresa.</p> : renderEditor(saveNew)}</div>
  </section>;

  if (view === "detail" && selectedId) {
    const revision = currentRevision;
    return <section className="space-y-5">
      <button onClick={() => { setView("list"); setDetail(null); setSelectedId(null); setError(""); setNotice(""); }} className="inline-flex items-center gap-2 text-xs font-semibold text-slate-500 hover:text-slate-800"><ArrowLeft size={15}/> Todas as pesquisas</button>
      {!detail ? <div className="panel grid min-h-64 place-items-center p-8">{error ? <p className="text-sm text-rose-600">{error}</p> : <LoaderCircle className="animate-spin text-indigo-600"/>}</div> : <>
        <div className="panel overflow-hidden">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 p-6">
            <div><div className="mb-2 flex flex-wrap items-center gap-2">{statusPill(detail.status)}<span className="rounded-full bg-indigo-50 px-2.5 py-1 text-[10px] font-semibold text-indigo-700">{revision ? typeLabel[revision.type] : "Sem revisão"}</span>{revision?.targetAudience && <span className="rounded-full bg-sky-50 px-2.5 py-1 text-[10px] font-semibold text-sky-700">{audienceLabel[revision.targetAudience]}</span>}<span className="text-[11px] text-slate-400">{detail.company.name}</span></div><h1 className="text-2xl font-bold text-slate-900">{detail.name}</h1><p className="mt-1 max-w-3xl text-sm text-slate-500">{detail.description || "Sem descrição."}</p></div>
            <div className="flex flex-wrap gap-2">
              {canManageDetail && detail.status !== "ARCHIVED" && <>
                {revision?.status === "DRAFT" && <button disabled={busy} onClick={publish} className="button-primary"><Send size={14}/> Publicar revisão</button>}
                {revision?.status === "PUBLISHED" && !editing && <button onClick={startEditing} className="button-secondary"><FilePlus2 size={15}/> Criar nova revisão</button>}
                {!editing && <button disabled={busy} onClick={archive} className="button-secondary text-rose-600"><Archive size={14}/> Arquivar</button>}
              </>}
              {canDeleteDetail && <button type="button" disabled={busy} onClick={deleteSurvey} className="button-secondary text-rose-700"><Trash2 size={14}/> Excluir permanentemente</button>}
            </div>
          </div>
          <div className="flex gap-1 overflow-x-auto border-b border-slate-100 px-4">{(["Visão geral", "Perguntas", "Ciclos", "Integrações", "Respostas"] as Tab[]).map((item) => <button key={item} onClick={() => { setTab(item); setError(""); }} className={`whitespace-nowrap border-b-2 px-4 py-3 text-xs font-semibold ${tab === item ? "border-indigo-600 text-indigo-700" : "border-transparent text-slate-500 hover:text-slate-800"}`}>{item === "Ciclos" && revision?.type !== "NPS" ? "Publicação e histórico" : item}</button>)}</div>
          <div className="p-5 md:p-6">
            {notice && <div className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-xs text-emerald-700">{notice}<button onClick={() => setNotice("")} className="float-right"><X size={14}/></button></div>}
            {error && <div role="alert" className="mb-4 rounded-lg bg-rose-50 px-4 py-3 text-xs text-rose-700">{error}</div>}
            {tab === "Visão geral" && <div className="grid gap-4 md:grid-cols-4">
              {[{ label: "Revisão atual", value: revision ? `v${revision.version} · ${revision.status === "DRAFT" ? "rascunho" : "publicada"}` : "—" }, { label: "Público participante", value: revision?.targetAudience ? audienceLabel[revision.targetAudience] : "Não segmentado" }, { label: "Perguntas", value: revision?.questions.length ?? 0 }, { label: "Ciclos", value: detail.cycles.length }].map((item) => <div key={item.label} className="rounded-xl border border-slate-200 p-4"><div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{item.label}</div><div className="mt-2 text-lg font-bold text-slate-800">{item.value}</div></div>)}
              <div className="rounded-xl border border-slate-200 p-4 md:col-span-4"><div className="grid gap-4 sm:grid-cols-3"><div><div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Criada em</div><div className="mt-1 text-sm text-slate-700">{formatDate(detail.createdAt)}</div></div><div><div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Publicada em</div><div className="mt-1 text-sm text-slate-700">{formatDate(detail.revisions.find((item) => item.status === "PUBLISHED")?.publishedAt)}</div></div><div><div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Atualizada em</div><div className="mt-1 text-sm text-slate-700">{formatDate(detail.updatedAt)}</div></div></div></div>
              {revision?.status === "DRAFT" && <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs leading-5 text-amber-800 md:col-span-3">Esta revisão ainda é um rascunho. Publique-a para habilitar ciclos vinculados à versão atual.</div>}
            </div>}
            {tab === "Perguntas" && (editing ? renderEditor(saveChanges) : <div className="space-y-3">
              <div className="flex justify-end">
                <button type="button" onClick={() => setPreviewOpen(true)} className="button-secondary"><Eye size={15}/> Visualizar formulário</button>
              </div>
              {previewOpen && revision && <SurveyPreview
                title={revision.title || detail.name}
                description={revision.description || detail.description || ""}
                logoUrl={revision.type === "CUSTOM" ? detail.brandingLogoUrl : null}
                sections={revision.sections.length
                  ? revision.sections.map((section) => ({ title: section.title, description: section.description ?? "", questions: section.questions.map(toEditorQuestion) }))
                  : [{ title: "Perguntas", description: "", questions: revision.questions.map(toEditorQuestion) }]}
                onClose={() => setPreviewOpen(false)}
              />}
              {revision?.questions.map((question, index) => <div key={question.id} className="flex gap-3 rounded-xl border border-slate-200 p-4"><div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-indigo-50 text-xs font-bold text-indigo-700">{index + 1}</div><div className="min-w-0 flex-1"><div className="font-medium text-slate-800">{question.text}</div><div className="mt-2 flex flex-wrap gap-2"><span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] text-slate-600">{questionLabel[question.type]}</span><span className="rounded-full bg-indigo-50 px-2 py-1 text-[10px] text-indigo-700">{audienceLabel[question.audience]}</span>{question.required && <span className="rounded-full bg-rose-50 px-2 py-1 text-[10px] text-rose-700">Obrigatória</span>}</div></div></div>)}
              {!revision?.questions.length && <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-sm text-slate-400">Nenhuma pergunta nesta revisão.</div>}
              {canEdit && revision?.status === "DRAFT" && <button onClick={startEditing} className="button-secondary mt-2"><Save size={14}/> Editar rascunho</button>}
              {!canEdit && <p className="text-xs text-slate-400">A revisão publicada é somente leitura. Use “Criar nova revisão” para preparar alterações.</p>}
            </div>)}
            {tab === "Ciclos" && revision && <div className="space-y-5">
              {revision.type !== "NPS" && detail.cycles.length > 0 && <div className="rounded-xl border border-amber-100 bg-amber-50/60 p-4 text-xs leading-5 text-amber-800">Esta pesquisa não NPS não cria novos ciclos. {detail.cycles.length} ciclo(s) legado(s) e seus vínculos históricos continuam preservados abaixo.</div>}
              {canManageDetail && detail.status !== "ARCHIVED" && revision?.type === "NPS" && revision.status === "PUBLISHED" && <form onSubmit={createCycle} className="grid gap-3 rounded-xl border border-indigo-100 bg-indigo-50/50 p-4 md:grid-cols-[1.2fr_1fr_1.2fr_1fr_1fr_auto] md:items-end">
                <label className="text-xs font-medium text-slate-600">Nome do ciclo<input required value={cycleName} onChange={(event) => setCycleName(event.target.value)} className="field mt-1.5" placeholder="Ex.: NPS Dezembro/2026"/></label>
                <label className="text-xs font-medium text-slate-600">Ambiente<select required value={cycleEnvironment} onChange={(event) => setCycleEnvironment(event.target.value as "TEST" | "PRODUCTION")} className="field mt-1.5"><option value="TEST">Homologação</option><option value="PRODUCTION">Produção</option></select></label>
                <label className="text-xs font-medium text-slate-600">Formulário lógico<input value={cycleFormName} onChange={(event) => setCycleFormName(event.target.value)} className="field mt-1.5" placeholder="Se vazio, usa o nome do ciclo"/></label>
                <label className="text-xs font-medium text-slate-600">Data inicial<input type="date" value={cycleStart} onChange={(event) => setCycleStart(event.target.value)} className="field mt-1.5"/></label>
                <label className="text-xs font-medium text-slate-600">Data final<input type="date" value={cycleEnd} onChange={(event) => setCycleEnd(event.target.value)} className="field mt-1.5"/></label>
                <button disabled={busy} className="button-primary"><Plus size={14}/> Criar ciclo</button>
              </form>}
              {revision.type === "NPS" && revision.status !== "PUBLISHED" && detail.status !== "ARCHIVED" && <div className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">Publique uma revisão NPS antes de criar ciclos.</div>}
              <div className="overflow-hidden rounded-xl border border-slate-200"><table className="w-full text-left"><thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-400"><tr><th className="px-4 py-3">Ciclo</th><th className="px-4 py-3">Ambiente</th><th className="px-4 py-3">Formulário lógico</th><th className="px-4 py-3">Fontes</th><th className="px-4 py-3">Período</th><th className="px-4 py-3">Revisão</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Link público</th>{canDeleteDetail && <th className="px-4 py-3 text-right">Ações</th>}</tr></thead><tbody>{detail.cycles.map((cycle) => <tr key={cycle.id} className="border-t border-slate-100 text-xs"><td className="px-4 py-3 font-semibold text-slate-800">{cycle.name}</td><td className="px-4 py-3">{cycle.environment ? <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${cycle.environment === "PRODUCTION" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>{cycleEnvironmentLabel[cycle.environment]}</span> : <span className="text-slate-400">Não classificado</span>}</td><td className="px-4 py-3 text-slate-600">{cycle.form?.name ?? "Formulário pendente"}</td><td className="px-4 py-3 text-slate-500">{cycle.form?.sources.length ? cycle.form.sources.map((source) => <div key={source.id} className="mb-1 last:mb-0">{sourceLabel[source.sourceType]} · {sourceStatusLabel[source.status]}</div>) : "Sem fontes configuradas"}</td><td className="px-4 py-3 text-slate-500">{formatDate(cycle.startsAt)} – {formatDate(cycle.endsAt)}</td><td className="px-4 py-3 text-slate-500">v{detail.revisions.find((item) => item.id === cycle.revisionId)?.version ?? "—"}</td><td className="px-4 py-3">{canManageDetail && cycle.status !== "ARCHIVED" ? <select value={cycle.status} disabled={busy} onChange={(event) => updateCycleStatus(cycle.id, event.target.value as CycleItem["status"])} className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs">{Object.entries(cycleStatusLabel).filter(([value]) => value !== "ARCHIVED").map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select> : <span className="text-slate-600">{cycleStatusLabel[cycle.status]}</span>}</td><td className="px-4 py-3"><div className="min-w-[190px] space-y-2">{cycle.form ? (() => { const form = cycle.form; const linkActive = Boolean(form.publicPublishedAt && !form.publicRevokedAt && form.status !== "ARCHIVED"); const currentLink = publicLinks[form.id]; return <><div className="text-[11px]">{linkActive ? <span className="font-semibold text-emerald-700">● Link ativo</span> : <span className="text-slate-400">Sem link ativo</span>}</div>{currentLink && <div className="space-y-1"><input readOnly value={currentLink} onFocus={(event) => event.currentTarget.select()} className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 text-[10px] text-slate-600"/><div className="flex gap-2"><a href={currentLink} target="_blank" rel="noreferrer" className="text-[10px] font-semibold text-indigo-600 underline">Abrir</a><button type="button" onClick={() => void copyPublicLink(form.id)} className="text-[10px] font-semibold text-indigo-600"><Copy size={11} className="mr-1 inline"/>Copiar</button></div></div>}{linkActive && !currentLink && <p className="text-[10px] leading-4 text-slate-400">O endereço original não fica armazenado. Gere outro para obter uma nova URL.</p>}{canManageDetail && cycle.status === "OPEN" && detail.status !== "ARCHIVED" && <div className="flex flex-wrap gap-2"><button type="button" disabled={publicBusyFormId === form.id} onClick={() => void generatePublicLink(form.id, linkActive)} className="text-[10px] font-semibold text-indigo-600 disabled:opacity-50">{publicBusyFormId === form.id ? "Aguarde…" : linkActive ? "Gerar novo link" : "Gerar link público"}</button>{linkActive && <button type="button" disabled={publicBusyFormId === form.id} onClick={() => void revokePublicLink(form.id)} className="text-[10px] font-semibold text-rose-600 disabled:opacity-50">Revogar</button>}</div>}</>; })() : <span className="text-slate-400">Formulário pendente</span>}</div></td>{canDeleteDetail && <td className="px-4 py-3 text-right"><button type="button" title="Excluir ciclo permanentemente" aria-label={`Excluir ciclo ${cycle.name}`} disabled={busy} onClick={() => void deleteCycle(cycle)} className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"><Trash2 size={15}/></button></td>}</tr>)}{detail.cycles.length === 0 && <tr><td colSpan={canDeleteDetail ? 9 : 8} className="p-10 text-center text-sm text-slate-400">Ainda não há ciclos nesta pesquisa.</td></tr>}</tbody></table></div>
            </div>}
            {tab === "Ciclos" && revision && revision.type !== "NPS" && <div className="space-y-5">
              <div className="rounded-xl border border-sky-100 bg-sky-50/60 p-4 text-xs leading-5 text-sky-800">Pesquisas não NPS são publicadas diretamente, sem ciclos. O formulário pode ser reutilizado para toda a empresa ou criado especificamente para um cliente.</div>
              {canManageDetail && detail.status !== "ARCHIVED" && revision.status === "PUBLISHED" && <form onSubmit={createDirectForm} className="flex flex-wrap items-end gap-3 rounded-xl border border-indigo-100 bg-indigo-50/50 p-4">
                <label className="min-w-[220px] flex-1 text-xs font-medium text-slate-600">Associar ao cliente (opcional)<select value={selectedClientId} onChange={(event) => setSelectedClientId(event.target.value)} className="field mt-1.5"><option value="">Formulário geral da empresa</option>{clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}</select></label>
                <button disabled={busy || detail.forms.some((form) => (form.clientId ?? "") === selectedClientId)} className="button-primary"><Plus size={14}/> Criar formulário direto</button>
              </form>}
              {revision.status !== "PUBLISHED" && <div className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">Publique a revisão antes de gerar links diretos.</div>}
              <div className="space-y-3">{detail.forms.map((form) => {
                const linkActive = Boolean(form.publicPublishedAt && !form.publicRevokedAt && form.status !== "ARCHIVED");
                const currentLink = publicLinks[form.id];
                return <div key={form.id} className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-slate-200 p-4">
                  <div className="min-w-[180px] flex-1"><div className="font-semibold text-slate-800">{form.name}</div><div className="mt-1 text-[11px] text-slate-500">{form.client?.name ?? "Formulário geral da empresa"} · {linkActive ? <span className="font-semibold text-emerald-700">Link ativo</span> : "Sem link ativo"}</div></div>
                  <div className="min-w-[220px] flex-1 space-y-2">
                    {currentLink && <><input readOnly value={currentLink} onFocus={(event) => event.currentTarget.select()} className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 text-[10px] text-slate-600"/><div className="flex gap-3"><a href={currentLink} target="_blank" rel="noreferrer" className="text-[10px] font-semibold text-indigo-600 underline">Abrir</a><button type="button" onClick={() => void copyPublicLink(form.id)} className="text-[10px] font-semibold text-indigo-600"><Copy size={11} className="mr-1 inline"/>Copiar</button></div></>}
                    {linkActive && !currentLink && <p className="text-[10px] text-slate-400">O endereço original não fica armazenado. Gere outro para obter uma nova URL.</p>}
                    {canManageDetail && detail.status !== "ARCHIVED" && revision.status === "PUBLISHED" && <div className="flex flex-wrap gap-3"><button type="button" disabled={publicBusyFormId === form.id} onClick={() => void generatePublicLink(form.id, linkActive)} className="text-[10px] font-semibold text-indigo-600 disabled:opacity-50">{publicBusyFormId === form.id ? "Aguarde…" : linkActive ? "Gerar novo link" : "Gerar link público"}</button>{linkActive && <button type="button" disabled={publicBusyFormId === form.id} onClick={() => void revokePublicLink(form.id)} className="text-[10px] font-semibold text-rose-600 disabled:opacity-50">Revogar</button>}</div>}
                  </div>
                </div>;
              })}
              {detail.forms.length === 0 && <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-sm text-slate-400">Nenhum formulário direto nesta revisão.</div>}</div>
            </div>}
            {tab === "Integrações" && <div className="rounded-xl border border-dashed border-slate-200 p-10 text-center"><Layers3 className="mx-auto text-indigo-500" size={24}/><h3 className="mt-3 text-sm font-semibold text-slate-800">Integrações por ciclo</h3><p className="mx-auto mt-2 max-w-lg text-xs leading-5 text-slate-500">O modelo permite associar várias integrações a cada ciclo. A configuração Google Forms/Sheets será implementada em uma fase posterior; nenhuma integração fictícia foi criada.</p><div className="mt-4 text-[11px] text-slate-400">{detail.cycles.reduce((sum, cycle) => sum + cycle._count.integrations, 0)} integrações associadas aos ciclos atuais</div></div>}
            {tab === "Respostas" && <div className="space-y-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div><h2 className="text-sm font-semibold text-slate-800">Análise das respostas</h2><p className="mt-1 text-xs text-slate-500">Conteúdo acessível somente a membros autorizados da empresa.</p></div>
                <button type="button" onClick={() => void exportResponses()} className="button-secondary"><Download size={14}/> Exportar CSV</button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-medium text-slate-600">Ciclo<select value={analyticsCycleFilter} onChange={(event) => setAnalyticsCycleFilter(event.target.value)} className="field mt-1.5"><option value="all">Todos os ciclos</option>{detail.cycles.map((cycle) => <option key={cycle.id} value={cycle.id}>{cycle.name}</option>)}</select></label>
                <label className="text-xs font-medium text-slate-600">Público respondente<select value={responseAudienceFilter} onChange={(event) => setResponseAudienceFilter(event.target.value as typeof responseAudienceFilter)} className="field mt-1.5"><option value="all">Todos os públicos</option><option value="CONSULTORIA">Consultoria</option><option value="CLIENTE">Cliente</option></select></label>
              </div>
              {analyticsError && <div role="alert" className="rounded-lg bg-rose-50 px-4 py-3 text-xs text-rose-700">{analyticsError}</div>}
              {analyticsLoading ? <div className="grid min-h-40 place-items-center text-sm text-slate-400"><LoaderCircle className="animate-spin text-indigo-600"/></div> : analytics && <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-slate-200 p-4"><div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Participantes</div><div className="mt-1 text-2xl font-bold text-slate-900">{analytics.totalParticipants}</div></div>
                  <div className="rounded-xl border border-slate-200 p-4"><div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Respostas registradas</div><div className="mt-1 text-2xl font-bold text-slate-900">{analytics.totalAnswers}</div></div>
                </div>
                <section className="rounded-xl border border-slate-200 p-4">
                  <h3 className="text-xs font-semibold text-slate-800">Participação por público</h3>
                  <div className="mt-3 flex flex-wrap gap-2">{analytics.participationByAudience.length ? analytics.participationByAudience.map((item) => <span key={item.audience} className="rounded-full bg-indigo-50 px-3 py-1.5 text-xs text-indigo-700">{item.audience === "NÃO_IDENTIFICADO" ? "Não identificado" : audienceLabel[item.audience as SurveyAudience]} · {item.count}</span>) : <span className="text-xs text-slate-400">Ainda não há participantes neste filtro.</span>}</div>
                </section>
                <div className="space-y-4">{analytics.questions.map((question) => {
                  const maxCount = Math.max(1, ...question.objectiveDistribution.map((item) => item.count));
                  return <section key={question.id} className="rounded-xl border border-slate-200 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="text-sm font-semibold text-slate-800">{question.text}</h3><p className="mt-1 text-[11px] text-slate-500">{questionLabel[question.type]} · {audienceLabel[question.audience]} · {question.answerCount} resposta(s)</p></div><BarChart3 size={16} className="text-indigo-500"/></div>
                    {question.objectiveDistribution.length > 0 && <div className="mt-4 space-y-2">{question.objectiveDistribution.map((item) => <div key={item.value} className="grid grid-cols-[minmax(0,1fr)_2fr_auto] items-center gap-3 text-xs"><span className="truncate text-slate-600">{item.value}</span><span className="h-2 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full bg-indigo-500" style={{ width: `${(item.count / maxCount) * 100}%` }}/></span><span className="w-8 text-right font-medium text-slate-600">{item.count}</span></div>)}</div>}
                    {question.textResponses.length > 0 && <div className="mt-4 space-y-2">{question.textResponses.map((answer, index) => <blockquote key={`${question.id}-${index}`} className="rounded-lg bg-slate-50 p-3 text-xs leading-5 text-slate-700"><p>{typeof answer.value === "string" ? answer.value : JSON.stringify(answer.value)}</p><footer className="mt-2 text-[10px] text-slate-400">{answer.audience ? audienceLabel[answer.audience] : "Público não identificado"} · {formatDate(answer.submittedAt)}</footer></blockquote>)}</div>}
                    {question.answerCount === 0 && <p className="mt-3 text-xs text-slate-400">Nenhuma resposta para esta pergunta.</p>}
                  </section>;
                })}</div>
              </>}
            </div>}
          </div>
        </div>
      </>}
    </section>;
  }

  return <section className="space-y-6">
    <div className="flex flex-wrap items-end justify-between gap-4"><div><div className="mb-2 text-[10px] font-semibold uppercase tracking-[.16em] text-indigo-600">GESTÃO DE PESQUISAS</div><h1 className="text-2xl font-bold tracking-tight text-slate-900">Pesquisas</h1><p className="mt-1 text-sm text-slate-500">Configure revisões, perguntas e ciclos por empresa.</p></div>{canManageActiveCompany && <button onClick={startNew} className="button-primary"><Plus size={15}/> Nova pesquisa</button>}</div>
    {loadError && <div role="alert" className="rounded-lg bg-rose-50 px-4 py-3 text-xs text-rose-700">{loadError}</div>}
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {[{ label: "Pesquisas encontradas", value: counts.total, icon: ClipboardList }, { label: "Em rascunho", value: counts.drafts, icon: FilePlus2 }, { label: "Publicadas", value: counts.published, icon: Send }, { label: "Ciclos", value: counts.cycles, icon: CalendarDays }].map((card) => <div key={card.label} className="panel flex items-center gap-3 p-4"><div className="rounded-xl bg-indigo-50 p-2.5 text-indigo-600"><card.icon size={17}/></div><div><div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{card.label}</div><div className="mt-1 text-xl font-bold text-slate-900">{card.value}</div></div></div>)}
    </div>
    <div className="panel overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-slate-100 p-4 lg:flex-row lg:items-center">
        <label className="relative min-w-[220px] flex-1"><Search className="absolute left-3 top-2.5 text-slate-400" size={15}/><input value={search} onChange={(event) => setSearch(event.target.value)} className="field pl-9" placeholder="Buscar por nome ou descrição"/></label>
        <select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)} className="field lg:w-44"><option value="all">Todos os tipos</option>{surveyTypes.map((type) => <option key={type} value={type}>{typeLabel[type]}</option>)}</select>
        <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="field lg:w-44"><option value="all">Todos os status</option><option value="DRAFT">Rascunho</option><option value="PUBLISHED">Publicada</option><option value="ARCHIVED">Arquivada</option></select>
      </div>
      <div className="overflow-x-auto"><table className="w-full min-w-[850px] text-left"><thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-400"><tr><th className="px-5 py-3 font-semibold">Pesquisa</th><th className="px-5 py-3 font-semibold">Empresa</th><th className="px-5 py-3 font-semibold">Tipo</th><th className="px-5 py-3 font-semibold">Perguntas</th><th className="px-5 py-3 font-semibold">Ciclos</th><th className="px-5 py-3 font-semibold">Status</th><th className="px-5 py-3 font-semibold">Atualizada</th><th className="px-4 py-3"/></tr></thead><tbody>
        {loading ? <tr><td colSpan={8} className="p-12 text-center text-sm text-slate-400"><LoaderCircle className="mx-auto mb-2 animate-spin" size={18}/>Carregando pesquisas…</td></tr>
          : filtered.map((survey) => <tr key={survey.id} onClick={() => void openSurvey(survey)} className="cursor-pointer border-t border-slate-100 text-xs hover:bg-slate-50/80"><td className="px-5 py-4"><div className="font-semibold text-slate-800">{survey.name}</div><div className="mt-1 max-w-xs truncate text-[11px] text-slate-400">{survey.description || "Sem descrição"}</div></td><td className="px-5 py-4 text-slate-600">{survey.company.name}</td><td className="px-5 py-4">{survey.revisions[0] ? <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-[10px] font-semibold text-indigo-700">{typeLabel[survey.revisions[0].type]}</span> : "—"}</td><td className="px-5 py-4 text-slate-600">{survey.revisions[0]?._count.questions ?? 0}</td><td className="px-5 py-4 text-slate-600">{survey._count.cycles}</td><td className="px-5 py-4">{statusPill(survey.status)}</td><td className="px-5 py-4 text-slate-500">{formatDate(survey.updatedAt)}</td><td className="px-4 py-4 text-slate-400"><ChevronRight size={15}/></td></tr>)}
        {!loading && filtered.length === 0 && <tr><td colSpan={8} className="p-12 text-center"><HelpCircle className="mx-auto mb-2 text-slate-300" size={22}/><div className="text-sm font-medium text-slate-600">Nenhuma pesquisa encontrada</div><p className="mt-1 text-xs text-slate-400">Ajuste os filtros ou crie uma pesquisa para esta empresa.</p>{canManageActiveCompany && <button onClick={startNew} className="mt-4 text-xs font-semibold text-indigo-700">Criar pesquisa</button>}</td></tr>}
        </tbody></table></div>
      <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3 text-[10px] text-slate-400"><span>{filtered.length} registro(s) · escopo limitado às suas memberships</span><button onClick={() => void loadSurveys()} disabled={loading} className="font-semibold text-indigo-600 disabled:opacity-40">Atualizar</button></div>
    </div>
    {companies.length === 0 && <div className="panel p-6 text-center text-sm text-slate-500">Nenhuma empresa acessível nesta sessão.</div>}
  </section>;
}

