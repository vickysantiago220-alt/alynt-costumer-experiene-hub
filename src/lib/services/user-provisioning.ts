import { MembershipRole, PrismaClient } from "@prisma/client";
import { z } from "zod";
import type { TenantContext } from "@/lib/tenancy/context";
import { requirePermission } from "@/lib/permissions/policy";
import { hashPassword, isPasswordWithinBcryptLimit } from "@/lib/auth/password";

const provisionSchema = z.object({
  name: z.string().trim().min(1).max(160),
  email: z.string().trim().email().max(320).transform((value) => value.toLowerCase()),
  password: z.string().min(14).max(72).refine(isPasswordWithinBcryptLimit, "Password exceeds bcrypt's 72-byte limit").optional(),
  role: z.nativeEnum(MembershipRole),
}).strict();

/** Server-only provisioning operation. There is deliberately no public signup route. */
export class UserProvisioningService {
  constructor(private readonly prisma: PrismaClient) {}

  async provisionMembership(context: TenantContext, input: unknown) {
    requirePermission(context.role, "companies:manage-memberships");
    const data = provisionSchema.parse(input);
    const elevatedTarget = ["OWNER", "DIRECTOR", "ADMIN"].includes(data.role);
    if (elevatedTarget && !["OWNER", "DIRECTOR"].includes(context.role)) {
      throw new Error("Only an owner or director may provision an elevated membership");
    }
    return this.prisma.$transaction(async (tx) => {
      const existingUser = await tx.user.findUnique({ where: { email: data.email }, select: { id: true, disabledAt: true } });
      if (existingUser?.disabledAt) throw new Error("Disabled user accounts cannot be provisioned");
      if (existingUser && data.password) throw new Error("Password changes require a separate credential-reset flow");
      if (!existingUser && !data.password) throw new Error("A one-time password is required when provisioning a new account");
      const user = existingUser
        ? await tx.user.findUniqueOrThrow({ where: { id: existingUser.id }, select: { id: true, name: true, email: true } })
        : await tx.user.create({ data: { name: data.name, email: data.email, passwordHash: await hashPassword(data.password!) }, select: { id: true, name: true, email: true } });
      const membership = await tx.membership.upsert({
        where: { companyId_userId: { companyId: context.companyId, userId: user.id } },
        create: { companyId: context.companyId, userId: user.id, role: data.role },
        update: { role: data.role, revokedAt: null },
        select: { id: true, companyId: true, role: true },
      });
      return { user, membership };
    });
  }
}
