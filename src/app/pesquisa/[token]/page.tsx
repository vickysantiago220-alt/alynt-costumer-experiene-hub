"use client";

import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Image from "next/image";

type Question = {
  id: string;
  text: string;
  type: string;
  required: boolean;
  position: number;
  minValue: number | null;
  maxValue: number | null;
  options: unknown;
};

type PublicForm = {
  title: string;
  surveyName: string;
  description: string | null;
  questions: Question[];
};

export default function PublicSurveyPage() {
  const params = useParams<{ token: string }>();
  const token = params.token;

  const [form, setForm] = useState<PublicForm | null>(null);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const submissionKey = useRef<string | null>(null);

  useEffect(() => {
    let active = true;

    async function loadForm() {
      try {
        const response = await fetch(
          `/api/public-surveys/${encodeURIComponent(token)}`
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || "Não foi possível carregar a pesquisa.");
        }

        if (active) setForm(data);
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Não foi possível carregar esta pesquisa."
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadForm();

    return () => {
      active = false;
    };
  }, [token]);

  function updateAnswer(questionId: string, value: unknown) {
    setAnswers((current) => ({
      ...current,
      [questionId]: value,
    }));
  }

  function optionsFor(question: Question): string[] {
    return Array.isArray(question.options)
      ? question.options.filter(
          (option): option is string => typeof option === "string"
        )
      : [];
  }

  function getVisibleQuestions(questions: Question[]) {
    if (form?.surveyName !== "Customer Experience Report 2026") {
      return questions;
    }

    const seen = new Set<string>();

    return questions.filter((question) => {
      const normalizedText = question.text
        .trim()
        .replace(/\s+/g, " ")
        .toLocaleLowerCase();

      if (seen.has(normalizedText)) {
        return false;
      }

      seen.add(normalizedText);
      return true;
    });
  }

  const visibleQuestions = getVisibleQuestions(form?.questions ?? []);
  function renderQuestion(question: Question) {
    const value = answers[question.id];
    const fieldClass =
      "w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-800 outline-none transition focus:border-[#2563FF] focus:ring-4 focus:ring-[#2563FF]/10";

    if (question.type === "NPS") {
      return (
        <div className="mt-5">
          <div className="grid grid-cols-6 gap-2 sm:grid-cols-11">
            {Array.from({ length: 11 }, (_, index) => (
              <button
                key={index}
                type="button"
                onClick={() => updateAnswer(question.id, index)}
                className={`flex h-11 items-center justify-center rounded-xl border text-sm font-semibold transition ${
                  value === index
                    ? "border-[#2563FF] bg-[#2563FF] text-white shadow-md shadow-[#BFD1FF]"
                    : "border-slate-200 bg-white text-slate-600 hover:border-[#6590FF] hover:bg-[#EEF3FF]"
                }`}
              >
                {index}
              </button>
            ))}
          </div>
          <div className="mt-3 flex justify-between text-xs text-slate-400">
            <span>Pouco provável</span>
            <span>Muito provável</span>
          </div>
        </div>
      );
    }

    if (["CSAT", "CES", "SCALE"].includes(question.type)) {
      const minValue = question.minValue ?? 1;
      const maxValue = question.maxValue ?? 5;
      const scaleValues = Array.from(
        { length: Math.max(0, Math.floor(maxValue - minValue) + 1) },
        (_, index) => minValue + index
      );

      return (
        <div className="mt-5">
          <div className="flex flex-wrap gap-2">
            {scaleValues.map((number) => (
              <button
                key={number}
                type="button"
                aria-pressed={value === number}
                aria-label={`Selecionar nota ${number}`}
                onClick={() => updateAnswer(question.id, number)}
                className={`flex h-12 min-w-12 flex-1 items-center justify-center rounded-xl border px-3 text-sm font-semibold transition ${
                  value === number
                    ? "border-[#2563FF] bg-[#2563FF] text-white shadow-md shadow-[#BFD1FF]"
                    : "border-slate-200 bg-white text-slate-600 hover:border-[#6590FF] hover:bg-[#EEF3FF]"
                }`}
              >
                {number}
              </button>
            ))}
          </div>

          <div className="mt-3 flex justify-between text-xs text-slate-400">
            <span>Menor valor: {minValue}</span>
            <span>Maior valor: {maxValue}</span>
          </div>
        </div>
      );
    }

    if (question.type === "NUMBER") {
      return (
        <input
          type="number"
          className={`${fieldClass} mt-4`}
          min={question.minValue ?? undefined}
          max={question.maxValue ?? undefined}
          step="any"
          value={value === undefined ? "" : String(value)}
          onChange={(event) =>
            updateAnswer(question.id, event.target.value)
          }
          placeholder="Digite sua resposta"
          required={question.required}
        />
      );
    }

    if (question.type === "SINGLE_CHOICE") {
      return (
        <div className="mt-4 space-y-2">
          {optionsFor(question).map((option) => (
            <label
              key={option}
              className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3.5 text-sm transition ${
                value === option
                  ? "border-[#2563FF] bg-[#EEF3FF] text-[#1B3DAB]"
                  : "border-slate-200 hover:border-[#94B2FF]"
              }`}
            >
              <input
                type="radio"
                name={question.id}
                value={option}
                checked={value === option}
                onChange={() => updateAnswer(question.id, option)}
                className="h-4 w-4 accent-[#2563FF]"
              />
              {option}
            </label>
          ))}
        </div>
      );
    }

    if (question.type === "DROPDOWN") {
      return (
        <select
          className={`${fieldClass} mt-4`}
          value={typeof value === "string" ? value : ""}
          onChange={(event) =>
            updateAnswer(question.id, event.target.value)
          }
          required={question.required}
        >
          <option value="">Selecione uma opção</option>
          {optionsFor(question).map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      );
    }

    if (question.type === "MULTIPLE_CHOICE") {
      const selected = Array.isArray(value) ? value : [];

      return (
        <div className="mt-4 space-y-2">
          {optionsFor(question).map((option) => (
            <label
              key={option}
              className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3.5 text-sm transition ${
                selected.includes(option)
                  ? "border-[#2563FF] bg-[#EEF3FF] text-[#1B3DAB]"
                  : "border-slate-200 hover:border-[#94B2FF]"
              }`}
            >
              <input
                type="checkbox"
                checked={selected.includes(option)}
                onChange={(event) => {
                  const next = event.target.checked
                    ? [...selected, option]
                    : selected.filter((item) => item !== option);

                  updateAnswer(question.id, next);
                }}
                className="h-4 w-4 accent-[#2563FF]"
              />
              {option}
            </label>
          ))}
        </div>
      );
    }

    if (
      ["TEXT", "TEXT_SHORT", "TEXT_LONG"].includes(question.type)
    ) {
      if (question.type === "TEXT_SHORT") {
        return (
          <input
            type="text"
            className={`${fieldClass} mt-4`}
            value={typeof value === "string" ? value : ""}
            onChange={(event) =>
              updateAnswer(question.id, event.target.value)
            }
            placeholder="Digite sua resposta"
            required={question.required}
          />
        );
      }

      return (
        <textarea
          className={`${fieldClass} mt-4 min-h-28 resize-y`}
          value={typeof value === "string" ? value : ""}
          onChange={(event) =>
            updateAnswer(question.id, event.target.value)
          }
          placeholder="Escreva sua resposta..."
          required={question.required}
          rows={4}
        />
      );
    }

    return (
      <p className="mt-3 text-sm text-red-600">
        Tipo de pergunta não suportado.
      </p>
    );
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!form || submitting || success) return;

    setError("");

    const missingRequired = visibleQuestions.find((question) => {
      if (!question.required) return false;

      const value = answers[question.id];

      if (Array.isArray(value)) return value.length === 0;
      if (typeof value === "string") return value.trim().length === 0;

      return value === undefined || value === null;
    });

    if (missingRequired) {
      setError(`A pergunta "${missingRequired.text}" é obrigatória. Por favor, responda antes de continuar.`);
      return;
    }

    setSubmitting(true);

    try {
      const normalizedAnswers = visibleQuestions
        .filter((question) => {
          const value = answers[question.id];

          if (Array.isArray(value)) return value.length > 0;
          if (typeof value === "string") return value.trim().length > 0;

          return value !== undefined && value !== null;
        })
        .map((question) => {
          const value = answers[question.id];

          return {
            questionId: question.id,
            value:
              ["NPS", "CSAT", "CES", "SCALE", "NUMBER"].includes(question.type)
                ? Number(value)
                : value,
          };
        });

      if (!submissionKey.current) {
        submissionKey.current = crypto.randomUUID();
      }

      const response = await fetch(
        `/api/public-surveys/${encodeURIComponent(token)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            submissionKey: submissionKey.current,
            respondentEmail: email.trim() || undefined,
            answers: normalizedAnswers,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Não foi possível enviar suas respostas.");
      }

      setSuccess(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Ocorreu um erro ao enviar suas respostas."
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F6F7F9] px-5">
        <div className="text-center">
          <div className="mx-auto h-9 w-9 animate-spin rounded-full border-4 border-[#DDE7FF] border-t-[#2563FF]" />
          <p className="mt-4 text-sm text-slate-500">
            Preparando sua pesquisa...
          </p>
        </div>
      </main>
    );
  }

  if (error && !form) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F6F7F9] px-5">
        <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-9 text-center shadow-sm">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-2xl">
            !
          </div>
          <h1 className="mt-5 text-xl font-bold text-slate-900">
            Pesquisa indisponível
          </h1>
          <p className="mt-3 text-sm leading-6 text-slate-500">
            Este link pode ter expirado, sido revogado ou não estar mais disponível.
          </p>
          <p className="mt-3 text-xs text-slate-400">{error}</p>
        </div>
      </main>
    );
  }

  if (success) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F6F7F9] px-5 py-10">
        <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-9 text-center shadow-sm">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-50 text-3xl text-emerald-600">
            ✓
          </div>
          <h1 className="mt-6 text-2xl font-bold text-slate-900">
            Obrigado pela sua participação!
          </h1>
          <p className="mt-3 text-sm leading-6 text-slate-500">
            Suas respostas foram registradas com sucesso. Sua opinião é muito importante para nós.
          </p>
          <div className="mt-8 text-xs font-semibold tracking-widest text-[#2563FF]">
            ALYNT
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#F6F7F9] px-4 py-8 sm:px-6 sm:py-12">
      <div className="mx-auto max-w-2xl">
        <header className="mb-8 flex items-center justify-between">
          <Image
            src="/brand/logo-horizontal-black.svg"
            alt="ALYNT — Customer Intelligence Platform"
            width={150}
            height={42}
            priority
            className="h-auto w-[150px]"
          />
          <span className="text-[10px] font-medium tracking-[.14em] text-[#8B93A7]">
            CUSTOMER INTELLIGENCE
          </span>
        </header>

        <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
          <div className="h-2 bg-gradient-to-r from-[#2563FF] via-[#1B3DAB] to-[#6590FF]" />

          <div className="p-6 sm:p-10">
            <div className="mb-6 inline-flex rounded-full bg-[#EEF3FF] px-3 py-1.5 text-xs font-semibold text-[#1A4AD6]">
              PESQUISA DE EXPERIÊNCIA
            </div>

            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              {form?.title}
            </h1>

            <p className="mt-2 text-sm font-medium text-slate-500">
              {form?.surveyName}
            </p>

            {form?.description && (
              <p className="mt-5 text-sm leading-7 text-slate-600">
                {form.description}
              </p>
            )}

            <div className="my-8 border-t border-slate-100" />

            <form onSubmit={handleSubmit} className="space-y-7">
              {visibleQuestions.map((question, index) => (
                <section
                  key={question.id}
                  className="rounded-2xl border border-slate-100 bg-[#F6F7F9]/70 p-5 sm:p-6"
                >
                  <div className="flex items-start gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#DDE7FF] text-xs font-bold text-[#1A4AD6]">
                      {index + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <h2 className="text-sm font-semibold leading-6 text-slate-800">
                        {question.text}
                        {question.required && (
                          <span className="ml-1 text-red-500">*</span>
                        )}
                      </h2>
                      {renderQuestion(question)}
                    </div>
                  </div>
                </section>
              ))}

              <section className="rounded-2xl border border-slate-100 p-5 sm:p-6">
                <label className="block text-sm font-semibold text-slate-800">
                  E-mail
                  <span className="ml-2 text-xs font-normal text-slate-400">
                    Opcional
                  </span>
                </label>
                <input
                  type="email"
                  className="mt-3 w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none transition focus:border-[#2563FF] focus:ring-4 focus:ring-[#2563FF]/10"
                  placeholder="seu@email.com"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </section>

              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#2563FF] px-6 py-4 text-sm font-semibold text-white shadow-lg shadow-[#BFD1FF] transition hover:bg-[#1A4AD6] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? "Enviando respostas..." : "Enviar minhas respostas"}
                {!submitting && <span>→</span>}
              </button>

              <p className="text-center text-xs text-slate-400">
                Suas respostas serão registradas com segurança.
              </p>
            </form>
          </div>
        </section>

        <footer className="py-7 text-center text-xs text-slate-400">
          Pesquisa desenvolvida com tecnologia ALYNT
        </footer>
      </div>
    </main>
  );
}


