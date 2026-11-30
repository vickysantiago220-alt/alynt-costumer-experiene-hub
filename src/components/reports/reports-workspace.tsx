"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowLeftRight, ArrowUp, BarChart3, Printer } from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

type Cycle = {
  id: string;
  name: string;
  year: number;
  startsAt: string | null;
  endsAt: string | null;
  status: string;
  surveyId: string;
  survey: { name: string };
};

type Metrics = {
  nps: { score: number | null; total: number };
  csat: { score: number | null; total: number };
  ces: { average: number | null; total: number };
};

type ComparisonItem = {
  cycle: Cycle;
  responses: number;
  metrics: Metrics;
};

type HistoryItem = {
  cycleId: string;
  label: string;
  startsAt: string | null;
  endsAt: string | null;
  status: string;
  responses: number;
  metrics: Metrics;
};

function formatDate(value: string | null) {
  if (!value) return "—";
  const date = value.slice(0, 10);
  const [year, month, day] = date.split("-");
  return `${day}/${month}/${year}`;
}

function Variation({
  first,
  second,
  suffix = "",
}: {
  first: number | null;
  second: number | null;
  suffix?: string;
}) {
  if (first === null || second === null) {
    return <span className="text-xs text-slate-400">Sem dados suficientes</span>;
  }

  const difference = Math.round((second - first) * 10) / 10;
  const positive = difference > 0;
  const negative = difference < 0;

  return (
    <span className={`inline-flex items-center gap-1 text-xs font-semibold ${
      positive ? "text-emerald-600" : negative ? "text-rose-600" : "text-slate-500"
    }`}>
      {positive ? <ArrowUp size={13} /> : negative ? <ArrowDown size={13} /> : null}
      {difference > 0 ? "+" : ""}{difference}{suffix}
    </span>
  );
}

function MetricCard({
  title,
  first,
  second,
  suffix = "",
}: {
  title: string;
  first: number | null;
  second: number | null;
  suffix?: string;
}) {
  return (
    <section className="panel p-5">
      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
        {title}
      </h3>
      <div className="mt-5 grid grid-cols-2 gap-4">
        <div>
          <div className="text-[10px] text-slate-400">Ciclo 1</div>
          <div className="mt-1 text-3xl font-bold text-slate-900">
            {first === null ? "—" : `${first}${suffix}`}
          </div>
        </div>
        <div>
          <div className="text-[10px] text-slate-400">Ciclo 2</div>
          <div className="mt-1 text-3xl font-bold text-slate-900">
            {second === null ? "—" : `${second}${suffix}`}
          </div>
        </div>
      </div>
      <div className="mt-5 border-t border-slate-100 pt-3">
        <span className="mr-2 text-[10px] text-slate-400">VARIAÇÃO</span>
        <Variation first={first} second={second} suffix={suffix} />
      </div>
    </section>
  );
}

