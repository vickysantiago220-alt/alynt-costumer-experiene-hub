 "use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity, BarChart3, Building2, ChevronDown, CircleHelp, ClipboardList,
  FileText, LayoutDashboard, Link2, LogOut, Menu, MessageSquareText,
  Settings, ShieldCheck, Target, Users, X
} from "lucide-react";
import type { CompanyKey } from "@/lib/mock-data";

type AuthSession = {
  user: { id: string; name: string | null; email: string };
  companies: Array<{ companyId: string; role: "OWNER" | "DIRECTOR" | "ADMIN" | "ANALYST" | "VIEWER"; slug: string; name: string }>;
  canViewConsolidated: boolean;
};

const companyKeyForSlug = (slug: string): CompanyKey | null => {
  if (slug === "evolutionsoft") return "evolutionsoft";
  if (slug === "evolution-mkt") return "evolutionmkt";
  return null;
};

const roleLabel: Record<AuthSession["companies"][number]["role"], string> = {
  OWNER: "Proprietário", DIRECTOR: "Diretor", ADMIN: "Administradora", ANALYST: "Gestor", VIEWER: "Leitura",
};

function initials(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("") || "CX";
}

const nav = [
  { label: "Visão geral", icon: LayoutDashboard, section: "WORKSPACE" },
  { label: "Pesquisas", icon: ClipboardList },
  { label: "Respostas", icon: MessageSquareText },
  { label: "Planos de ação", icon: Target },
  { label: "Relatórios", icon: BarChart3, section: "ANÁLISES" },
  { label: "Integrações", icon: Link2, section: "CONFIGURAÇÕES" },
  { label: "Empresas e acessos", icon: ShieldCheck },
];

