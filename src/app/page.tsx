"use client";

import { useEffect, useState } from "react";
import {
  Activity,
  ClipboardList,
  MessageSquareText,
  Target,
  TrendingUp,
} from "lucide-react";
import AppShell from "@/components/app-shell";
import SurveysWorkspace from "@/components/surveys/surveys-workspace";
import AnalyticsWorkspace from "@/components/reports/analytics-workspace";
import ResponsesWorkspace from "@/components/responses/responses-workspace";
import ActionPlansWorkspace from "@/components/action-plans/action-plans-workspace";
import CompaniesAccessWorkspace from "@/components/companies/companies-access-workspace";
import type { CompanyKey } from "@/lib/mock-data";
import { tenantViewKey } from "@/lib/tenancy/view-key";

type ShellCompany = {
  companyId: string;
  slug: string;
  name: string;
  key: CompanyKey;
  role: "OWNER" | "DIRECTOR" | "ADMIN" | "ANALYST" | "VIEWER";
};

type DashboardSummary = {
  surveys: number;
  openCycles: number;
  responses: number;
  openActionPlans: number;
  nps: {
    score: number | null;
    total: number;
    promoters: number;
    passives: number;
    detractors: number;
  };
  csat: {
    score: number | null;
    total: number;
    satisfied: number;
    unsatisfied: number;
  };
  ces: {
    average: number | null;
    total: number;
    distribution: Record<string, number>;
  };
};

