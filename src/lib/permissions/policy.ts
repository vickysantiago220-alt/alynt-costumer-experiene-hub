import type { MembershipRole } from "@prisma/client";

export type Permission =
  | "clients:read" | "clients:write"
  | "solutions:read" | "solutions:write"
  | "surveys:read" | "surveys:write"
  | "cycles:read" | "cycles:write"
  | "questions:read" | "questions:write"
  | "responses:read" | "responses:write"
  | "actionPlans:read" | "actionPlans:write"
  | "integrations:read" | "integrations:manage"
  | "companies:manage-memberships";

const readPermissions: Permission[] = [
  "clients:read", "solutions:read", "surveys:read", "cycles:read", "questions:read",
  "responses:read", "actionPlans:read", "integrations:read",
];

const adminPermissions: Permission[] = [
  ...readPermissions, "clients:write", "solutions:write", "surveys:write", "cycles:write",
  "questions:write", "responses:write", "actionPlans:write", "integrations:manage",
  "companies:manage-memberships",
];

const permissionsByRole: Record<MembershipRole, ReadonlySet<Permission>> = {
  OWNER: new Set(adminPermissions),
  DIRECTOR: new Set(adminPermissions),
  ADMIN: new Set(adminPermissions),
  ANALYST: new Set([
    ...readPermissions, "clients:write", "solutions:write", "responses:write", "actionPlans:write",
  ]),
  VIEWER: new Set(readPermissions),
};

export function hasPermission(role: MembershipRole, permission: Permission): boolean {
  return permissionsByRole[role].has(permission);
}

export function requirePermission(role: MembershipRole, permission: Permission): void {
  if (!hasPermission(role, permission)) {
    const error = new Error(`Permission denied: ${permission}`);
    error.name = "ForbiddenError";
    throw error;
  }
}

/** OWNER represents the director profile; ADMIN represents an organization administrator. */
export const roleProfiles = {
  administrator: "ADMIN" satisfies MembershipRole,
  director: "DIRECTOR" satisfies MembershipRole,
  manager: "ANALYST" satisfies MembershipRole,
} as const;
