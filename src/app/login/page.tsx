"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Activity, ArrowRight, Eye, EyeOff, LockKeyhole, Mail, ShieldCheck, Sparkles } from "lucide-react";
import { loginSchema } from "@/lib/auth/login-schema";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    fetch("/api/auth/session", { cache: "no-store" }).then((response) => {
      if (response.ok) router.replace("/");
    }).catch(() => undefined);
  }, [router]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setFieldError("");
    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message === "Invalid email" ? "Digite um e-mail válido." : "Preencha seu e-mail e sua senha.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(typeof result.error === "string" ? result.error : "Não foi possível entrar. Tente novamente.");
        return;
      }
      router.replace("/");
      router.refresh();
    } catch {
      setError("Não foi possível conectar ao serviço de autenticação.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#f5f7fc] text-slate-900 lg:grid lg:grid-cols-[1.05fr_.95fr]">
      <section className="relative hidden min-h-screen overflow-hidden bg-[#101a30] px-12 py-10 text-white lg:flex lg:flex-col lg:justify-between xl:px-20">
        <div className="absolute -left-40 top-36 h-[520px] w-[520px] rounded-full bg-indigo-500/20 blur-3xl" />
        <div className="absolute -right-32 bottom-[-90px] h-[480px] w-[480px] rounded-full bg-cyan-400/10 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <div className="grid h-11 w-11 place-items-center rounded-2xl bg-indigo-500 shadow-lg shadow-indigo-950/40"><Activity size={23}/></div>
          <div><div className="text-base font-bold tracking-tight">CUSTOMER EXPERIENCE <span className="text-indigo-300">HUB</span></div><div className="mt-0.5 text-[9px] tracking-[.25em] text-slate-400">EVOLUTIONSOFT · EVOLUTION MKT</div></div>
        </div>

        <div className="relative max-w-xl pb-8">
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-indigo-300/20 bg-indigo-300/10 px-3 py-1.5 text-[11px] font-medium text-indigo-100"><Sparkles size={13}/> INTELIGÊNCIA EM EXPERIÊNCIA</div>
          <h1 className="text-5xl font-semibold leading-[1.12] tracking-tight xl:text-[58px]">Toda interação<br/>conta uma <span className="bg-gradient-to-r from-indigo-300 to-cyan-200 bg-clip-text text-transparent">história.</span></h1>
          <p className="mt-6 max-w-md text-[15px] leading-7 text-slate-300">Transforme feedback em clareza, relacionamento e decisões melhores para cada cliente.</p>

          <div className="mt-12 grid max-w-md grid-cols-2 gap-3">
            <div className="rounded-2xl border border-white/10 bg-white/[.06] p-4 backdrop-blur"><div className="flex items-center gap-2 text-indigo-200"><ShieldCheck size={16}/><span className="text-[10px] font-semibold tracking-wider">ACESSO SEGURO</span></div><div className="mt-3 text-xs text-slate-300">Permissões por empresa</div></div>
            <div className="rounded-2xl border border-white/10 bg-white/[.06] p-4 backdrop-blur"><div className="flex items-center gap-2 text-cyan-200"><Activity size={16}/><span className="text-[10px] font-semibold tracking-wider">VISÃO CONECTADA</span></div><div className="mt-3 text-xs text-slate-300">Insights que geram ação</div></div>
          </div>
        </div>
        <div className="relative flex items-center justify-between text-[10px] text-slate-500"><span>Customer Experience Hub</span><span>EVOLUTIONSOFT · EVOLUTION MKT</span></div>
      </section>

      <section className="flex min-h-screen items-center justify-center px-5 py-10 sm:px-10">
        <div className="w-full max-w-[420px]">
          <div className="mb-10 flex items-center gap-3 lg:hidden">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-indigo-600 text-white"><Activity size={21}/></div>
            <div><div className="text-sm font-bold">CUSTOMER EXPERIENCE <span className="text-indigo-600">HUB</span></div><div className="text-[9px] tracking-[.18em] text-slate-400">PLATAFORMA DE EXPERIÊNCIA</div></div>
          </div>

          <div className="mb-8">
            <p className="mb-3 text-[11px] font-bold tracking-[.18em] text-indigo-600">BEM-VINDA(O) DE VOLTA</p>
            <h2 className="text-[30px] font-semibold tracking-tight text-slate-900">Acesse sua conta</h2>
            <p className="mt-2 text-sm text-slate-500">Entre para acompanhar a experiência dos seus clientes.</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            <div>
              <label htmlFor="email" className="mb-2 block text-xs font-semibold text-slate-700">E-mail corporativo</label>
              <div className="relative">
                <Mail size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"/>
                <input id="email" name="email" type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="nome@empresa.com" className="h-12 w-full rounded-xl border border-slate-200 bg-white pl-11 pr-4 text-sm outline-none transition placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-500/10" aria-invalid={Boolean(fieldError)} />
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between"><label htmlFor="password" className="text-xs font-semibold text-slate-700">Senha</label><span className="text-[11px] text-slate-400">Acesso restrito</span></div>
              <div className="relative">
                <LockKeyhole size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"/>
                <input id="password" name="password" type={showPassword ? "text" : "password"} autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Digite sua senha" className="h-12 w-full rounded-xl border border-slate-200 bg-white pl-11 pr-12 text-sm outline-none transition placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-500/10" aria-invalid={Boolean(fieldError)} />
                <button type="button" onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? "Ocultar senha" : "Exibir senha"} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600">{showPassword ? <EyeOff size={17}/> : <Eye size={17}/>}</button>
              </div>
            </div>

            {(fieldError || error) && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs leading-5 text-rose-700">{fieldError || error}</div>}

            <button type="submit" disabled={submitting} className="group flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 text-sm font-semibold text-white shadow-lg shadow-indigo-600/20 transition hover:bg-indigo-700 focus:outline-none focus:ring-4 focus:ring-indigo-500/20 disabled:cursor-wait disabled:opacity-70">
              {submitting ? "Validando acesso…" : "Entrar na plataforma"}<ArrowRight size={16} className="transition-transform group-hover:translate-x-0.5"/>
            </button>
          </form>

          <div className="mt-8 flex items-start gap-3 rounded-xl border border-slate-200 bg-white/70 p-4">
            <ShieldCheck size={17} className="mt-0.5 shrink-0 text-emerald-600"/>
            <p className="text-[11px] leading-5 text-slate-500">Sua conta e suas empresas são configuradas pela administração da plataforma. O cadastro público está desativado.</p>
          </div>
          <p className="mt-8 text-center text-[10px] text-slate-400">Acesso monitorado · Customer Experience Hub</p>
        </div>
      </section>
    </main>
  );
}
