"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Search, MessageSquareText, CalendarDays, ChevronDown, ChevronUp, Plus, X } from "lucide-react";

type Answer = {
  id: string;
  value: unknown;
  question: { id: string; text: string; type: string; position: number };
};

type ResponseItem = {
  id: string;
  respondentEmail: string | null;
  submittedAt: string;
  receivedAt: string;
  answers: Answer[];
  form?: {
    survey?: { id: string; name: string } | null;
    cycle?: { name: string; client?: { name: string } | null } | null;
  } | null;
  cycleIntegration?: {
    cycle?: {
      name: string;
      survey?: { id: string; name: string } | null;
      client?: { name: string } | null;
    } | null;
  } | null;
};


type Member = {
  id: string;
  role: string;
  user: { id: string; name: string | null; email: string };
};
function displayValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map(displayValue).join(", ");
  try { return JSON.stringify(value); } catch { return String(value); }
}

function respondentCompany(item: ResponseItem): string {
  const companyAnswer = item.answers.find((answer) => {
    const question = answer.question.text
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase()
      .trim();

    return question === "empresa" || question.includes("empresa");
  });

  const company = companyAnswer
    ? displayValue(companyAnswer.value).trim()
    : "";

  return company && company !== "—"
    ? company
    : item.form?.cycle?.client?.name
      ?? item.cycleIntegration?.cycle?.client?.name
      ?? "Empresa não identificada";
}
function dateLabel(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short", timeStyle: "short"
  }).format(date);
}

