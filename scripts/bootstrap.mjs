import { mkdir, appendFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { z } from "zod";
import {
  BOOTSTRAP_COMPANIES,
  BOOTSTRAP_DATABASE,
  BootstrapPolicyError,
  buildBootstrapPlan,
  REQUIRED_PROFILES,
} from "./bootstrap-policy.mjs";
import { bootstrapFailureCode, createAuthenticatedPrisma, failureAuditRecord } from "./bootstrap-runtime.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, "..");
const auditPath = path.join(projectRoot, "logs", "bootstrap-audit.jsonl");
let prisma;
const passwordSchema = z.string().min(14).refine((value) => !bcrypt.truncates(value));

class BootstrapAbort extends Error {
  constructor(code) { super(code); this.code = code; }
}

async function askLine(prompt) {
  const rl = createInterface({ input: stdin, output: stdout, terminal: true });
  try { return (await rl.question(prompt)).trim(); }
  finally { rl.close(); }
}

async function askHidden(prompt) {
  if (!stdin.isTTY || typeof stdin.setRawMode !== "function") throw new BootstrapAbort("interactive_tty_required");
  stdout.write(prompt);
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding("utf8");
  return new Promise((resolve, reject) => {
    let value = "";
    const finish = (error) => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdout.write("\n");
      if (error) reject(error); else resolve(value);
    };
    const onData = (chunk) => {
      for (const char of String(chunk)) {
        if (char === "\u0003") return finish(new BootstrapAbort("operator_cancelled"));
        if (char === "\r" || char === "\n") return finish();
        if (char === "\u007f" || char === "\b") value = value.slice(0, -1);
        else if (char >= " ") value += char;
      }
    };
    stdin.on("data", onData);
  });
}

async function writeAudit(record) {
  await mkdir(path.dirname(auditPath), { recursive: true });
  await appendFile(auditPath, `${JSON.stringify({ at: new Date().toISOString(), ...record })}\n`, { encoding: "utf8", mode: 0o600 });
}

async function verifyDatabaseTarget() {
  const [identity] = await prisma.$queryRaw`
    SELECT current_database() AS database,
           current_user AS role,
           pg_encoding_to_char(db.encoding) AS encoding,
           pg_get_userbyid(db.datdba) AS owner,
           role.rolsuper AS superuser
      FROM pg_database AS db
      JOIN pg_roles AS role ON role.rolname = current_user
     WHERE db.datname = current_database()
  `;
  if (!identity || identity.database !== BOOTSTRAP_DATABASE || identity.role !== "postgres" || identity.owner !== "postgres" || identity.encoding !== "UTF8" || !identity.superuser) {
    throw new BootstrapAbort("database_target_or_admin_role_mismatch");
  }

  return identity;
}

async function verifyInitialMigration() {
  const [migrationTable] = await prisma.$queryRaw`SELECT to_regclass('public."_prisma_migrations"') IS NOT NULL AS present`;
  if (!migrationTable?.present) throw new BootstrapAbort("initial_migration_not_applied");
  const [migration] = await prisma.$queryRaw`
    SELECT EXISTS (
      SELECT 1 FROM public."_prisma_migrations"
       WHERE migration_name = '202611260001_init_customer_experience_hub'
         AND finished_at IS NOT NULL
         AND rolled_back_at IS NULL
    ) AS applied
  `;
  if (!migration?.applied) throw new BootstrapAbort("initial_migration_not_applied");
}

async function collectProfiles() {
  const profiles = [];
  for (const required of REQUIRED_PROFILES) {
    const name = await askLine(`Nome completo de ${required.label}: `);
    const email = await askLine(`E-mail de ${required.label}: `);
    profiles.push({ key: required.key, label: required.label, name, email, roles: required.roles });
  }

  const managerCountText = await askLine("Quantos gestores deseja provisionar agora? (0 a 100; Enter = 0): ");
  const managerCount = managerCountText === "" ? 0 : Number(managerCountText);
  if (!Number.isInteger(managerCount) || managerCount < 0 || managerCount > 100) throw new BootstrapAbort("invalid_manager_count");
  for (let i = 0; i < managerCount; i += 1) {
    const name = await askLine(`Nome completo do gestor ${i + 1}: `);
    const email = await askLine(`E-mail do gestor ${i + 1}: `);
    const companyChoice = await askLine(`Empresa do gestor ${i + 1} (1 EvolutionSoft, 2 Evolution MKT): `);
    if (companyChoice !== "1" && companyChoice !== "2") throw new BootstrapAbort("invalid_manager_company");
    const companySlug = companyChoice === "1" ? "evolutionsoft" : "evolution-mkt";
    profiles.push({
      key: `manager-${i + 1}`,
      label: `Gestor ${i + 1}`,
      name,
      email,
      roles: [{ companySlug, role: "ANALYST" }],
    });
  }
  return profiles;
}

