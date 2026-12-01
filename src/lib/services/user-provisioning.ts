import { MembershipRole, PrismaClient } from "@prisma/client";
import { z } from "zod";
import type { TenantContext } from "@/lib/tenancy/context";
import { requirePermission } from "@/lib/permissions/policy";
import { hashPassword, isPasswordWithinBcryptLimit } from "@/lib/auth/password";
import { ServiceConflictError } from "@/lib/services/errors";

const provisionSchema = z.object({
  name: z.string().trim().min(2).max(160),
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  password: z.string().min(14).max(72).refine(
    isPasswordWithinBcryptLimit,
    "A senha excede o limite permitido."
  ).optional(),
  role: z.nativeEnum(MembershipRole).refine(
    (role) => role !== "OWNER",
    "O perfil OWNER é exclusivo e não pode ser atribuído."
  ),
}).strict();

function forbidden(message: string) {
  const error = new Error(message);
  error.name = "ForbiddenError";
  return error;
}

function canManageTarget(
  actorRole: MembershipRole,
  targetRole: MembershipRole
): boolean {
  if (targetRole === "OWNER") return false;

  if (actorRole === "OWNER") return true;

  if (actorRole === "DIRECTOR") {
    return targetRole === "ADMIN" ||
      targetRole === "ANALYST" ||
      targetRole === "VIEWER";
  }

  if (actorRole === "ADMIN") {
    return targetRole === "ANALYST" || targetRole === "VIEWER";
  }

  return false;
}

function canAssignRole(
  actorRole: MembershipRole,
  targetRole: MembershipRole
): boolean {
  if (targetRole === "OWNER") return false;

  if (actorRole === "OWNER") return true;

  if (actorRole === "DIRECTOR") {
    return targetRole === "ADMIN" ||
      targetRole === "ANALYST" ||
      targetRole === "VIEWER";
  }

  if (actorRole === "ADMIN") {
    return targetRole === "ANALYST" || targetRole === "VIEWER";
  }

  return false;
}

export class UserProvisioningService {
  constructor(private readonly prisma: PrismaClient) {}

  async provisionMembership(context: TenantContext, input: unknown) {
    requirePermission(context.role, "companies:manage-memberships");

    const data = provisionSchema.parse(input);

    if (!canAssignRole(context.role, data.role)) {
      throw forbidden("Seu perfil não pode conceder esse nível de acesso.");
    }

    return this.prisma.$transaction(async (tx) => {
      const existingUser = await tx.user.findUnique({
        where: { email: data.email },
        select: {
          id: true,
          disabledAt: true,
        },
      });

      if (existingUser?.disabledAt) {
        throw new ServiceConflictError(
          "Esta conta está desativada e não pode receber novos acessos."
        );
      }

      if (existingUser && data.password) {
        throw new ServiceConflictError(
          "A senha de uma conta existente não pode ser alterada por este cadastro."
        );
      }

      if (!existingUser && !data.password) {
        throw new ServiceConflictError(
          "Informe uma senha inicial com pelo menos 14 caracteres."
        );
      }

      const user = existingUser
        ? await tx.user.findUniqueOrThrow({
            where: { id: existingUser.id },
            select: { id: true, name: true, email: true },
          })
        : await tx.user.create({
            data: {
              name: data.name,
              email: data.email,
              passwordHash: await hashPassword(data.password!),
            },
            select: { id: true, name: true, email: true },
          });

      const existingMembership = await tx.membership.findUnique({
        where: {
          companyId_userId: {
            companyId: context.companyId,
            userId: user.id,
          },
        },
        select: {
          id: true,
          role: true,
          revokedAt: true,
        },
      });

      if (existingMembership && !existingMembership.revokedAt) {
        throw new ServiceConflictError(
          "Este usuário já possui acesso ativo a esta empresa."
        );
      }

      if (existingMembership) {
        if (!canManageTarget(context.role, existingMembership.role)) {
          throw forbidden(
            "Você não tem permissão para reativar este nível de acesso."
          );
        }
      }

      const membership = existingMembership
        ? await tx.membership.update({
            where: { id: existingMembership.id },
            data: {
              role: data.role,
              revokedAt: null,
            },
            select: {
              id: true,
              companyId: true,
              role: true,
              createdAt: true,
              revokedAt: true,
            },
          })
        : await tx.membership.create({
            data: {
              companyId: context.companyId,
              userId: user.id,
              role: data.role,
            },
            select: {
              id: true,
              companyId: true,
              role: true,
              createdAt: true,
              revokedAt: true,
            },
          });

      return { user, membership };
    });
  }
}