export default function ReportsWorkspace({
  companyId,
  companyName,
}: {
  companyId?: string;
  companyName: string;
}) {
  const [cycles, setCycles] = useState<Cycle[]>([]);
  const [cycleA, setCycleA] = useState("");
  const [cycleB, setCycleB] = useState("");
  const [comparison, setComparison] = useState<ComparisonItem[] | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [loadingCycles, setLoadingCycles] = useState(true);

  useEffect(() => {
    let active = true;

    setCycles([]);
    setComparison(null);
    setCycleA("");
    setCycleB("");
    setError("");

    if (!companyId) {
      setLoadingCycles(false);
      return;
    }

    setLoadingCycles(true);

    fetch(`/api/reports/cycles?companyId=${encodeURIComponent(companyId)}`, {
      cache: "no-store",
    })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Não foi possível carregar os ciclos.");
        return data;
      })
      .then((data) => {
        if (!active) return;
        setCycles(data.cycles);
        if (data.cycles.length >= 2) {
          setCycleA(data.cycles[1].id);
          setCycleB(data.cycles[0].id);
        }
      })
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoadingCycles(false);
      });

    return () => {
      active = false;
    };
  }, [companyId]);

  useEffect(() => {
    let active = true;

    if (!companyId) {
      setHistory([]);
      return;
    }

    setLoadingHistory(true);

    fetch(
      `/api/reports/cycles?companyId=${encodeURIComponent(companyId)}&history=1`,
      { cache: "no-store" }
    )
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.error || "Não foi possível carregar o histórico.");
        }
        return data;
      })
      .then((data) => {
        if (active) setHistory(data.history ?? []);
      })
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoadingHistory(false);
      });

    return () => {
      active = false;
    };
  }, [companyId]);

  async function compareCycles() {
    if (!companyId || !cycleA || !cycleB || cycleA === cycleB) return;

    setLoading(true);
    setError("");
    setComparison(null);

    try {
      const query = new URLSearchParams({
        companyId,
        cycleA,
        cycleB,
      });

      const response = await fetch(`/api/reports/cycles?${query}`, {
        cache: "no-store",
      });
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Não foi possível comparar os ciclos.");
      }

      setComparison(data.comparison);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao comparar os ciclos.");
    } finally {
      setLoading(false);
    }
  }

  const first = comparison?.[0];
  const second = comparison?.[1];

  if (!companyId) {
    return (
      <section className="panel p-8 text-center">
        <h2 className="font-bold">Selecione uma empresa</h2>
        <p className="mt-2 text-sm text-slate-500">
          Escolha uma empresa para consultar os relatórios.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-indigo-50 px-3 py-1 text-[10px] font-semibold text-indigo-700">
          <BarChart3 size={13} /> ANÁLISES
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Análise comparativa
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Compare a evolução da experiência do cliente em {companyName}.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            disabled={loadingHistory || history.length === 0}
            className="button-primary"
          >
            <Printer size={15} />
            Gerar relatório executivo
          </button>
        </div>
      </div>

      <section className="panel p-5">
        <div className="flex items-center gap-2 text-sm font-bold">
          <ArrowLeftRight size={17} className="text-indigo-600" />
          Seleção de ciclos
        </div>

        {loadingCycles ? (
          <p className="mt-4 text-sm text-slate-400">Carregando ciclos...</p>
        ) : cycles.length < 2 ? (
          <div className="mt-4 rounded-xl border border-dashed border-slate-200 p-6">
            <p className="text-sm font-semibold text-slate-700">
              Ainda não há dois ciclos de produção disponíveis.
            </p>
            <p className="mt-2 text-xs leading-5 text-slate-500">
              Para comparar períodos, cadastre outro ciclo de produção da mesma pesquisa.
              Ciclos de teste não aparecem nesta análise.
            </p>
          </div>
        ) : (
          <div className="mt-4 grid gap-4 md:grid-cols-[1fr_auto_1fr_auto] md:items-end">
            <label className="block text-xs font-medium text-slate-600">
              Ciclo 1
              <select
                value={cycleA}
                onChange={(event) => {
                  setCycleA(event.target.value);
                  setComparison(null);
                }}
                className="mt-2 w-full rounded-lg border border-slate-200 bg-white px-3 py-3 text-sm"
              >
                {cycles.map((cycle) => (
                  <option key={cycle.id} value={cycle.id}>
                    {cycle.name} · {cycle.year}
                  </option>
                ))}
              </select>
            </label>

            <div className="hidden pb-3 text-slate-400 md:block">×</div>

            <label className="block text-xs font-medium text-slate-600">
              Ciclo 2
              <select
                value={cycleB}
                onChange={(event) => {
                  setCycleB(event.target.value);
                  setComparison(null);
                }}
                className="mt-2 w-full rounded-lg border border-slate-200 bg-white px-3 py-3 text-sm"
              >
                {cycles.map((cycle) => (
                  <option key={cycle.id} value={cycle.id}>
                    {cycle.name} · {cycle.year}
                  </option>
                ))}
              </select>
            </label>

            <button
              onClick={compareCycles}
              disabled={loading || !cycleA || !cycleB || cycleA === cycleB}
              className="rounded-lg bg-indigo-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loading ? "Comparando..." : "Comparar ciclos"}
            </button>
          </div>
        )}

        {cycles.length >= 2 && (
          <p className="mt-3 text-[11px] text-slate-400">
            Somente ciclos de produção da mesma pesquisa podem ser comparados.
          </p>
        )}

        {error && (
          <p className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">
            {error}
          </p>
        )}
      </section>

      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Evolução histórica
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Indicadores calculados por ciclo de produção.
          </p>
        </div>

        {loadingHistory ? (
          <div className="panel p-8 text-center text-sm text-slate-400">
            Carregando histórico...
          </div>
        ) : history.length === 0 ? (
          <div className="panel p-8 text-center">
            <p className="text-sm font-semibold text-slate-700">
              Ainda não existem ciclos de produção para exibir.
            </p>
            <p className="mt-2 text-xs text-slate-500">
              Os gráficos serão preenchidos automaticamente quando os ciclos receberem respostas.
            </p>
          </div>
        ) : (
          <>
            <div className="grid gap-4 xl:grid-cols-3">
              {[
                {
                  title: "NPS",
                  key: "nps",
                  getValue: (metrics: Metrics) => metrics.nps.score,
                  suffix: "",
                  color: "#6366f1",
                  description: "Pontuação de -100 a +100",
                },
                {
                  title: "CSAT",
                  key: "csat",
                  getValue: (metrics: Metrics) => metrics.csat.score,
                  suffix: "%",
                  color: "#10b981",
                  description: "Percentual de satisfação",
                },
                {
                  title: "CES",
                  key: "ces",
                  getValue: (metrics: Metrics) => metrics.ces.average,
                  suffix: "",
                  color: "#f59e0b",
                  description: "Média das avaliações",
                },
              ].map((metric) => {
                const chartData = history.map((item) => ({
                  cycle: item.label,
                  value: metric.getValue(item.metrics),
                })).filter((item) => item.value !== null);

                return (
                  <section key={metric.key} className="panel p-5">
                    <h3 className="text-sm font-bold text-slate-900">
                      {metric.title}
                    </h3>
                    <p className="mt-1 text-[11px] text-slate-500">
                      {metric.description}
                    </p>

                    {chartData.length === 0 ? (
                      <div className="mt-5 flex h-52 items-center justify-center rounded-lg border border-dashed border-slate-200 text-xs text-slate-400">
                        Sem avaliações válidas
                      </div>
                    ) : (
                      <div className="mt-5 h-52 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart data={chartData}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} />
                            <XAxis
                              dataKey="cycle"
                              tick={{ fontSize: 9 }}
                              interval="preserveStartEnd"
                              axisLine={false}
                              tickLine={false}
                            />
                            <YAxis
                              domain={metric.key === "nps" ? [-100, 100] : ["auto", "auto"]}
                              tick={{ fontSize: 10 }}
                              axisLine={false}
                              tickLine={false}
                            />
                            <Tooltip
                              formatter={(value) => [
                                `${value}${metric.suffix}`,
                                metric.title,
                              ]}
                            />
                            <Line
                              type="monotone"
                              dataKey="value"
                              stroke={metric.color}
                              strokeWidth={2.5}
                              dot={{ r: 4 }}
                              activeDot={{ r: 6 }}
                              connectNulls={false}
                            />
                          </LineChart>
                        </ResponsiveContainer>
                      </div>
                    )}
                    <p className="mt-2 text-[10px] text-slate-400">
                      {chartData.length} ciclo(s) com avaliações válidas
                    </p>
                  </section>
                );
              })}
            </div>

            <section className="panel p-5">
              <h3 className="text-sm font-bold text-slate-900">
                Volume de respostas por ciclo
              </h3>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[520px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 text-xs text-slate-400">
                      <th className="py-3 font-medium">Ciclo</th>
                      <th className="py-3 font-medium">Respostas</th>
                      <th className="py-3 font-medium">NPS</th>
                      <th className="py-3 font-medium">CSAT</th>
                      <th className="py-3 font-medium">CES</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((item) => (
                      <tr key={item.cycleId} className="border-b border-slate-50">
                        <td className="py-3 font-medium text-slate-700">{item.label}</td>
                        <td className="py-3 text-slate-600">{item.responses}</td>
                        <td className="py-3 text-slate-600">{item.metrics.nps.score ?? "—"}</td>
                        <td className="py-3 text-slate-600">
                          {item.metrics.csat.score === null ? "—" : `${item.metrics.csat.score}%`}
                        </td>
                        <td className="py-3 text-slate-600">{item.metrics.ces.average ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </section>

      {first && second && (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            {[first, second].map((item, index) => (
              <section key={item.cycle.id} className="panel p-5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-600">
                  Ciclo {index + 1}
                </div>
                <h2 className="mt-2 text-base font-bold text-slate-900">
                  {item.cycle.name}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  {item.cycle.survey.name}
                </p>
                <p className="mt-3 text-xs text-slate-500">
                  {formatDate(item.cycle.startsAt)} – {formatDate(item.cycle.endsAt)}
                </p>
                <div className="mt-5 text-3xl font-bold text-slate-900">
                  {item.responses}
                </div>
                <div className="text-xs text-slate-500">Respostas recebidas</div>
              </section>
            ))}
          </div>

          <div className="grid gap-4 xl:grid-cols-3">
            <MetricCard
              title="NPS"
              first={first.metrics.nps.score}
              second={second.metrics.nps.score}
            />
            <MetricCard
              title="CSAT"
              first={first.metrics.csat.score}
              second={second.metrics.csat.score}
              suffix="%"
            />
            <MetricCard
              title="CES"
              first={first.metrics.ces.average}
              second={second.metrics.ces.average}
            />
          </div>

          <section className="panel p-5">
            <h2 className="text-sm font-bold">Volume de avaliações</h2>
            <p className="mt-1 text-xs text-slate-500">
              Quantidade de respostas válidas por indicador.
            </p>
            <div className="mt-5 overflow-x-auto">
              <table className="w-full min-w-[440px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-100 text-xs text-slate-400">
                    <th className="py-3 font-medium">Indicador</th>
                    <th className="py-3 font-medium">Ciclo 1</th>
                    <th className="py-3 font-medium">Ciclo 2</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    ["NPS", first.metrics.nps.total, second.metrics.nps.total],
                    ["CSAT", first.metrics.csat.total, second.metrics.csat.total],
                    ["CES", first.metrics.ces.total, second.metrics.ces.total],
                  ].map(([label, a, b]) => (
                    <tr key={String(label)} className="border-b border-slate-50">
                      <td className="py-3 font-medium text-slate-700">{label}</td>
                      <td className="py-3 text-slate-600">{a}</td>
                      <td className="py-3 text-slate-600">{b}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-4 text-[11px] text-slate-400">
              A variação numérica é descritiva. No CES, a interpretação depende da redação e do sentido da escala utilizada.
            </p>
          </section>
        </>
      )}
      <section className="cx-report-print">
        <header className="cx-report-header">
          <div className="cx-report-brand">CX HUB · CUSTOMER EXPERIENCE</div>
          <h1>Relatório Executivo de Experiência do Cliente</h1>
          <p>Empresa: {companyName}</p>
          <p>Relatório de ciclos classificados como produção</p>
          <div className="cx-report-divider" />
        </header>

        <section className="cx-report-section">
          <h2>Resumo executivo</h2>
          <div className="cx-report-summary">
            <div>
              <strong>{history.length}</strong>
              <span>Ciclos de produção</span>
            </div>
            <div>
              <strong>{history.reduce((sum, item) => sum + item.responses, 0)}</strong>
              <span>Respostas recebidas</span>
            </div>
            <div>
              <strong>{history.filter((item) => item.metrics.nps.score !== null).length}</strong>
              <span>Ciclos com NPS válido</span>
            </div>
          </div>
        </section>

        <section className="cx-report-section">
          <h2>Indicadores por ciclo</h2>
          {history.length === 0 ? (
            <p>Não existem ciclos de produção disponíveis para este relatório.</p>
          ) : (
            <table className="cx-report-table">
              <thead>
                <tr>
                  <th>Ciclo</th>
                  <th>Período</th>
                  <th>Respostas</th>
                  <th>NPS</th>
                  <th>CSAT</th>
                  <th>CES</th>
                </tr>
              </thead>
              <tbody>
                {history.map((item) => (
                  <tr key={item.cycleId}>
                    <td>{item.label}</td>
                    <td>{formatDate(item.startsAt)} – {formatDate(item.endsAt)}</td>
                    <td>{item.responses}</td>
                    <td>{item.metrics.nps.score ?? "—"}</td>
                    <td>{item.metrics.csat.score === null ? "—" : `${item.metrics.csat.score}%`}</td>
                    <td>{item.metrics.ces.average ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="cx-report-note">
            NPS varia de -100 a +100. CSAT representa o percentual de avaliações
            positivas segundo a regra configurada. CES apresenta a média das notas.
            O significado de uma nota maior no CES depende da redação da pergunta.
          </p>
        </section>

        {first && second && (
          <section className="cx-report-section">
            <h2>Comparação selecionada</h2>
            <p>
              Pesquisa: {first.cycle.survey.name}
            </p>
            <table className="cx-report-table">
              <thead>
                <tr>
                  <th>Indicador</th>
                  <th>{first.cycle.name}</th>
                  <th>{second.cycle.name}</th>
                  <th>Variação</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>NPS</td>
                  <td>{first.metrics.nps.score ?? "—"}</td>
                  <td>{second.metrics.nps.score ?? "—"}</td>
                  <td>
                    {first.metrics.nps.score === null || second.metrics.nps.score === null
                      ? "Sem dados suficientes"
                      : `${Math.round((second.metrics.nps.score - first.metrics.nps.score) * 10) / 10} pontos`}
                  </td>
                </tr>
                <tr>
                  <td>CSAT</td>
                  <td>{first.metrics.csat.score === null ? "—" : `${first.metrics.csat.score}%`}</td>
                  <td>{second.metrics.csat.score === null ? "—" : `${second.metrics.csat.score}%`}</td>
                  <td>
                    {first.metrics.csat.score === null || second.metrics.csat.score === null
                      ? "Sem dados suficientes"
                      : `${second.metrics.csat.score - first.metrics.csat.score} pontos percentuais`}
                  </td>
                </tr>
                <tr>
                  <td>CES</td>
                  <td>{first.metrics.ces.average ?? "—"}</td>
                  <td>{second.metrics.ces.average ?? "—"}</td>
                  <td>
                    {first.metrics.ces.average === null || second.metrics.ces.average === null
                      ? "Sem dados suficientes"
                      : `${Math.round((second.metrics.ces.average - first.metrics.ces.average) * 10) / 10}`}
                  </td>
                </tr>
              </tbody>
            </table>
            <p className="cx-report-note">
              A variação do CES é apresentada de forma descritiva, sem classificar
              automaticamente o resultado como melhora ou piora.
            </p>
          </section>
        )}

        <section className="cx-report-section">
          <h2>Observações metodológicas</h2>
          <ul className="cx-report-list">
            <li>São considerados somente ciclos de produção não arquivados da empresa selecionada.</li>
            <li>Respostas de ciclos de teste não são incluídas.</li>
            <li>Indicadores sem avaliações válidas são apresentados como não disponíveis.</li>
            <li>Os totais de respostas válidas podem ser diferentes entre NPS, CSAT e CES.</li>
          </ul>
        </section>

        <footer className="cx-report-footer">
          Customer Experience Hub · Relatório baseado nos dados disponíveis no momento da consulta.
        </footer>
      </section>
    </div>
  );
}