export default function ResponsesWorkspace({
  companyId, companyName
}: { companyId?: string; companyName: string }) {
  const [responses, setResponses] = useState<ResponseItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [surveyId, setSurveyId] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [selectedResponse, setSelectedResponse] = useState<ResponseItem | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [savingPlan, setSavingPlan] = useState(false);
  const [planError, setPlanError] = useState("");
  const [planSuccess, setPlanSuccess] = useState("");
  const [feedbackAnswerId, setFeedbackAnswerId] = useState("");
  const [planTitle, setPlanTitle] = useState("");
  const [planDescription, setPlanDescription] = useState("");
  const [planPriority, setPlanPriority] = useState("MEDIUM");
  const [planDueAt, setPlanDueAt] = useState("");
  const [planAssignee, setPlanAssignee] = useState("");

  useEffect(() => {
    let active = true;
    setResponses([]);
    setError("");
    async function openPlanForm(item: ResponseItem) {
    setSelectedResponse(item);
    setFeedbackAnswerId("");
    setPlanTitle("");
    setPlanDescription("");
    setPlanPriority("MEDIUM");
    setPlanDueAt("");
    setPlanAssignee("");
    setPlanError("");
    setPlanSuccess("");
    setLoadingMembers(true);

    try {
      const res = await fetch(
        `/api/action-plans/members?companyId=${encodeURIComponent(companyId ?? "")}`,
        { cache: "no-store" }
      );

      if (!res.ok) throw new Error("Não foi possível carregar os responsáveis.");

      const data = await res.json() as { members: Member[] };
      setMembers(data.members ?? []);
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : "Erro ao carregar responsáveis.");
    } finally {
      setLoadingMembers(false);
    }
  }

  async function createActionPlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedResponse || !companyId) return;

    setSavingPlan(true);
    setPlanError("");
    setPlanSuccess("");

    try {
      const payload = {
        responseId: selectedResponse.id,
        ...(feedbackAnswerId ? { feedbackAnswerId } : {}),
        title: planTitle.trim(),
        description: planDescription.trim(),
        priority: planPriority,
        ...(planDueAt ? { dueAt: new Date(`${planDueAt}T12:00:00`).toISOString() } : {}),
        ...(planAssignee ? { assigneeMembershipId: planAssignee } : {}),
      };

      const res = await fetch(`/api/action-plans?companyId=${encodeURIComponent(companyId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error?.message || data.message || "Não foi possível criar o plano de ação.");
      }

      setPlanSuccess("Plano de ação criado com sucesso!");
      setSelectedResponse(null);
      setPlanTitle("");
      setPlanDescription("");
      setFeedbackAnswerId("");
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : "Erro ao criar plano de ação.");
    } finally {
      setSavingPlan(false);
    }
  }

  if (!companyId) return () => { active = false; };

    setLoading(true);
    fetch(`/api/responses?companyId=${encodeURIComponent(companyId)}`, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error("Não foi possível carregar as respostas.");
        return res.json() as Promise<{ responses: ResponseItem[] }>;
      })
      .then((data) => { if (active) setResponses(data.responses ?? []); })
      .catch((err) => { if (active) setError(err.message || "Erro ao carregar respostas."); })
      .finally(() => { if (active) setLoading(false); });

    return () => { active = false; };
  }, [companyId]);

  const surveyOptions = useMemo(() => {
    const options = new Map<string, string>();

    responses.forEach((item) => {
      const survey = item.form?.survey ?? item.cycleIntegration?.cycle?.survey;
      if (survey?.id && survey.name) options.set(survey.id, survey.name);
    });

    return Array.from(options, ([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  }, [responses]);

  const filtered = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();

    return responses.filter((item) => {
      const cycle = item.form?.cycle ?? item.cycleIntegration?.cycle;
      const survey = item.form?.survey ?? item.cycleIntegration?.cycle?.survey;
      const matchesSurvey = !surveyId || survey?.id === surveyId;

      if (!matchesSurvey) return false;
      if (!term) return true;

      const text = [
        respondentCompany(item), item.respondentEmail ?? "", cycle?.name ?? "", cycle?.client?.name ?? "",
        survey?.name ?? "", ...item.answers.map((a) => `${a.question.text} ${displayValue(a.value)}`)
      ].join(" ").toLocaleLowerCase();

      return text.includes(term);
    });
  }, [responses, search, surveyId]);

  async function openPlanForm(item: ResponseItem) {
    setSelectedResponse(item);
    setFeedbackAnswerId("");
    setPlanTitle("");
    setPlanDescription("");
    setPlanPriority("MEDIUM");
    setPlanDueAt("");
    setPlanAssignee("");
    setPlanError("");
    setPlanSuccess("");
    setLoadingMembers(true);

    try {
      const res = await fetch(
        `/api/action-plans/members?companyId=${encodeURIComponent(companyId ?? "")}`,
        { cache: "no-store" }
      );

      if (!res.ok) throw new Error("Não foi possível carregar os responsáveis.");

      const data = await res.json() as { members: Member[] };
      setMembers(data.members ?? []);
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : "Erro ao carregar responsáveis.");
    } finally {
      setLoadingMembers(false);
    }
  }

  async function createActionPlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedResponse || !companyId) return;

    setSavingPlan(true);
    setPlanError("");
    setPlanSuccess("");

    try {
      const payload = {
        responseId: selectedResponse.id,
        ...(feedbackAnswerId ? { feedbackAnswerId } : {}),
        title: planTitle.trim(),
        description: planDescription.trim(),
        priority: planPriority,
        ...(planDueAt ? { dueAt: new Date(`${planDueAt}T12:00:00`).toISOString() } : {}),
        ...(planAssignee ? { assigneeMembershipId: planAssignee } : {}),
      };

      const res = await fetch(`/api/action-plans?companyId=${encodeURIComponent(companyId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error?.message || data.message || "Não foi possível criar o plano de ação.");
      }

      setPlanSuccess("Plano de ação criado com sucesso!");
      setSelectedResponse(null);
      setPlanTitle("");
      setPlanDescription("");
      setFeedbackAnswerId("");
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : "Erro ao criar plano de ação.");
    } finally {
      setSavingPlan(false);
    }
  }

  if (!companyId) return (
    <section className="panel mx-auto max-w-2xl p-8 text-center">
      <h1 className="text-lg font-bold text-slate-900">Selecione uma empresa</h1>
      <p className="mt-2 text-sm text-slate-500">Escolha uma empresa no seletor do cabeçalho para consultar as respostas.</p>
    </section>
  );

  return (
    <>
      <div className="mb-7">
        <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-indigo-50 px-3 py-1 text-[10px] font-semibold text-indigo-700">
          <MessageSquareText size={13}/> EXPERIÊNCIA DO CLIENTE
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Respostas</h1>
        <p className="mt-1 text-sm text-slate-500">Respostas recebidas em {companyName}.</p>
      </div>

      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <div className="panel p-4">
          <p className="text-xs text-slate-500">Total de respostas</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{responses.length}</p>
        </div>
        <div className="panel p-4">
          <p className="text-xs text-slate-500">Exibidas</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{filtered.length}</p>
        </div>
        <div className="panel p-4">
          <p className="text-xs text-slate-500">Pesquisas respondidas</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            {new Set(filtered.map(r => r.form?.survey?.id ?? r.cycleIntegration?.cycle?.survey?.id).filter(Boolean)).size}
          </p>
        </div>
      </div>

      <section className="panel overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Todas as respostas</h2>
            <p className="mt-1 text-xs text-slate-500">Selecione uma resposta para visualizar as avaliações.</p>
          </div>
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
            <select
              value={surveyId}
              onChange={e => setSurveyId(e.target.value)}
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs outline-none focus:border-indigo-400 sm:min-w-52"
            >
              <option value="">Todas as pesquisas</option>
              {surveyOptions.map(item => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </select>
            <div className="relative w-full sm:max-w-xs">
              <Search className="absolute left-3 top-2.5 text-slate-400" size={15}/>
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar respostas..."
                className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-xs outline-none focus:border-indigo-400"/>
            </div>
          </div>
        </div>

        {loading ? <p className="p-8 text-center text-sm text-slate-500">Carregando respostas...</p> :
         error ? <p className="p-8 text-center text-sm text-rose-600">{error}</p> :
         filtered.length === 0 ? (
          <div className="p-10 text-center">
            <MessageSquareText className="mx-auto text-slate-300" size={28}/>
            <p className="mt-3 text-sm font-semibold text-slate-700">Nenhuma resposta encontrada</p>
            <p className="mt-1 text-xs text-slate-500">{responses.length ? "Tente alterar sua busca." : "As respostas recebidas aparecerão aqui."}</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filtered.map(item => {
              const cycle = item.form?.cycle ?? item.cycleIntegration?.cycle;
              const survey = item.form?.survey?.name ?? item.cycleIntegration?.cycle?.survey?.name ?? "Pesquisa";
              const isOpen = expanded === item.id;
              return (
                <div key={item.id}>
                  <button onClick={() => setExpanded(isOpen ? null : item.id)}
                    className="flex w-full flex-col gap-3 p-4 text-left transition hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-800">{survey}</p>
                      <p className="mt-1 text-xs text-slate-500">{cycle?.name ?? "Ciclo não identificado"}{cycle?.client?.name ? ` · ${cycle.client.name}` : ""}</p>
                      <p className="mt-1 text-xs text-slate-400">{`Empresa: ${respondentCompany(item)}`}</p>
                    </div>
                    <div className="flex items-center gap-4 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1"><CalendarDays size={13}/>{dateLabel(item.submittedAt)}</span>
                      <span>{item.answers.length} perguntas respondidas</span>
                      {isOpen ? <ChevronUp size={16}/> : <ChevronDown size={16}/>}
                    </div>
                  </button>
                  {isOpen && (
                    <div className="space-y-3 bg-slate-50 px-4 pb-5 pt-2">
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => openPlanForm(item)}
                          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700"
                        >
                          <Plus size={14} />
                          Criar plano de ação
                        </button>
                      </div>
                      {item.answers.slice().sort((a,b) => a.question.position - b.question.position).map(answer => (
                        <div key={answer.id} className="rounded-lg border border-slate-200 bg-white p-4">
                          <p className="text-xs font-semibold text-slate-600">{answer.question.text}</p>
                          <p className="mt-2 whitespace-pre-wrap text-sm text-slate-900">{displayValue(answer.value)}</p>
                        </div>
                      ))}
                      {item.answers.length === 0 && <p className="text-xs text-slate-500">Esta resposta não possui itens detalhados.</p>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
      {selectedResponse && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4">
          <div className="my-auto w-full max-w-xl rounded-2xl bg-white p-6 shadow-2xl">
            <div className="mb-5 flex items-start justify-between">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Novo plano de ação</h2>
                <p className="mt-1 text-xs text-slate-500">
                  Relacionado à resposta de {respondentCompany(selectedResponse)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedResponse(null)}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Fechar"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={createActionPlan} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Título do plano *</label>
                <input
                  required
                  maxLength={200}
                  value={planTitle}
                  onChange={e => setPlanTitle(e.target.value)}
                  placeholder="Ex.: Melhorar comunicação com o cliente"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-400"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Descrição</label>
                <textarea
                  maxLength={4000}
                  rows={3}
                  value={planDescription}
                  onChange={e => setPlanDescription(e.target.value)}
                  placeholder="Descreva a ação necessária..."
                  className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-400"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Feedback relacionado</label>
                <select
                  value={feedbackAnswerId}
                  onChange={e => setFeedbackAnswerId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-400"
                >
                  <option value="">Resposta completa</option>
                  {selectedResponse.answers.map(answer => (
                    <option key={answer.id} value={answer.id}>
                      {answer.question.text.slice(0, 100)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Prioridade</label>
                  <select
                    value={planPriority}
                    onChange={e => setPlanPriority(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm"
                  >
                    <option value="LOW">Baixa</option>
                    <option value="MEDIUM">Média</option>
                    <option value="HIGH">Alta</option>
                    <option value="URGENT">Urgente</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Prazo</label>
                  <input
                    type="date"
                    value={planDueAt}
                    onChange={e => setPlanDueAt(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Responsável</label>
                  <select
                    value={planAssignee}
                    onChange={e => setPlanAssignee(e.target.value)}
                    disabled={loadingMembers}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm"
                  >
                    <option value="">Não atribuído</option>
                    {members.map(member => (
                      <option key={member.id} value={member.id}>
                        {member.user.name || member.user.email}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {loadingMembers && <p className="text-xs text-slate-500">Carregando responsáveis...</p>}
              {planError && <p className="rounded-lg bg-rose-50 p-3 text-xs text-rose-700">{planError}</p>}

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setSelectedResponse(null)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingPlan || loadingMembers || !planTitle.trim()}
                  className="rounded-lg bg-indigo-600 px-5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {savingPlan ? "Salvando..." : "Criar plano"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {planSuccess && (
        <div className="fixed bottom-5 right-5 z-[60] rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white shadow-lg">
          {planSuccess}
        </div>
      )}
    </>
  );
}