async function loadExistingCompanies() {
  return prisma.company.findMany({
    where: { slug: { in: BOOTSTRAP_COMPANIES.map((company) => company.slug) } },
    select: { id: true, slug: true, name: true, archivedAt: true },
  });
}

async function loadExistingUsers(profiles) {
  const users = [];
  for (const profile of profiles) {
    const matches = await prisma.user.findMany({
      where: { email: { equals: profile.email.trim().toLowerCase(), mode: "insensitive" } },
      select: {
        id: true,
        email: true,
        passwordHash: true,
        disabledAt: true,
        memberships: { select: { role: true, revokedAt: true, company: { select: { slug: true } } } },
      },
    });
    if (matches.length > 1) throw new BootstrapAbort("case_insensitive_duplicate_users");
    const user = matches[0];
    users.push(user ? {
      ...user,
      memberships: user.memberships.map((membership) => ({
        companySlug: membership.company.slug,
        role: membership.role,
        revokedAt: membership.revokedAt,
      })),
    } : null);
  }
  return users;
}

async function requestNewUserHashes(plan) {
  const hashes = new Map();
  for (const profile of plan.usersToCreate) {
    let password = await askHidden(`Senha de ${profile.label} (mínimo 14 caracteres; entrada oculta): `);
    let confirmation = await askHidden(`Confirme a senha de ${profile.label}: `);
    const valid = passwordSchema.safeParse(password);
    if (!valid.success || password !== confirmation) {
      password = "";
      confirmation = "";
      throw new BootstrapAbort("new_user_password_invalid_or_mismatch");
    }
    const hash = await bcrypt.hash(password, 12);
    hashes.set(profile.email, hash);
    password = "";
    confirmation = "";
  }
  return hashes;
}

function safePlanSummary(plan) {
  const lines = [
    `Banco: ${BOOTSTRAP_DATABASE}`,
    `Empresas novas: ${plan.companiesToCreate.length}`,
    `Usuários novos: ${plan.usersToCreate.length}`,
    `Memberships novas: ${plan.membershipsToCreate.length}`,
  ];
  for (const profile of plan.profiles) {
    lines.push(`- ${profile.name} <${profile.email}>: ${profile.roles.map((entry) => `${entry.role} em ${entry.companySlug}`).join(", ")}`);
  }
  return lines.join("\n");
}

