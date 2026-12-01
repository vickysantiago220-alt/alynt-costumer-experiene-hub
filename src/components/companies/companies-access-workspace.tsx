"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Building2,
  RefreshCw,
  Search,
  ShieldCheck,
  UserRound,
  Users,
  Plus,
  X,
  UserPlus,
  Mail,
  Pencil,
  RotateCcw,
} from "lucide-react";

type Role = "OWNER" | "DIRECTOR" | "ADMIN" | "ANALYST" | "VIEWER";

type Member = {
  id: string;
  role: Role;
  createdAt: string;
  revokedAt: string | null;
  user: {
    id: string;
    name: string | null;
    email: string;
    disabledAt: string | null;
  };
};

type SearchUser = {
  id: string;
  name: string | null;
  email: string;
  memberships: {
    id: string;
    role: Role;
    revokedAt: string | null;
  }[];
};

type Props = {
  companyId?: string;
  companyName: string;
  role: Role;
};

const roleLabels: Record<Role, string> = {
  OWNER: "Proprietário",
  DIRECTOR: "Diretor",
  ADMIN: "Administrador",
  ANALYST: "Gestor",
  VIEWER: "Leitura",
};

function availableRoles(actor: Role): Role[] {
  if (actor === "OWNER") return ["DIRECTOR", "ADMIN", "ANALYST", "VIEWER"];
  if (actor === "DIRECTOR") return ["ADMIN", "ANALYST", "VIEWER"];
  if (actor === "ADMIN") return ["ANALYST", "VIEWER"];
  return [];
}

const inputClass =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none transition focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100";

const labelClass = "mb-1 block text-xs font-semibold text-slate-700";