export default function AppShell({ children }: { children: (state: { company: CompanyKey; page: string; companyId?: string; companyName: string; companies: Array<{ companyId: string; slug: string; name: string; key: CompanyKey; role: AuthSession["companies"][number]["role"] }> }) => React.ReactNode }) {
  const router = useRouter();
  const [company, setCompany] = useState<CompanyKey>("all");
  const [page, setPage] = useState("Visão geral");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [sessionError, setSessionError] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const visibleCompanies = session?.companies.flatMap((item) => {
    const key = companyKeyForSlug(item.slug);
    return key ? [{ ...item, key }] : [];
  }) ?? [];
  const activeCompany = session && !session.canViewConsolidated && !visibleCompanies.some((item) => item.key === company)
    ? visibleCompanies[0]?.key ?? company : company;
  const companyName = activeCompany === "all" ? "Visão consolidada" : visibleCompanies.find((item) => item.key === activeCompany)?.name ?? "";
  const selectedMembership = visibleCompanies.find((item) => item.key === activeCompany) ?? visibleCompanies[0];

  useEffect(() => {
    let active = true;
    fetch("/api/auth/session", { cache: "no-store" })
      .then(async (response) => {
        if (response.status === 401) { router.replace("/login"); return null; }
        if (!response.ok) throw new Error("Session unavailable");
        return response.json() as Promise<AuthSession>;
      })
      .then((value) => {
        if (!active || !value) return;
        setSession(value);
        if (!value.canViewConsolidated) {
          const firstCompany = value.companies.map((item) => companyKeyForSlug(item.slug)).find((key): key is CompanyKey => key !== null);
          if (firstCompany) setCompany(firstCompany);
        }
      })
      .catch(() => { if (active) setSessionError(true); });
    return () => { active = false; };
  }, [router]);

  async function logout() {
    setLoggingOut(true);
    try {
      const response = await fetch("/api/auth/logout", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      if (!response.ok) throw new Error("Logout failed");
      router.replace("/login");
      router.refresh();
    } catch {
      setSessionError(true);
    } finally {
      setLoggingOut(false);
    }
  }

  if (sessionError) return <div className="grid min-h-screen place-items-center p-6"><div className="panel max-w-md p-7 text-center"><h1 className="text-lg font-bold">Não foi possível validar sua sessão</h1><p className="mt-2 text-sm text-slate-500">Verifique a conexão e tente novamente.</p><button onClick={() => window.location.reload()} className="mt-5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">Tentar novamente</button></div></div>;
  if (!session) return <div className="grid min-h-screen place-items-center"><div className="flex items-center gap-3 text-sm text-slate-500"><span className="h-2 w-2 animate-pulse rounded-full bg-indigo-500"/> Validando acesso seguro…</div></div>;
  if (!session.canViewConsolidated && visibleCompanies.length === 0) return <div className="grid min-h-screen place-items-center p-6"><div className="panel max-w-md p-7 text-center"><h1 className="text-lg font-bold">Empresa sem configuração de acesso</h1><p className="mt-2 text-sm text-slate-500">Solicite à administração a revisão da empresa vinculada à sua conta.</p></div></div>;
  const displayName = session.user.name?.trim() || session.user.email;

  function Sidebar() {
    return <aside className="flex h-full w-[250px] flex-col bg-[#111b2e] px-4 py-5 text-white">
      <div className="mb-8 flex items-center gap-3 px-2">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500"><Activity size={21}/></div>
        <div><div className="text-[15px] font-bold tracking-tight">CX <span className="text-indigo-300">HUB</span></div><div className="text-[10px] tracking-[.18em] text-slate-400">CUSTOMER EXPERIENCE</div></div>
      </div>
      <div className="mb-3 px-2 text-[10px] font-semibold tracking-[.16em] text-slate-500">MENU PRINCIPAL</div>
      <nav className="flex-1 space-y-1">
        {nav.map((item) => <div key={item.label}>
          {item.section && <div className="mb-2 mt-5 px-2 text-[10px] font-semibold tracking-[.16em] text-slate-500">{item.section}</div>}
          <button onClick={() => { setPage(item.label); setMobileOpen(false); }} className={`sidebar-link ${page === item.label ? "active" : ""}`}>
            <item.icon size={17}/><span>{item.label}</span>
          </button>
        </div>)}
      </nav>
      <div className="mt-5 rounded-xl border border-slate-700 bg-slate-800/60 p-3">
        <div className="flex items-center gap-2 text-xs font-semibold"><CircleHelp size={15}/> Precisa de ajuda?</div>
        <p className="mt-1 text-[11px] leading-5 text-slate-400">Acesse o guia de uso da plataforma.</p>
        <button className="mt-2 text-[11px] font-semibold text-indigo-300">Ver documentação →</button>
      </div>
      <div className="mt-5 flex items-center gap-3 border-t border-slate-700 pt-4">
        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-indigo-500 text-xs font-bold">{initials(displayName)}</div>
        <div className="min-w-0 flex-1"><div className="truncate text-xs font-semibold">{displayName}</div><div className="text-[10px] text-slate-400">{activeCompany === "all" ? "Acesso consolidado" : roleLabel[selectedMembership?.role ?? "VIEWER"]}</div></div>
        <button onClick={logout} disabled={loggingOut} aria-label="Sair" title="Sair" className="rounded-md p-2 text-slate-400 hover:bg-slate-700 hover:text-white disabled:opacity-50"><LogOut size={15}/></button>
      </div>
    </aside>;
  }

  return <div className="min-h-screen">
    <div className="hidden lg:fixed lg:inset-y-0 lg:flex"><Sidebar/></div>
    {mobileOpen && <div className="fixed inset-0 z-50 flex lg:hidden"><div className="absolute inset-0 bg-black/40" onClick={() => setMobileOpen(false)}/><div className="relative"><button onClick={() => setMobileOpen(false)} className="absolute -right-10 top-4 text-white"><X/></button><Sidebar/></div></div>}
    <div className="lg:pl-[250px]">
      <header className="sticky top-0 z-20 flex h-[72px] items-center justify-between border-b border-slate-200 bg-white/95 px-5 backdrop-blur md:px-8">
        <div className="flex items-center gap-3"><button className="lg:hidden" onClick={() => setMobileOpen(true)}><Menu/></button><div><div className="text-[11px] text-slate-400">Workspace / {page}</div><div className="text-sm font-semibold">{page}</div></div></div>
        <div className="flex items-center gap-3">
          <div className="hidden text-right sm:block"><div className="text-[10px] text-slate-400">VISUALIZANDO</div><div className="text-xs font-semibold">{companyName}</div></div>
          <div className="relative">
            <Building2 className="pointer-events-none absolute left-3 top-2.5 text-slate-500" size={15}/>
            <select value={activeCompany} onChange={e => setCompany(e.target.value as CompanyKey)} className="h-9 max-w-[190px] rounded-lg border border-slate-200 bg-white pl-9 pr-8 text-xs font-medium outline-none focus:border-indigo-400">
              {session.canViewConsolidated && <option value="all">Todas as empresas</option>}
              {visibleCompanies.map((item) => <option key={item.companyId} value={item.key}>{item.name}</option>)}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2 top-3 text-slate-400" size={13}/>
          </div>
          <div className="hidden h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-600 sm:flex">{initials(displayName)}</div>
        </div>
      </header>
      <main className="mx-auto max-w-[1500px] p-5 md:p-8">
        {children({
          company: activeCompany,
          page,
          companyId: activeCompany === "all" ? undefined : selectedMembership?.companyId,
          companyName,
          companies: visibleCompanies,
        })}
        <footer className="mt-10 border-t border-slate-200 py-5 text-center text-[10px] text-slate-400">Customer Experience Hub · MVP demonstrativo · 2026</footer>
      </main>
    </div>
  </div>;
}