async function applyPlan(profiles, passwordHashes) {
  return prisma.$transaction(async (tx) => {
    const companyBySlug = new Map();
    let companiesCreated = 0;
    for (const expected of BOOTSTRAP_COMPANIES) {
      let company = await tx.company.findUnique({ where: { slug: expected.slug } });
      if (!company) {
        company = await tx.company.create({ data: expected });
        companiesCreated += 1;
      }
      if (company.name !== expected.name || company.archivedAt) throw new BootstrapAbort("company_conflict_during_commit");
      companyBySlug.set(company.slug, company);
    }

    let usersCreated = 0;
    let membershipsCreated = 0;
    for (const profile of profiles) {
      const matches = await tx.user.findMany({
        where: { email: { equals: profile.email.trim().toLowerCase(), mode: "insensitive" } },
        select: { id: true, email: true, passwordHash: true, disabledAt: true },
      });
      if (matches.length > 1) throw new BootstrapAbort("case_insensitive_duplicate_users_during_commit");
      let user = matches[0];
      if (user?.disabledAt) throw new BootstrapAbort("disabled_user_during_commit");
      if (!user) {
        const passwordHash = passwordHashes.get(profile.email);
        if (!passwordHash) throw new BootstrapAbort("missing_new_user_hash");
        user = await tx.user.create({
          data: { name: profile.name.trim(), email: profile.email.trim().toLowerCase(), passwordHash },
          select: { id: true, email: true, passwordHash: true, disabledAt: true },
        });
        usersCreated += 1;
      } else if (!user.passwordHash) {
        throw new BootstrapAbort("existing_user_without_password_hash_during_commit");
      }

      for (const desired of profile.roles) {
        const company = companyBySlug.get(desired.companySlug);
        const existing = await tx.membership.findUnique({
          where: { companyId_userId: { companyId: company.id, userId: user.id } },
          select: { role: true, revokedAt: true },
        });
        if (existing) {
          if (existing.revokedAt || existing.role !== desired.role) throw new BootstrapAbort("membership_conflict_during_commit");
          continue;
        }
        await tx.membership.create({ data: { companyId: company.id, userId: user.id, role: desired.role } });
        membershipsCreated += 1;
      }
    }
    return { companiesCreated, usersCreated, membershipsCreated };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

let result = "failed";
let counters = { companiesCreated: 0, usersCreated: 0, membershipsCreated: 0 };
async function main() {
let stage = "startup";
try {
  if (!stdin.isTTY || !stdout.isTTY) throw new BootstrapAbort("interactive_tty_required");
  stage = "connection";
  let databasePassword = await askHidden("Senha PostgreSQL de postgres (entrada oculta): ");
  try {
    if (!databasePassword) throw new BootstrapAbort("database_password_required");
    prisma = createAuthenticatedPrisma(databasePassword);
  } finally {
    databasePassword = "";
  }
  await prisma.$connect();

  stage = "database_validation";
  await verifyDatabaseTarget();

  stage = "migration_validation";
  await verifyInitialMigration();

  stage = "profile_collection";
  const profiles = await collectProfiles();

  stage = "company_read";
  const companies = await loadExistingCompanies();
  stage = "user_read";
  const users = await loadExistingUsers(profiles);

  stage = "planning";
  const plan = buildBootstrapPlan({ profiles, companies, users });

  stage = "password_collection";
  const hashes = await requestNewUserHashes(plan);

  stdout.write(`\nPlano do bootstrap (senhas omitidas):\n${safePlanSummary(plan)}\n`);
  stage = "confirmation";
  const confirmation = await askLine(`\nPara confirmar, digite exatamente BOOTSTRAP ${BOOTSTRAP_DATABASE}: `);
  if (confirmation !== `BOOTSTRAP ${BOOTSTRAP_DATABASE}`) throw new BootstrapAbort("confirmation_not_matched");

  stage = "transaction";
  const applied = await applyPlan(plan.profiles, hashes);
  counters = applied;
  result = "success";

  try {
    await writeAudit({
      operation: "initial_bootstrap",
      database: BOOTSTRAP_DATABASE,
      result,
      ...counters,
      managersProvided: profiles.length - REQUIRED_PROFILES.length,
    });
  } catch {
    stdout.write("Bootstrap concluído; o log operacional não pôde ser gravado (audit_write_failed). Consulte o banco antes de repetir.\n");
    process.exitCode = 2;
  }

  stdout.write(`Bootstrap concluído. Empresas criadas: ${counters.companiesCreated}; usuários criados: ${counters.usersCreated}; memberships criadas: ${counters.membershipsCreated}.\n`);
} catch (error) {
  const failureCode = error instanceof BootstrapPolicyError || error instanceof BootstrapAbort
    ? error.code
    : bootstrapFailureCode(stage, error);
  result = error?.code === "confirmation_not_matched" || error?.code === "operator_cancelled" ? "aborted" : "failed";
  try {
    await writeAudit({ ...failureAuditRecord(failureCode), result });
  } catch { /* Keep the terminal result useful without printing exception details. */ }
  stdout.write(`Bootstrap não concluído na etapa ${stage} (${failureCode}). Nenhuma senha foi registrada.\n`);
  process.exitCode = 1;
} finally {
  if (prisma) await prisma.$disconnect();
}
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