function Dashboard({
  companyId,
  companyName,
}: {
  companyId?: string;
  companyName: string;
}) {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    setSummary(null);
    setFailed(false);

    if (!companyId) return () => {
      current = false;
    };

    const query = `?companyId=${encodeURIComponent(companyId)}`;

    fetch(`/api/dashboard/summary${query}`, { cache: "no-store" })
      .then((response) => {
        if (!response.ok) throw new Error("summary_unavailable");
        return response.json() as Promise<DashboardSummary>;
      })
      .then((value) => {
        if (current) setSummary(value);
      })
      .catch(() => {
        if (current) setFailed(true);
      });

    return () => {
      current = false;
    };
  }, [companyId]);

  if (!companyId) {
    return (
      <section className="panel mx-auto max-w-2xl p-8 text-center">
        <h1 className="text-lg font-bold text-slate-900">
          Selecione uma empresa
        </h1>
        <p className="mt-2 text-sm text-slate-500">
          Escolha EvolutionSoft ou Evolution MKT no seletor do cabeçalho para
          consultar indicadores separados por empresa.
        </p>
      </section>
    );
  }

  const cards = [
    { label: "PESQUISAS", value: summary?.surveys, icon: ClipboardList },
    { label: "CICLOS ABERTOS", value: summary?.openCycles, icon: Activity },
    { label: "RESPOSTAS", value: summary?.responses, icon: MessageSquareText },
    { label: "PLANOS EM ABERTO", value: summary?.openActionPlans, icon: Target },
  ];

  const nps = summary?.nps;
  const total = nps?.total ?? 0;
  const promoterWidth = total ? (nps!.promoters / total) * 100 : 0;
  const passiveWidth = total ? (nps!.passives / total) * 100 : 0;
  const detractorWidth = total ? (nps!.detractors / total) * 100 : 0;

  return (
    <>
      <div className="mb-7">
        <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-indigo-50 px-3 py-1 text-[10px] font-semibold text-indigo-700">
          PAINEL EXECUTIVO
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Experiência do cliente
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Visão dos dados registrados em {companyName}.
        </p>
      </div>

      {failed ? (
        <div className="panel mb-6 p-5 text-sm text-rose-700">
          Não foi possível carregar o resumo do workspace.
        </div>
      ) : (
        <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {cards.map((card) => (
            <div key={card.label} className="panel p-5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold tracking-[.12em] text-slate-400">
                  {card.label}
                </span>
                <div className="rounded-lg bg-indigo-50 p-2 text-indigo-600">
                  <card.icon size={17} />
                </div>
              </div>
              <div className="mt-4 text-3xl font-bold tracking-tight text-slate-900">
                {card.value ?? "—"}
              </div>
              <div className="mt-2 text-[11px] text-slate-500">
                {summary ? "Contagem atual no banco" : "Carregando dados reais"}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-2">
        <section className="panel min-h-64 p-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold">Net Promoter Score (NPS)</h2>
              <p className="mt-1 text-xs text-slate-500">
                Avaliações dos ciclos de produção
              </p>
            </div>
            <div className="rounded-lg bg-indigo-50 p-2 text-indigo-600">
              <TrendingUp size={18} />
            </div>
          </div>

          {failed ? (
            <p className="mt-8 text-sm text-rose-600">
              Não foi possível carregar o NPS.
            </p>
          ) : !summary ? (
            <p className="mt-8 text-sm text-slate-400">
              Carregando indicador...
            </p>
          ) : total === 0 ? (
            <div className="mt-8 rounded-xl border border-dashed border-slate-200 p-8 text-center">
              <div className="text-3xl font-bold text-slate-300">—</div>
              <p className="mt-2 text-xs text-slate-500">
                Ainda não há avaliações NPS válidas em produção.
              </p>
            </div>
          ) : (
            <>
              <div className="mt-7 flex items-end gap-3">
                <span className="text-5xl font-bold tracking-tight text-slate-900">
                  {nps?.score}
                </span>
                <span className="mb-2 text-xs text-slate-500">
                  de -100 a +100
                </span>
              </div>

              <p className="mt-2 text-xs text-slate-500">
                {total} avaliação(ões) válida(s)
              </p>

              <div className="mt-6 flex h-3 overflow-hidden rounded-full bg-slate-100">
                <div
                  className="bg-emerald-500"
                  style={{ width: `${promoterWidth}%` }}
                />
                <div
                  className="bg-amber-400"
                  style={{ width: `${passiveWidth}%` }}
                />
                <div
                  className="bg-rose-500"
                  style={{ width: `${detractorWidth}%` }}
                />
              </div>

              <div className="mt-5 grid grid-cols-3 gap-2">
                <div>
                  <div className="text-lg font-bold text-emerald-600">
                    {nps?.promoters}
                  </div>
                  <div className="text-[10px] text-slate-500">Promotores</div>
                  <div className="text-[10px] text-slate-400">9 e 10</div>
                </div>
                <div>
                  <div className="text-lg font-bold text-amber-600">
                    {nps?.passives}
                  </div>
                  <div className="text-[10px] text-slate-500">Neutros</div>
                  <div className="text-[10px] text-slate-400">7 e 8</div>
                </div>
                <div>
                  <div className="text-lg font-bold text-rose-600">
                    {nps?.detractors}
                  </div>
                  <div className="text-[10px] text-slate-500">Detratores</div>
                  <div className="text-[10px] text-slate-400">0 a 6</div>
                </div>
              </div>
            </>
          )}
        </section>

        <section className="panel min-h-64 p-6">
          <h2 className="text-sm font-bold">Customer Satisfaction Score (CSAT)</h2>
          <p className="mt-1 text-xs text-slate-500">Percentual de avaliações positivas</p>
          {!summary ? (
            <p className="mt-8 text-sm text-slate-400">Carregando indicador...</p>
          ) : summary.csat.total === 0 ? (
            <div className="mt-8 rounded-xl border border-dashed border-slate-200 p-8 text-center">
              <div className="text-3xl font-bold text-slate-300">—</div>
              <p className="mt-2 text-xs text-slate-500">Ainda não há avaliações CSAT válidas em produção.</p>
            </div>
          ) : (
            <>
              <div className="mt-7 text-4xl font-bold text-slate-900">{summary.csat.score}%</div>
              <p className="mt-2 text-xs text-slate-500">
                {summary.csat.satisfied} de {summary.csat.total} avaliações positivas
              </p>
              <div className="mt-5 h-3 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full rounded-full bg-emerald-500" style={{ width: `${summary.csat.score}%` }} />
              </div>
              <p className="mt-3 text-[10px] text-slate-400">Na escala de 1 a 5, notas 4 e 5 são consideradas positivas.</p>
            </>
          )}
        </section>

        <section className="panel min-h-64 p-6">
          <h2 className="text-sm font-bold">Customer Effort Score (CES)</h2>
          <p className="mt-1 text-xs text-slate-500">Média das notas registradas</p>
          {!summary ? (
            <p className="mt-8 text-sm text-slate-400">Carregando indicador...</p>
          ) : summary.ces.total === 0 ? (
            <div className="mt-8 rounded-xl border border-dashed border-slate-200 p-8 text-center">
              <div className="text-3xl font-bold text-slate-300">—</div>
              <p className="mt-2 text-xs text-slate-500">Ainda não há avaliações CES válidas em produção.</p>
            </div>
          ) : (
            <>
              <div className="mt-7 text-4xl font-bold text-slate-900">{summary.ces.average}</div>
              <p className="mt-2 text-xs text-slate-500">{summary.ces.total} avaliações válidas</p>
              <div className="mt-5 space-y-2">
                {Object.entries(summary.ces.distribution).sort(([a], [b]) => Number(a) - Number(b)).map(([score, count]) => (
                  <div key={score} className="flex items-center gap-3 text-xs">
                    <span className="w-5 text-slate-500">{score}</span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                      <div className="h-full rounded-full bg-indigo-500" style={{ width: `${(count / summary.ces.total) * 100}%` }} />
                    </div>
                    <span className="w-6 text-right text-slate-500">{count}</span>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-[10px] text-slate-400">A interpretação da escala depende da redação da pergunta.</p>
            </>
          )}
        </section>

        <section className="panel min-h-64 p-6">
          <h2 className="text-sm font-bold">Atividade recente</h2>
          <p className="mt-2 text-xs leading-5 text-slate-500">
            Respostas e ações aparecerão após a implementação dos respectivos
            fluxos.
          </p>
          <div className="mt-10 rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-400">
            Nenhuma atividade fictícia é exibida
          </div>
        </section>
      </div>
    </>
  );
}

function Placeholder({ page }: { page: string }) {
  return (
    <div className="panel mx-auto max-w-3xl p-10 text-center">
      <h1 className="text-2xl font-bold">{page}</h1>
      <p className="mt-3 text-sm text-slate-500">
        Esta seção será implementada em uma próxima fase.
      </p>
    </div>
  );
}

export default function Home() {
  return (
    <AppShell>
      {({ companyId, companyName, companies, page }) =>
        page === "Visão geral" ? (
          <Dashboard
            key={tenantViewKey(companyId)}
            companyId={companyId}
            companyName={companyName}
          />
        ) : page === "Pesquisas" ? (
          <SurveysWorkspace
            key={tenantViewKey(companyId)}
            companies={companies as ShellCompany[]}
            activeCompanyId={companyId}
          />
        ) : page === "Respostas" ? (
          <ResponsesWorkspace
            key={tenantViewKey(companyId)}
            companyId={companyId}
            companyName={companyName}
          />
        ) : page === "Planos de ação" ? (
          <ActionPlansWorkspace
            key={tenantViewKey(companyId)}
            companyId={companyId}
            companyName={companyName}
          />
        ) : page === "Relatórios" ? (
          <AnalyticsWorkspace
            key={tenantViewKey(companyId)}
            companyId={companyId}
            companyName={companyName}
          />
        ) : page === "Empresas e acessos" ? (
          <CompaniesAccessWorkspace
            key={tenantViewKey(companyId)}
            companyId={companyId}
            companyName={companyName}
            role={companies.find((item) => item.companyId === companyId)?.role ?? "VIEWER"}
          />
        ) : (
          <Placeholder page={page} />
        )
      }
    </AppShell>
  );
}
