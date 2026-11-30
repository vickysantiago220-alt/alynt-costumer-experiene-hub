import { BOOTSTRAP_COMPANIES, REQUIRED_PROFILES, buildBootstrapPlan } from "../scripts/bootstrap-policy.mjs";
import { describe, expect, it } from "vitest";

const inputProfiles = () => [
  { key: "victoria", name: "Victória", email: "victoria@example.test", roles: REQUIRED_PROFILES[0].roles },
  { key: "matheus", name: "Matheus", email: "matheus@example.test", roles: REQUIRED_PROFILES[1].roles },
];

describe("administrative bootstrap policy", () => {
  it("plans both companies and the required memberships without embedding credentials", () => {
    const plan = buildBootstrapPlan({ profiles: inputProfiles(), companies: [], users: [] });
    expect(plan.companiesToCreate).toEqual(BOOTSTRAP_COMPANIES);
    expect(plan.membershipsToCreate).toHaveLength(4);
    expect(plan.membershipsToCreate.map((membership: { role: string }) => membership.role)).toEqual(["ADMIN", "ADMIN", "DIRECTOR", "DIRECTOR"]);
    expect(plan.usersToCreate.map((user: { email: string }) => user.email)).toEqual(["victoria@example.test", "matheus@example.test"]);
  });

  it("is idempotent when companies, users and memberships already match", () => {
    const profiles = inputProfiles();
    const companies = BOOTSTRAP_COMPANIES.map((company: { slug: string; name: string }) => ({ ...company, archivedAt: null }));
    const users = profiles.map((profile, i) => ({
      email: profile.email, passwordHash: `bcrypt-hash-${i}`, disabledAt: null,
      memberships: profile.roles.map((role: { companySlug: string; role: string }) => ({ ...role, revokedAt: null })),
    }));
    const plan = buildBootstrapPlan({ profiles, companies, users });
    expect(plan.companiesToCreate).toEqual([]);
    expect(plan.usersToCreate).toEqual([]);
    expect(plan.membershipsToCreate).toEqual([]);
  });

  it("rejects duplicate emails and conflicting memberships", () => {
    const profiles = inputProfiles();
    profiles[1].email = " VICTORIA@example.test ";
    expect(() => buildBootstrapPlan({ profiles, companies: [], users: [] })).toThrowError(
      expect.objectContaining({ code: "duplicate_email_in_request" }),
    );
    const conflict = inputProfiles();
    expect(() => buildBootstrapPlan({
      profiles: conflict,
      companies: [],
      users: [{ email: conflict[0].email, passwordHash: "existing-hash", disabledAt: null, memberships: [{ companySlug: "evolutionsoft", role: "VIEWER", revokedAt: null }] }],
    })).toThrowError(expect.objectContaining({ code: "membership_conflict" }));
  });

  it("rejects disabled users and never requests an existing user's password reset", () => {
    const profiles = inputProfiles();
    const existing = { email: profiles[0].email, passwordHash: "unchanged-hash", disabledAt: null, memberships: [] };
    const plan = buildBootstrapPlan({ profiles, companies: [], users: [existing, null] });
    expect(plan.usersToCreate.map((user: { email: string }) => user.email)).toEqual([profiles[1].email]);
    expect(existing.passwordHash).toBe("unchanged-hash");
    expect(() => buildBootstrapPlan({
      profiles, companies: [], users: [{ ...existing, disabledAt: new Date() }, null],
    })).toThrowError(expect.objectContaining({ code: "disabled_user_conflict" }));
  });
});
