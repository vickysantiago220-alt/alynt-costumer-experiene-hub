"use client";

import { useEffect, useMemo, useState } from "react";
import { BarChart3, Download, Filter, Search, Users } from "lucide-react";

type Option = { id: string; name: string; type?: string | null };

type QuestionReport = {
  id: string;
  sectionId: string | null;
  section: string;
  text: string;
  type: string;
  audience: string;
  answerCount: number;
  distribution: Array<{ value: string; count: number }>;
  textResponses: Array<{ value: unknown; submittedAt: string; audience: string | null }>;
};

type AnalyticsResponse = {
  id: string;
  survey: string;
  surveyId: string;
  respondentEmail: string | null;
  respondentAudience: string | null;
  submittedAt: string;
  project: string | null;
  client: string | null;
  answers: Array<{ questionId: string; question: string; type: string; section: string; value: unknown }>;
};

type AnalyticsData = {
  indicators: { publishedSurveys: number; totalResponses: number; participationRate: number | null; participationNote: string };
  surveyCounts: Array<{ id: string; name: string; type: string | null; status: string; responses: number }>;
  audienceDistribution: Array<{ audience: string; count: number }>;
  sections: Array<{ id: string | null; title: string; answerCount: number; questionCount: number }>;
  questions: QuestionReport[];
  recurringOpenTextPatterns: Array<{ value: string; count: number }>;
  responses: AnalyticsResponse[];
  pagination: { total: number; limit: number; offset: number };
  options: { surveys: Option[]; projects: Option[]; clients: Option[] };
};

const audienceLabel: Record<string, string> = {
  CONSULTORIA: "Consultoria",
  CLIENTE: "Cliente",
  NÃO_IDENTIFICADO: "Não identificado",
};

function displayValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value === null || value === undefined) return "—";
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "object") {
    return Object.entries(value).map(([row, selected]) =>
      `${row}: ${Array.isArray(selected) ? selected.join(", ") : String(selected)}`
    ).join(" · ");
  }
  return String(value);
}

