"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Search, Target, CalendarDays, CheckCircle2, Clock3,
  AlertCircle, ChevronDown, ChevronUp, Plus, MessageSquare,
  Send, Loader2
} from "lucide-react";

type Person = {
  user?: { name: string | null; email: string } | null;
};

type Member = {
  id: string;
  role: string;
  user: { id: string; name: string | null; email: string };
};

type Task = {
  id: string;
  title: string;
  description?: string | null;
  status: string;
  dueAt: string | null;
  assignee?: Person | null;
};

type EventItem = {
  id: string;
  type: string;
  body: string | null;
  createdAt: string;
  actor?: Person | null;
};

type Plan = {
  id: string;
  title: string;
  description: string | null;
  priority: string;
  status: string;
  dueAt: string | null;
  createdAt: string;
  completedAt: string | null;
  assignee?: Person | null;
  feedback?: {
    respondentEmail: string | null;
    form?: { survey?: { name: string } | null; cycle?: { name: string } | null } | null;
    cycleIntegration?: { cycle?: { name: string; survey?: { name: string } | null } | null } | null;
  } | null;
  feedbackAnswer?: { question: { text: string }; value: unknown } | null;
  tasks: Task[];
  events: EventItem[];
};

const statusLabel: Record<string, string> = {
  OPEN: "Aberto",
  IN_PROGRESS: "Em andamento",
  BLOCKED: "Bloqueado",
  COMPLETED: "Concluído",
  CANCELLED: "Cancelado",
};

const taskStatusLabel: Record<string, string> = {
  TODO: "A fazer",
  IN_PROGRESS: "Em andamento",
  BLOCKED: "Bloqueada",
  COMPLETED: "Concluída",
  CANCELLED: "Cancelada",
};

const priorityLabel: Record<string, string> = {
  LOW: "Baixa",
  MEDIUM: "Média",
  HIGH: "Alta",
  URGENT: "Urgente",
};

const eventLabel: Record<string, string> = {
  PLAN_CREATED: "Plano criado",
  PLAN_UPDATED: "Plano atualizado",
  TASK_CREATED: "Tarefa criada",
  TASK_UPDATED: "Tarefa atualizada",
  COMMENT: "Comentário",
  STATUS_CHANGED: "Status alterado",
};

function dateLabel(value: string | null) {
  if (!value) return "Sem prazo";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium" }).format(date);
}

function personName(person?: Person | null) {
  return person?.user?.name || person?.user?.email || "Não atribuído";
}

function dateInputValue(value: string | null) {
  return value ? new Date(value).toISOString().slice(0, 10) : "";
}

