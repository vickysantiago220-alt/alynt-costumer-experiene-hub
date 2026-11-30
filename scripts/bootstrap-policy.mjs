export const BOOTSTRAP_DATABASE = "customer_experience_hub";

export const BOOTSTRAP_COMPANIES = [
  { slug: "evolutionsoft", name: "EvolutionSoft" },
  { slug: "evolution-mkt", name: "Evolution MKT" },
];

export const REQUIRED_PROFILES = [
  { key: "victoria", label: "Victória", roles: [{ companySlug: "evolutionsoft", role: "ADMIN" }, { companySlug: "evolution-mkt", role: "ADMIN" }] },
  { key: "matheus", label: "Matheus", roles: [{ companySlug: "evolutionsoft", role: "DIRECTOR" }, { companySlug: "evolution-mkt", role: "DIRECTOR" }] },
];

export class BootstrapPolicyError extends Error {
  constructor(code) {
    super(code);
    this.name = "BootstrapPolicyError";
    this.code = code;
  }
}

export function buildBootstrapPlan({ profiles, companies, users }) {
  const normalizedProfiles = profiles.map((profile) => ({
    ...profile,
    name: profile.name.trim(),
    email: profile.email.trim().toLowerCase(),
  }));

  if (normalizedProfiles.some((profile) => !profile.name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email))) {
    throw new BootstrapPolicyError("invalid_profile");
  }
  const emails = normalizedProfiles.map((profile) => profile.email);
  if (new Set(emails).size !== emails.length) throw new BootstrapPolicyError("duplicate_email_in_request");

  const companyBySlug = new Map(companies.map((company) => [company.slug, company]));
  const companiesToCreate = BOOTSTRAP_COMPANIES.filter((expected) => {
    const existing = companyBySlug.get(expected.slug);
    if (!existing) return true;
    if (existing.name !== expected.name || existing.archivedAt) throw new BootstrapPolicyError("company_conflict");
    return false;
  });

  const usersByEmail = new Map(users.filter(Boolean).map((user) => [user.email.trim().toLowerCase(), user]));
  const usersToCreate = [];
  const membershipsToCreate = [];

  for (const profile of normalizedProfiles) {
    const existingUser = usersByEmail.get(profile.email);
    if (existingUser?.disabledAt) throw new BootstrapPolicyError("disabled_user_conflict");
    if (existingUser && !existingUser.passwordHash) throw new BootstrapPolicyError("existing_user_without_password_hash");
    if (!existingUser) usersToCreate.push(profile);

    const membershipBySlug = new Map((existingUser?.memberships ?? []).map((membership) => [membership.companySlug, membership]));
    for (const desired of profile.roles) {
      if (!BOOTSTRAP_COMPANIES.some((company) => company.slug === desired.companySlug)) {
        throw new BootstrapPolicyError("unknown_company");
      }
      const membership = membershipBySlug.get(desired.companySlug);
      if (!membership) {
        membershipsToCreate.push({ email: profile.email, companySlug: desired.companySlug, role: desired.role });
      } else if (membership.revokedAt || membership.role !== desired.role) {
        throw new BootstrapPolicyError("membership_conflict");
      }
    }
  }

  return { profiles: normalizedProfiles, companiesToCreate, usersToCreate, membershipsToCreate };
}