function dateLabel(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

export default function AnalyticsWorkspace({ companyId }: { companyId?: string; companyName: string }) {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [type, setType] = useState("");
  const [surveyId, setSurveyId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [clientId, setClientId] = useState("");
  const [audience, setAudience] = useState("");
  const [status, setStatus] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const filters = useMemo(() => ({
    ...(type ? { type } : {}),
    ...(surveyId ? { surveyId } : {}),
    ...(projectId ? { projectId } : {}),
    ...(clientId ? { clientId } : {}),
    ...(audience ? { audience } : {}),
    ...(status ? { status } : {}),
    ...(dateFrom ? { dateFrom } : {}),
    ...(dateTo ? { dateTo } : {}),
  }), [type, surveyId, projectId, clientId, audience, status, dateFrom, dateTo]);

  useEffect(() => {
    if (!companyId) {
      setData(null);
      return;
    }
    let active = true;
    setLoading(true);
    setError("");
    const params = new URLSearchParams({ companyId, format: "json", limit: "100", offset: "0", ...filters });
    fetch(`/api/dashboard/analytics?${params}`, { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error?.message || body.error || "Não foi possível carregar o dashboard.");
        return body as AnalyticsData;
      })
      .then((body) => { if (active) setData(body); })
      .catch((caught) => { if (active) setError(caught instanceof Error ? caught.message : "Erro ao carregar resultados."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [companyId, filters]);

  if (!companyId) {
    return <section className="panel p-8 text-center"><h2 className="font-bold">Selecione uma empresa</h2><p className="mt-2 text-sm text-slate-500">Escolha uma empresa para consultar as respostas.</p></section>;
  }

  const exportFile = (format: "csv" | "xlsx") => {
    const params = new URLSearchParams({ companyId, format, ...filters });
    window.open(`/api/dashboard/analytics?${params}`, "_blank", "noopener,noreferrer");
  };

  const term = search.trim().toLocaleLowerCase();
  const filteredResponses = term
    ? data?.responses.filter((response) =>
        [
          response.survey,
          response.respondentEmail ?? "",
          response.respondentAudience ?? "",
          response.project ?? "",
          response.client ?? "",
          ...response.answers.flatMap((answer) => [answer.section, answer.question, displayValue(answer.value)]),
        ].join(" ").toLocaleLowerCase().includes(term)
      ) ?? []
    : data?.responses ?? [];

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-indigo-50 px-3 py-1 text-[10px] font-semibold text-indigo-700"><BarChart3 size={12}/> CENTRAL DE ANÁLISE</div>
          <h1 className="text-2xl font-bold text-slate-900">Dashboard de respostas</h1>
          <p className="mt-1 text-sm text-slate-500">Resultados reais das pesquisas criadas na plataforma.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => exportFile("csv")} className="button-secondary"><Download size={15}/> CSV</button>
          <button type="button" onClick={() => exportFile("xlsx")} className="button-secondary"><Download size={15}/> XLSX</button>
        </div>
      </div>

      <div className="panel p-4">
        <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-slate-700"><Filter size={14}/> Filtros</div>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <select value={type} onChange={(event) => setType(event.target.value)} className="field"><option value="">Todos os tipos</option><option value="NPS">NPS</option><option value="CSAT">CSAT</option><option value="CES">CES</option><option value="CUSTOM">Personalizada</option></select>
          <select value={surveyId} onChange={(event) => setSurveyId(event.target.value)} className="field"><option value="">Todas as pesquisas</option>{data?.options.surveys.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
          <select value={projectId} onChange={(event) => setProjectId(event.target.value)} className="field"><option value="">Todos os projetos</option>{data?.options.projects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
          <select value={clientId} onChange={(event) => setClientId(event.target.value)} className="field"><option value="">Todos os clientes</option>{data?.options.clients.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
          <select value={audience} onChange={(event) => setAudience(event.target.value)} className="field"><option value="">Todos os públicos</option><option value="CONSULTORIA">Consultoria</option><option value="CLIENTE">Cliente</option></select>
          <select value={status} onChange={(event) => setStatus(event.target.value)} className="field"><option value="">Todos os status</option><option value="ACTIVE">Publicada</option><option value="PAUSED">Pausada</option><option value="DRAFT">Rascunho</option><option value="ARCHIVED">Arquivada</option></select>
          <label className="text-xs text-slate-500">Período inicial<input type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} className="field mt-1"/></label>
          <label className="text-xs text-slate-500">Período final<input type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} className="field mt-1"/></label>
        </div>
      </div>

      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{error}</div>}
      {loading && <div className="panel p-8 text-center text-sm text-slate-400">Atualizando indicadores…</div>}
      {!loading && data && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[
              { label: "Pesquisas publicadas", value: data.indicators.publishedSurveys },
              { label: "Respostas recebidas", value: data.indicators.totalResponses },
              { label: "Pesquisas no filtro", value: data.surveyCounts.length },
              { label: "Participação", value: data.indicators.participationRate == null ? "Não calculável" : `${data.indicators.participationRate}%` },
            ].map((item) => <div key={item.label} className="panel p-5"><div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{item.label}</div><div className="mt-3 text-2xl font-bold text-slate-900">{item.value}</div></div>)}
          </div>

          <div className="grid gap-5 xl:grid-cols-2">
            <section className="panel p-5">
              <h2 className="text-sm font-bold">Respostas por pesquisa</h2>
              <div className="mt-4 space-y-3">
                {data.surveyCounts.map((item) => {
                  const max = Math.max(1, ...data.surveyCounts.map((survey) => survey.responses));
                  return <div key={item.id} className="grid grid-cols-[minmax(0,1fr)_2fr_auto] items-center gap-3 text-xs"><span className="truncate text-slate-600">{item.name}</span><span className="h-2 rounded-full bg-slate-100"><span className="block h-full rounded-full bg-indigo-500" style={{ width: `${(item.responses / max) * 100}%` }}/></span><span className="w-8 text-right font-semibold">{item.responses}</span></div>;
                })}
                {data.surveyCounts.length === 0 && <p className="text-xs text-slate-400">Nenhuma pesquisa corresponde aos filtros.</p>}
              </div>
            </section>
            <section className="panel p-5">
              <h2 className="text-sm font-bold">Distribuição por público</h2>
              <div className="mt-4 flex flex-wrap gap-3">
                {data.audienceDistribution.map((item) => <div key={item.audience} className="rounded-xl border border-slate-200 px-4 py-3"><div className="text-[11px] text-slate-500">{audienceLabel[item.audience] ?? item.audience}</div><div className="mt-1 text-xl font-bold">{item.count}</div></div>)}
                {data.audienceDistribution.length === 0 && <p className="text-xs text-slate-400">Nenhuma resposta neste filtro.</p>}
              </div>
            </section>
          </div>

          <section className="panel p-5">
            <h2 className="text-sm font-bold">Resultados por seção e pergunta</h2>
            <div className="mt-4 flex flex-wrap gap-2">
              {data.sections.map((section) => <span key={section.title} className="rounded-full bg-slate-100 px-3 py-1.5 text-xs text-slate-600">{section.title} · {section.answerCount} respostas · {section.questionCount} perguntas</span>)}
              {data.sections.length === 0 && <p className="text-xs text-slate-400">Nenhum resultado por seção.</p>}
            </div>
            <div className="mt-5 space-y-4">
              {data.questions.map((question) => {
                const max = Math.max(1, ...question.distribution.map((item) => item.count));
                return <article key={question.id} className="rounded-xl border border-slate-200 p-4">
                  <div className="flex flex-wrap justify-between gap-2"><div><div className="text-[10px] font-semibold uppercase tracking-wider text-indigo-600">{question.section}</div><h3 className="mt-1 text-sm font-semibold text-slate-800">{question.text}</h3></div><span className="text-xs text-slate-400">{question.answerCount} resposta(s)</span></div>
                  {question.distribution.length > 0 && <div className="mt-4 space-y-2">{question.distribution.map((item) => <div key={item.value} className="grid grid-cols-[minmax(0,1fr)_2fr_auto] items-center gap-3 text-xs"><span className="truncate text-slate-600">{item.value}</span><span className="h-2 rounded-full bg-slate-100"><span className="block h-full rounded-full bg-indigo-500" style={{ width: `${(item.count / max) * 100}%` }}/></span><span className="w-8 text-right font-semibold">{item.count}</span></div>)}</div>}
                  {question.textResponses.length > 0 && <div className="mt-4 space-y-2">{question.textResponses.map((answer, index) => <blockquote key={index} className="rounded-lg bg-slate-50 p-3 text-xs leading-5"><p>{displayValue(answer.value)}</p><footer className="mt-2 text-[10px] text-slate-400">{audienceLabel[answer.audience ?? ""] ?? "Público não identificado"} · {dateLabel(answer.submittedAt)}</footer></blockquote>)}</div>}
                </article>;
              })}
              {data.questions.length === 0 && <p className="text-xs text-slate-400">Nenhuma pergunta recebeu respostas neste filtro.</p>}
            </div>
          </section>

          <section className="panel p-5">
            <h2 className="text-sm font-bold">Padrões recorrentes em respostas abertas</h2>
            <p className="mt-1 text-xs text-slate-500">Agrupamento baseado apenas no texto realmente respondido; não representa classificação automática.</p>
            <div className="mt-4 flex flex-wrap gap-2">
              {data.recurringOpenTextPatterns.map((pattern) => <span key={pattern.value} className="max-w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-600"><span className="font-semibold">{pattern.count}×</span> · <span className="break-words">{pattern.value}</span></span>)}
              {data.recurringOpenTextPatterns.length === 0 && <p className="text-xs text-slate-400">Ainda não há padrões suficientes em respostas abertas.</p>}
            </div>
          </section>

          <section className="panel overflow-hidden">
            <div className="flex flex-col gap-3 border-b border-slate-100 p-4 md:flex-row md:items-center md:justify-between">
              <div><h2 className="text-sm font-bold">Respostas individuais</h2><p className="mt-1 text-xs text-slate-500">{data.pagination.total} registro(s) encontrados</p></div>
              <label className="relative md:w-80"><Search className="absolute left-3 top-2.5 text-slate-400" size={15}/><input value={search} onChange={(event) => setSearch(event.target.value)} className="field pl-9" placeholder="Buscar respostas"/></label>
            </div>
            <div className="divide-y divide-slate-100">
              {filteredResponses.map((response) => <details key={response.id} className="group p-4">
                <summary className="cursor-pointer list-none">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div><div className="text-sm font-semibold text-slate-800">{response.survey}</div><div className="mt-1 flex flex-wrap gap-2 text-[11px] text-slate-500"><span>{response.project ?? "Sem projeto"}</span><span>·</span><span>{response.client ?? "Sem cliente"}</span><span>·</span><span>{audienceLabel[response.respondentAudience ?? ""] ?? "Público não identificado"}</span></div></div>
                    <div className="text-right text-[11px] text-slate-400">{dateLabel(response.submittedAt)}<div className="mt-1">{response.respondentEmail ?? "E-mail não informado"}</div></div>
                  </div>
                </summary>
                <div className="mt-4 grid gap-2 md:grid-cols-2">
                  {response.answers.map((answer) => <div key={answer.questionId} className="rounded-lg bg-slate-50 p-3"><div className="text-[10px] font-semibold text-slate-400">{answer.section}</div><div className="mt-1 text-xs font-semibold text-slate-700">{answer.question}</div><div className="mt-2 whitespace-pre-wrap text-xs leading-5 text-slate-600">{displayValue(answer.value)}</div></div>)}
                  {response.answers.length === 0 && <p className="text-xs text-slate-400">Esta resposta não contém respostas detalhadas.</p>}
                </div>
              </details>)}
              {filteredResponses.length === 0 && <div className="p-10 text-center"><Users className="mx-auto mb-2 text-slate-300" size={22}/><p className="text-sm text-slate-500">Nenhuma resposta encontrada.</p></div>}
            </div>
          </section>
        </>
      )}
    </section>
  );
}