export default function ActionPlansWorkspace({
  companyId,
  companyName,
}: {
  companyId?: string;
  companyName: string;
}) {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [busy, setBusy] = useState("");

  const [taskTitle, setTaskTitle] = useState("");
  const [taskDescription, setTaskDescription] = useState("");
  const [taskDueAt, setTaskDueAt] = useState("");
  const [taskAssignee, setTaskAssignee] = useState("");

  const [commentDraft, setCommentDraft] = useState("");

  const loadPlans = useCallback(async (showLoading = true) => {
    if (!companyId) return;
    if (showLoading) setLoading(true);
    setError("");

    try {
      const response = await fetch(
        `/api/action-plans?companyId=${encodeURIComponent(companyId)}`,
        { cache: "no-store" }
      );

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Não foi possível carregar os planos.");
      }

      setPlans(data.plans ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar planos.");
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => {
    setPlans([]);
    setMembers([]);
    setExpanded(null);
    setNotice("");

    if (!companyId) return;

    void loadPlans();

    fetch(`/api/action-plans/members?companyId=${encodeURIComponent(companyId)}`, {
      cache: "no-store",
    })
      .then(async response => {
        if (!response.ok) return;
        const data = await response.json();
        setMembers(data.members ?? []);
      })
      .catch(() => setMembers([]));
  }, [companyId, loadPlans]);

  const filtered = useMemo(() => plans.filter(plan => {
    const matchesStatus = statusFilter === "ALL" || plan.status === statusFilter;
    const term = search.trim().toLocaleLowerCase();

    const matchesSearch = !term || [
      plan.title,
      plan.description ?? "",
      personName(plan.assignee),
      plan.feedback?.respondentEmail ?? "",
      plan.feedbackAnswer?.question.text ?? "",
    ].join(" ").toLocaleLowerCase().includes(term);

    return matchesStatus && matchesSearch;
  }), [plans, search, statusFilter]);

  const openCount = plans.filter(p =>
    ["OPEN", "IN_PROGRESS", "BLOCKED"].includes(p.status)
  ).length;

  const completedCount = plans.filter(p => p.status === "COMPLETED").length;

  const urgentCount = plans.filter(p =>
    p.priority === "URGENT" &&
    p.status !== "COMPLETED" &&
    p.status !== "CANCELLED"
  ).length;

  async function readError(response: Response) {
    const data = await response.json().catch(() => ({}));
    return data.error || "Não foi possível concluir a operação.";
  }

  async function createTask(event: React.FormEvent<HTMLFormElement>, plan: Plan) {
    event.preventDefault();
    if (!companyId || !taskTitle.trim()) return;

    setBusy(`create-${plan.id}`);
    setNotice("");
    setError("");

    try {
      const response = await fetch(
        `/api/action-plans/${plan.id}/tasks?companyId=${encodeURIComponent(companyId)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: taskTitle,
            description: taskDescription || null,
            dueAt: taskDueAt || null,
            assigneeMembershipId: taskAssignee || null,
          }),
        }
      );

      if (!response.ok) throw new Error(await readError(response));

      setTaskTitle("");
      setTaskDescription("");
      setTaskDueAt("");
      setTaskAssignee("");
      setNotice("Tarefa criada com sucesso.");
      await loadPlans(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao criar tarefa.");
    } finally {
      setBusy("");
    }
  }

  async function updateTask(
    planId: string,
    taskId: string,
    changes: Record<string, unknown>
  ) {
    if (!companyId) return;

    setBusy(taskId);
    setNotice("");
    setError("");

    try {
      const response = await fetch(
        `/api/action-plans/${planId}/tasks/${taskId}?companyId=${encodeURIComponent(companyId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(changes),
        }
      );

      if (!response.ok) throw new Error(await readError(response));

      setNotice("Tarefa atualizada.");
      await loadPlans(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao atualizar tarefa.");
    } finally {
      setBusy("");
    }
  }

  async function addComment(event: React.FormEvent<HTMLFormElement>, plan: Plan) {
    event.preventDefault();
    if (!companyId || !commentDraft.trim()) return;

    setBusy(`comment-${plan.id}`);
    setNotice("");
    setError("");

    try {
      const response = await fetch(
        `/api/action-plans/${plan.id}/comments?companyId=${encodeURIComponent(companyId)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ body: commentDraft }),
        }
      );

      if (!response.ok) throw new Error(await readError(response));

      setCommentDraft("");
      setNotice("Comentário registrado no histórico.");
      await loadPlans(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao adicionar comentário.");
    } finally {
      setBusy("");
    }
  }

  if (!companyId) {
    return (
      <section className="panel mx-auto max-w-2xl p-8 text-center">
        <h1 className="text-lg font-bold text-slate-900">Selecione uma empresa</h1>
        <p className="mt-2 text-sm text-slate-500">
          Escolha uma empresa no seletor do cabeçalho para consultar os planos de ação.
        </p>
      </section>
    );
  }

  return (
    <>
      <div className="mb-7">
        <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-indigo-50 px-3 py-1 text-[10px] font-semibold text-indigo-700">
          <Target size={13} /> GESTÃO DA EXPERIÊNCIA
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Planos de ação</h1>
        <p className="mt-1 text-sm text-slate-500">
          Acompanhe iniciativas e tratativas de {companyName}.
        </p>
      </div>

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="panel p-4">
          <p className="text-xs text-slate-500">Total de planos</p>
          <p className="mt-1 text-2xl font-bold">{plans.length}</p>
        </div>
        <div className="panel p-4">
          <p className="text-xs text-slate-500">Em aberto</p>
          <p className="mt-1 text-2xl font-bold text-indigo-600">{openCount}</p>
        </div>
        <div className="panel p-4">
          <p className="text-xs text-slate-500">Concluídos</p>
          <p className="mt-1 text-2xl font-bold text-emerald-600">{completedCount}</p>
        </div>
        <div className="panel p-4">
          <p className="text-xs text-slate-500">Urgentes</p>
          <p className="mt-1 text-2xl font-bold text-rose-600">{urgentCount}</p>
        </div>
      </div>

      {notice && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-700">
          {notice}
        </div>
      )}
      {error && (
        <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
          {error}
        </div>
      )}

      <section className="panel overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Acompanhamento dos planos</h2>
            <p className="mt-1 text-xs text-slate-500">
              Consulte responsáveis, prazos, tarefas e histórico.
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative">
              <Search className="absolute left-3 top-2.5 text-slate-400" size={15} />
              <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Buscar plano..."
                className="h-9 w-full rounded-lg border border-slate-200 pl-9 pr-3 text-xs outline-none focus:border-indigo-400 sm:w-52"
              />
            </div>
            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value)}
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs outline-none focus:border-indigo-400"
            >
              <option value="ALL">Todos os status</option>
              {Object.entries(statusLabel).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </div>
        </div>

        {loading ? (
          <p className="p-8 text-center text-sm text-slate-500">Carregando planos...</p>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center">
            <Target className="mx-auto text-slate-300" size={28} />
            <p className="mt-3 text-sm font-semibold text-slate-700">Nenhum plano encontrado</p>
            <p className="mt-1 text-xs text-slate-500">
              {plans.length ? "Altere os filtros para ver outros planos." : "Os planos de ação criados aparecerão aqui."}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filtered.map(plan => {
              const isOpen = expanded === plan.id;
              const doneTasks = plan.tasks.filter(t => t.status === "COMPLETED").length;
              const taskPercent = plan.tasks.length
                ? Math.round(doneTasks / plan.tasks.length * 100)
                : 0;
              const survey = plan.feedback?.form?.survey?.name
                ?? plan.feedback?.cycleIntegration?.cycle?.survey?.name;

              return (
                <div key={plan.id}>
                  <button
                    onClick={() => setExpanded(isOpen ? null : plan.id)}
                    className="flex w-full flex-col gap-3 p-4 text-left transition hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-slate-800">{plan.title}</p>
                        <span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${
                          plan.priority === "URGENT" ? "bg-rose-50 text-rose-700"
                            : plan.priority === "HIGH" ? "bg-amber-50 text-amber-700"
                              : "bg-slate-100 text-slate-600"
                        }`}>
                          {priorityLabel[plan.priority] ?? plan.priority}
                        </span>
                        <span className="rounded-full bg-indigo-50 px-2 py-1 text-[10px] font-semibold text-indigo-700">
                          {statusLabel[plan.status] ?? plan.status}
                        </span>
                      </div>
                      <p className="mt-1 truncate text-xs text-slate-500">
                        {plan.description || "Sem descrição"}
                      </p>
                      <p className="mt-1 text-xs text-slate-400">
                        {survey ?? "Pesquisa não identificada"} · {personName(plan.assignee)}
                      </p>
                    </div>
                    <div className="flex items-center gap-4 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <CalendarDays size={13} /> {dateLabel(plan.dueAt)}
                      </span>
                      <span>{plan.tasks.length} tarefa(s)</span>
                      {isOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                    </div>
                  </button>

                  {isOpen && (
                    <div className="space-y-5 bg-slate-50 px-4 pb-5 pt-3">
                      {plan.feedbackAnswer && (
                        <div className="rounded-lg border border-indigo-100 bg-white p-4">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-indigo-600">
                            Feedback relacionado
                          </p>
                          <p className="mt-2 text-xs font-semibold text-slate-700">
                            {plan.feedbackAnswer.question.text}
                          </p>
                          <p className="mt-1 text-sm text-slate-900">
                            {String(plan.feedbackAnswer.value ?? "—")}
                          </p>
                        </div>
                      )}

                      <div>
                        <div className="mb-2 flex items-center justify-between">
                          <h3 className="text-xs font-bold text-slate-700">Tarefas</h3>
                          <span className="text-xs text-slate-500">
                            {doneTasks}/{plan.tasks.length} concluídas
                          </span>
                        </div>

                        {plan.tasks.length > 0 && (
                          <div className="mb-3 h-2 overflow-hidden rounded-full bg-slate-200">
                            <div
                              className="h-full rounded-full bg-emerald-500"
                              style={{ width: `${taskPercent}%` }}
                            />
                          </div>
                        )}

                        {plan.tasks.length === 0 && (
                          <p className="mb-3 text-xs text-slate-500">Nenhuma tarefa cadastrada.</p>
                        )}

                        <div className="space-y-2">
                          {plan.tasks.map(task => (
                            <div key={task.id} className="rounded-lg border border-slate-200 bg-white p-3">
                              <div className="mb-3 flex items-center gap-2">
                                {task.status === "COMPLETED"
                                  ? <CheckCircle2 className="text-emerald-600" size={15} />
                                  : <Clock3 className="text-slate-400" size={15} />}
                                <span className="text-xs font-semibold text-slate-800">{task.title}</span>
                                {busy === task.id && <Loader2 className="animate-spin text-indigo-500" size={14} />}
                              </div>

                              {task.description && (
                                <p className="mb-3 text-xs text-slate-500">{task.description}</p>
                              )}

                              <div className="grid gap-2 sm:grid-cols-3">
                                <label className="text-[10px] text-slate-500">
                                  Status
                                  <select
                                    value={task.status}
                                    disabled={busy === task.id}
                                    onChange={e => void updateTask(plan.id, task.id, { status: e.target.value })}
                                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700"
                                  >
                                    {Object.entries(taskStatusLabel).map(([value, label]) => (
                                      <option key={value} value={value}>{label}</option>
                                    ))}
                                  </select>
                                </label>

                                <label className="text-[10px] text-slate-500">
                                  Responsável
                                  <select
                                    value={members.find(m => m.user.name === personName(task.assignee) || m.user.email === personName(task.assignee))?.id ?? ""}
                                    disabled={busy === task.id}
                                    onChange={e => void updateTask(plan.id, task.id, {
                                      assigneeMembershipId: e.target.value || null,
                                    })}
                                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700"
                                  >
                                    <option value="">Não atribuído</option>
                                    {members.map(member => (
                                      <option key={member.id} value={member.id}>
                                        {member.user.name || member.user.email}
                                      </option>
                                    ))}
                                  </select>
                                </label>

                                <label className="text-[10px] text-slate-500">
                                  Prazo
                                  <input
                                    type="date"
                                    defaultValue={dateInputValue(task.dueAt)}
                                    disabled={busy === task.id}
                                    onBlur={e => {
                                      const value = e.target.value;
                                      if (value !== dateInputValue(task.dueAt)) {
                                        void updateTask(plan.id, task.id, {
                                          dueAt: value || null,
                                        });
                                      }
                                    }}
                                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700"
                                  />
                                </label>
                              </div>
                            </div>
                          ))}
                        </div>

                        <form
                          onSubmit={e => void createTask(e, plan)}
                          className="mt-4 rounded-lg border border-dashed border-slate-300 bg-white p-4"
                        >
                          <h4 className="mb-3 flex items-center gap-2 text-xs font-bold text-slate-700">
                            <Plus size={14} /> Adicionar tarefa
                          </h4>
                          <div className="grid gap-2 sm:grid-cols-2">
                            <input
                              value={taskTitle}
                              onChange={e => setTaskTitle(e.target.value)}
                              required
                              maxLength={200}
                              placeholder="Nome da tarefa"
                              className="h-9 rounded-lg border border-slate-200 px-3 text-xs outline-none focus:border-indigo-400"
                            />
                            <input
                              value={taskDescription}
                              onChange={e => setTaskDescription(e.target.value)}
                              maxLength={4000}
                              placeholder="Descrição (opcional)"
                              className="h-9 rounded-lg border border-slate-200 px-3 text-xs outline-none focus:border-indigo-400"
                            />
                            <input
                              type="date"
                              value={taskDueAt}
                              onChange={e => setTaskDueAt(e.target.value)}
                              className="h-9 rounded-lg border border-slate-200 px-3 text-xs text-slate-600"
                            />
                            <select
                              value={taskAssignee}
                              onChange={e => setTaskAssignee(e.target.value)}
                              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-600"
                            >
                              <option value="">Sem responsável</option>
                              {members.map(member => (
                                <option key={member.id} value={member.id}>
                                  {member.user.name || member.user.email}
                                </option>
                              ))}
                            </select>
                          </div>
                          <button
                            type="submit"
                            disabled={!taskTitle.trim() || busy === `create-${plan.id}`}
                            className="mt-3 inline-flex h-9 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                          >
                            {busy === `create-${plan.id}`
                              ? <Loader2 className="animate-spin" size={14} />
                              : <Plus size={14} />}
                            Criar tarefa
                          </button>
                        </form>
                      </div>

                      <div className="rounded-lg border border-slate-200 bg-white p-4">
                        <h3 className="mb-3 flex items-center gap-2 text-xs font-bold text-slate-700">
                          <MessageSquare size={14} /> Comentários e histórico
                        </h3>

                        <form onSubmit={e => void addComment(e, plan)} className="mb-4">
                          <textarea
                            value={commentDraft}
                            onChange={e => setCommentDraft(e.target.value)}
                            maxLength={2000}
                            rows={3}
                            placeholder="Escreva uma atualização ou comentário sobre este plano..."
                            className="w-full rounded-lg border border-slate-200 p-3 text-xs outline-none focus:border-indigo-400"
                          />
                          <div className="mt-2 flex justify-end">
                            <button
                              type="submit"
                              disabled={!commentDraft.trim() || busy === `comment-${plan.id}`}
                              className="inline-flex h-9 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                            >
                              {busy === `comment-${plan.id}`
                                ? <Loader2 className="animate-spin" size={14} />
                                : <Send size={13} />}
                              Enviar comentário
                            </button>
                          </div>
                        </form>

                        {plan.events.length === 0 ? (
                          <p className="text-xs text-slate-500">Nenhum evento registrado.</p>
                        ) : (
                          <div className="space-y-2">
                            {plan.events.map(event => (
                              <div key={event.id} className="flex gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                                <AlertCircle className="mt-0.5 shrink-0 text-slate-400" size={14} />
                                <div>
                                  <p className="text-xs font-semibold text-slate-700">
                                    {eventLabel[event.type] ?? event.type}
                                  </p>
                                  {event.body && (
                                    <p className="mt-1 whitespace-pre-wrap text-xs text-slate-600">
                                      {event.body}
                                    </p>
                                  )}
                                  <p className="mt-1 text-[10px] text-slate-400">
                                    {personName(event.actor)} · {dateLabel(event.createdAt)}
                                  </p>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </>
  );
}