export default function CompaniesAccessWorkspace({
  companyId,
  companyName,
  role,
}: Props) {
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [currentUserId, setCurrentUserId] = useState("");

  const [modal, setModal] = useState<"add" | "edit" | null>(null);
  const [editingMember, setEditingMember] = useState<Member | null>(null);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [selectedRole, setSelectedRole] = useState<Role>("VIEWER");

  const [userSearch, setUserSearch] = useState("");
  const [searchResults, setSearchResults] = useState<SearchUser[]>([]);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [selectedUser, setSelectedUser] = useState<SearchUser | null>(null);

  const canManage = ["OWNER", "DIRECTOR", "ADMIN"].includes(role);

  const loadMembers = useCallback(async () => {
    if (!companyId || !canManage) return;

    setLoading(true);
    setError("");

    try {
      const response = await fetch(
        `/api/companies/${encodeURIComponent(companyId)}/members`,
        { cache: "no-store" }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Não foi possível carregar os acessos.");
      }

      setMembers(data.members ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao carregar os membros.");
    } finally {
      setLoading(false);
    }
  }, [companyId, canManage]);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  useEffect(() => {
    let active = true;

    fetch("/api/auth/session", { cache: "no-store" })
      .then((response) => {
        if (!response.ok) throw new Error("Sessão indisponível");
        return response.json();
      })
      .then((data) => {
        if (active) setCurrentUserId(data.user?.id ?? "");
      })
      .catch(() => {
        if (active) setCurrentUserId("");
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (modal !== "add" || userSearch.trim().length < 2 || selectedUser) {
      setSearchResults([]);
      return;
    }

    let active = true;
    const controller = new AbortController();

    const timeout = window.setTimeout(async () => {
      setSearchingUsers(true);

      try {
        const response = await fetch(
          `/api/companies/${encodeURIComponent(companyId || "")}/members/search?q=${encodeURIComponent(userSearch.trim())}`,
          { cache: "no-store", signal: controller.signal }
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || "Não foi possível pesquisar usuários.");
        }

        if (active) setSearchResults(data.users ?? []);
      } catch (err) {
        if (active && !(err instanceof DOMException && err.name === "AbortError")) {
          setError(err instanceof Error ? err.message : "Falha na busca.");
        }
      } finally {
        if (active) setSearchingUsers(false);
      }
    }, 350);

    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [companyId, modal, userSearch, selectedUser]);

  const activeMembers = members.filter(
    (member) => !member.revokedAt && !member.user.disabledAt
  );

  const revokedMembers = members.filter(
    (member) => member.revokedAt || member.user.disabledAt
  );

  const filteredMembers = members.filter((member) => {
    const term = search.trim().toLowerCase();
    if (!term) return true;

    return (
      (member.user.name ?? "").toLowerCase().includes(term) ||
      member.user.email.toLowerCase().includes(term) ||
      roleLabels[member.role].toLowerCase().includes(term)
    );
  });

  function canManageMember(member: Member) {
    if (member.role === "OWNER") return false;
    if (member.user.disabledAt || member.revokedAt) return false;
    if (member.user.id === currentUserId) return false;

    if (role === "OWNER") return true;

    if (role === "DIRECTOR") {
      return member.role === "ADMIN" ||
        member.role === "ANALYST" ||
        member.role === "VIEWER";
    }

    if (role === "ADMIN") {
      return member.role === "ANALYST" || member.role === "VIEWER";
    }

    return false;
  }

  function closeModal() {
    if (saving) return;

    setModal(null);
    setEditingMember(null);
    setName("");
    setEmail("");
    setPassword("");
    setSelectedRole("VIEWER");
    setUserSearch("");
    setSearchResults([]);
    setSelectedUser(null);
    setError("");
  }

  function openAddModal() {
    setError("");
    setNotice("");
    setName("");
    setEmail("");
    setPassword("");
    setSelectedRole(availableRoles(role)[0] ?? "VIEWER");
    setUserSearch("");
    setSearchResults([]);
    setSelectedUser(null);
    setEditingMember(null);
    setModal("add");
  }

  function openEditModal(member: Member) {
    if (!canManageMember(member)) return;

    setError("");
    setNotice("");
    setEditingMember(member);
    setName(member.user.name ?? "");
    setEmail(member.user.email);
    setSelectedRole(member.role);
    setModal("edit");
  }

  function selectExistingUser(user: SearchUser) {
    if (user.memberships.some((membership) => !membership.revokedAt)) {
      return;
    }

    setSelectedUser(user);
    setName(user.name ?? "");
    setEmail(user.email);
    setPassword("");
    setSearchResults([]);
    setUserSearch("");
  }

  async function submitAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!companyId || !modal || modal !== "add") return;

    setSaving(true);
    setError("");
    setNotice("");

    try {
      const body: Record<string, string> = {
        name: name.trim(),
        email: email.trim().toLowerCase(),
        role: selectedRole,
      };

      if (!selectedUser) body.password = password;

      const response = await fetch(
        `/api/companies/${encodeURIComponent(companyId)}/members`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Não foi possível adicionar o usuário.");
      }

      const wasReactivated = selectedUser?.memberships.some(
        (membership) => membership.revokedAt
      );

      setModal(null);
      setSelectedUser(null);
      setNotice(
        wasReactivated
          ? "Acesso reativado com sucesso."
          : "Usuário vinculado à empresa com sucesso."
      );

      setName("");
      setEmail("");
      setPassword("");
      setUserSearch("");
      await loadMembers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao adicionar usuário.");
    } finally {
      setSaving(false);
    }
  }

  async function submitEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!companyId || !editingMember || !canManageMember(editingMember)) return;

    setSaving(true);
    setError("");
    setNotice("");

    try {
      const response = await fetch(
        `/api/companies/${encodeURIComponent(companyId)}/members/${encodeURIComponent(editingMember.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: name.trim(),
            email: email.trim().toLowerCase(),
            role: selectedRole,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Não foi possível atualizar o usuário.");
      }

      setModal(null);
      setEditingMember(null);
      setNotice("Cadastro e perfil atualizados com sucesso.");
      await loadMembers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao editar usuário.");
    } finally {
      setSaving(false);
    }
  }

  async function revokeAccess(member: Member) {
    if (!companyId || !canManageMember(member)) return;

    const confirmed = window.confirm(
      `Deseja realmente revogar o acesso de ${member.user.name || member.user.email} à empresa ${companyName}?`
    );

    if (!confirmed) return;

    setSaving(true);
    setNotice("");
    setError("");

    try {
      const response = await fetch(
        `/api/companies/${encodeURIComponent(companyId)}/members/${encodeURIComponent(member.id)}`,
        { method: "DELETE" }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Não foi possível revogar o acesso.");
      }

      setNotice("Acesso revogado. O histórico do vínculo foi preservado.");
      await loadMembers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao revogar o acesso.");
    } finally {
      setSaving(false);
    }
  }

  if (!companyId) {
    return (
      <section className="panel p-8 text-center">
        <Building2 className="mx-auto text-slate-400" size={32} />
        <h2 className="mt-3 text-lg font-bold text-slate-900">Selecione uma empresa</h2>
        <p className="mt-2 text-sm text-slate-500">
          Escolha uma empresa no seletor superior para administrar seus acessos.
        </p>
      </section>
    );
  }

  if (!canManage) {
    return (
      <section className="panel p-8 text-center">
        <ShieldCheck className="mx-auto text-slate-400" size={32} />
        <h2 className="mt-3 text-lg font-bold text-slate-900">Acesso restrito</h2>
        <p className="mt-2 text-sm text-slate-500">
          Seu perfil não possui permissão para administrar usuários e acessos.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-indigo-50 px-3 py-1 text-[10px] font-semibold text-indigo-700">
            <ShieldCheck size={13} /> ADMINISTRAÇÃO
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Empresas e acessos
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Gerencie os usuários e as permissões de {companyName}.
          </p>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={openAddModal}
            disabled={saving}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
          >
            <Plus size={16} />
            Adicionar usuário
          </button>

          <button
            type="button"
            onClick={() => void loadMembers()}
            disabled={loading || saving}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
            Atualizar
          </button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="panel p-5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold tracking-wider text-slate-400">USUÁRIOS VINCULADOS</span>
            <Users size={18} className="text-indigo-600" />
          </div>
          <div className="mt-3 text-3xl font-bold text-slate-900">{members.length}</div>
          <p className="mt-1 text-xs text-slate-500">Total de vínculos registrados</p>
        </div>

        <div className="panel p-5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold tracking-wider text-slate-400">ACESSOS ATIVOS</span>
            <UserRound size={18} className="text-emerald-600" />
          </div>
          <div className="mt-3 text-3xl font-bold text-slate-900">{activeMembers.length}</div>
          <p className="mt-1 text-xs text-slate-500">Usuários habilitados na empresa</p>
        </div>

        <div className="panel p-5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold tracking-wider text-slate-400">ACESSOS INATIVOS</span>
            <ShieldCheck size={18} className="text-amber-600" />
          </div>
          <div className="mt-3 text-3xl font-bold text-slate-900">{revokedMembers.length}</div>
          <p className="mt-1 text-xs text-slate-500">Revogados ou usuários desativados</p>
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      {error && !modal && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      <section className="panel overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Usuários e permissões</h2>
            <p className="mt-1 text-xs text-slate-500">
              Consulte e administre os vínculos desta empresa.
            </p>
          </div>

          <div className="relative w-full sm:max-w-xs">
            <Search className="absolute left-3 top-2.5 text-slate-400" size={15} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar nos acessos desta empresa"
              className="h-9 w-full rounded-lg border border-slate-200 pl-9 pr-3 text-xs outline-none focus:border-indigo-400"
            />
          </div>
        </div>

        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">Carregando usuários...</div>
        ) : filteredMembers.length === 0 ? (
          <div className="p-10 text-center">
            <Users className="mx-auto text-slate-300" size={30} />
            <p className="mt-3 text-sm font-semibold text-slate-700">Nenhum usuário encontrado</p>
            <p className="mt-1 text-xs text-slate-500">
              {members.length === 0 ? "Ainda não existem vínculos nesta empresa." : "Tente ajustar sua busca."}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left">
              <thead className="bg-slate-50 text-[10px] font-bold tracking-wider text-slate-400">
                <tr>
                  <th className="px-5 py-3">USUÁRIO</th>
                  <th className="px-5 py-3">PERFIL</th>
                  <th className="px-5 py-3">SITUAÇÃO</th>
                  <th className="px-5 py-3">VINCULADO EM</th>
                  <th className="px-5 py-3 text-right">AÇÕES</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredMembers.map((member) => {
                  const active = !member.revokedAt && !member.user.disabledAt;
                  const manageable = canManageMember(member);

                  return (
                    <tr key={member.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-4">
                        <div className="text-sm font-semibold text-slate-800">
                          {member.user.name || "Nome não informado"}
                          {member.user.id === currentUserId && (
                            <span className="ml-2 text-[10px] font-medium text-indigo-600">Você</span>
                          )}
                        </div>
                        <div className="mt-1 text-xs text-slate-500">{member.user.email}</div>
                      </td>

                      <td className="px-5 py-4">
                        <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
                          {roleLabels[member.role]}
                        </span>
                      </td>

                      <td className="px-5 py-4">
                        <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold ${
                          active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"
                        }`}>
                          {member.user.disabledAt ? "Usuário desativado" : member.revokedAt ? "Acesso revogado" : "Ativo"}
                        </span>
                      </td>

                      <td className="px-5 py-4 text-xs text-slate-500">
                        {new Date(member.createdAt).toLocaleDateString("pt-BR")}
                      </td>

                      <td className="px-5 py-4">
                        <div className="flex justify-end gap-2">
                          {manageable ? (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditModal(member)}
                                disabled={saving}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                <Pencil size={13} />
                                Editar
                              </button>
                              <button
                                type="button"
                                onClick={() => void revokeAccess(member)}
                                disabled={saving}
                                className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                              >
                                Revogar
                              </button>
                            </>
                          ) : (
                            <span className="text-xs text-slate-400">Protegido</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <p className="text-xs leading-5 text-slate-400">
        O acesso OWNER é protegido e não pode ser alterado ou revogado nesta tela.
        A revogação preserva o histórico do vínculo.
      </p>

      {modal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeModal();
          }}
        >
          <div
            className="my-auto max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl"
            role="dialog"
            aria-modal="true"
            aria-labelledby="member-modal-title"
          >
            <div className="mb-5 flex items-start justify-between">
              <div>
                <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-indigo-50 px-3 py-1 text-[10px] font-semibold text-indigo-700">
                  {modal === "add" ? <UserPlus size={13} /> : <Pencil size={13} />}
                  {modal === "add" ? "NOVO ACESSO" : "EDITAR CADASTRO"}
                </div>
                <h2 id="member-modal-title" className="text-lg font-bold text-slate-900">
                  {modal === "add" ? "Adicionar usuário" : "Editar usuário"}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  {modal === "add"
                    ? `Vincule um usuário à empresa ${companyName}.`
                    : "Atualize os dados e as permissões deste usuário."}
                </p>
              </div>

              <button
                type="button"
                onClick={closeModal}
                disabled={saving}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Fechar"
              >
                <X size={18} />
              </button>
            </div>

            {error && (
              <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                {error}
              </div>
            )}

            {modal === "add" && (
              <div className="mb-5">
                <label className={labelClass}>Localizar conta existente</label>
                <div className="relative">
                  <Search className="absolute left-3 top-3 text-slate-400" size={16} />
                  <input
                    value={selectedUser ? selectedUser.email : userSearch}
                    onChange={(event) => {
                      setSelectedUser(null);
                      setName("");
                      setEmail("");
                      setUserSearch(event.target.value);
                    }}
                    placeholder="Digite pelo menos 2 caracteres..."
                    className={`${inputClass} pl-9`}
                    disabled={saving || !!selectedUser}
                  />
                  {selectedUser && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedUser(null);
                        setName("");
                        setEmail("");
                        setUserSearch("");
                      }}
                      className="absolute right-2 top-2 rounded-md p-1 text-slate-400 hover:bg-slate-100"
                      aria-label="Remover usuário selecionado"
                    >
                      <X size={15} />
                    </button>
                  )}
                </div>

                {searchingUsers && (
                  <p className="mt-2 text-xs text-slate-500">Pesquisando contas...</p>
                )}

                {!selectedUser && searchResults.length > 0 && (
                  <div className="mt-2 max-h-48 overflow-y-auto rounded-lg border border-slate-200">
                    {searchResults.map((user) => {
                      const activeMembership = user.memberships.some(
                        (membership) => !membership.revokedAt
                      );
                      const revokedMembership = user.memberships.some(
                        (membership) => !!membership.revokedAt
                      );

                      return (
                        <button
                          key={user.id}
                          type="button"
                          disabled={activeMembership || saving}
                          onClick={() => selectExistingUser(user)}
                          className="flex w-full items-center justify-between gap-3 border-b border-slate-100 px-3 py-3 text-left last:border-0 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-semibold text-slate-800">
                              {user.name || "Nome não informado"}
                            </span>
                            <span className="block truncate text-xs text-slate-500">{user.email}</span>
                          </span>
                          <span className="shrink-0 text-[10px] font-semibold text-slate-500">
                            {activeMembership
                              ? "Já possui acesso"
                              : revokedMembership
                                ? "Reativar acesso"
                                : "Selecionar"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {!selectedUser && userSearch.trim().length >= 2 &&
                  !searchingUsers && searchResults.length === 0 && (
                    <p className="mt-2 text-xs text-slate-500">
                      Nenhuma conta encontrada. Você pode cadastrar um novo usuário abaixo.
                    </p>
                  )}

                {selectedUser && (
                  <div className="mt-2 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
                    <RotateCcw size={15} />
                    Conta existente selecionada. A senha atual será preservada.
                  </div>
                )}
              </div>
            )}

            <form
              onSubmit={modal === "add" ? submitAdd : submitEdit}
              className="space-y-4"
            >
              <div>
                <label className={labelClass}>Nome completo *</label>
                <input
                  required
                  minLength={2}
                  maxLength={160}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Nome do usuário"
                  className={inputClass}
                  disabled={saving || !!selectedUser}
                />
              </div>

              <div>
                <label className={labelClass}>E-mail *</label>
                <div className="relative">
                  <Mail className="absolute left-3 top-3 text-slate-400" size={15} />
                  <input
                    required
                    type="email"
                    maxLength={254}
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="usuario@empresa.com"
                    className={`${inputClass} pl-9`}
                    disabled={saving || !!selectedUser}
                  />
                </div>
              </div>

              {modal === "add" && !selectedUser && (
                <div>
                  <label className={labelClass}>Senha inicial *</label>
                  <input
                    required
                    type="password"
                    minLength={14}
                    maxLength={72}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="Mínimo de 14 caracteres"
                    className={inputClass}
                    autoComplete="new-password"
                  />
                  <p className="mt-1 text-[11px] leading-4 text-slate-500">
                    Defina uma senha inicial e compartilhe-a com segurança. A senha não será exibida novamente.
                  </p>
                </div>
              )}

              {modal === "edit" && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-800">
                  Nome e e-mail pertencem à conta global do usuário. A alteração será refletida em todas as empresas às quais ele estiver vinculado.
                </div>
              )}

              <div>
                <label className={labelClass}>Perfil de acesso *</label>
                <select
                  value={selectedRole}
                  onChange={(event) => setSelectedRole(event.target.value as Role)}
                  className={inputClass}
                  disabled={saving}
                >
                  {availableRoles(role).map((option) => (
                    <option key={option} value={option}>
                      {roleLabels[option]}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-slate-500">
                  As opções disponíveis dependem do seu próprio nível de acesso.
                </p>
              </div>

              <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={saving}
                  className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving || !name.trim() || !email.trim()}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {saving ? (
                    <>
                      <RefreshCw size={15} className="animate-spin" />
                      Salvando...
                    </>
                  ) : modal === "add" ? (
                    "Adicionar usuário"
                  ) : (
                    "Salvar alterações"
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
