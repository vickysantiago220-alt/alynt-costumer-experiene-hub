import { MembershipRole } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { identityFromRequest } from "@/lib/auth/session";
import { requireTenantContext } from "@/lib/tenancy/context";
import { requirePermission } from "@/lib/permissions/policy";
import { apiErrorResponse } from "@/lib/api/errors";
import { ServiceConflictError, ServiceNotFoundError } from "@/lib/services/errors";

type RouteParams = {
  params: Promise<{ companyId: string; membershipId: string }>;
};

const updateSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  email: z.string().trim().toLowerCase().email().max(254).optional(),
  role: z.nativeEnum(MembershipRole).refine(
    (role) => role !== "OWNER",
    "O perfil OWNER é exclusivo e não pode ser atribuído."
  ).optional(),
}).strict().refine(
  (data) => Object.keys(data).length > 0,
  "Informe pelo menos um campo para atualizar."
);

function canManageTarget(
  actorRole: MembershipRole,
  targetRole: MembershipRole
): boolean {
  if (targetRole === "OWNER") return false;
  if (actorRole === "OWNER") return true;

  if (actorRole === "DIRECTOR") {
    return targetRole !== "DIRECTOR";
  }

  if (actorRole === "ADMIN") {
    return targetRole === "ANALYST" || targetRole === "VIEWER";
  }

  return false;
}

function forbidden(message: string) {
  const error = new Error(message);
  error.name = "ForbiddenError";
  return error;
}

async function getAuthorizedContext(request: Request, companyId: string) {
  const context = await requireTenantContext(
    prisma,
    identityFromRequest(request),
    companyId
  );

  requirePermission(context.role, "companies:manage-memberships");

  return context;
}

export async function PATCH(request: Request, { params }: RouteParams) {
  try {
    const { companyId, membershipId } = await params;
    const context = await getAuthorizedContext(request, companyId);

    const body: unknown = await request.json();
    const data = updateSchema.parse(body);

    const result = await prisma.$transaction(async (tx) => {
      const membership = await tx.membership.findFirst({
        where: {
          id: membershipId,
          companyId: context.companyId,
        },
        select: {
          id: true,
          role: true,
          revokedAt: true,
          userId: true,
        },
      });

      if (!membership) throw new ServiceNotFoundError("Membership");

      if (membership.revokedAt) {
        throw new ServiceConflictError("Este acesso já foi revogado.");
      }

      if (membership.role === "OWNER") {
        throw forbidden("O vínculo OWNER é protegido e não pode ser alterado.");
      }

      if (membership.userId === context.userId) {
        throw forbidden("Você não pode alterar seu próprio cadastro ou perfil.");
      }

      if (!canManageTarget(context.role, membership.role)) {
        throw forbidden("Você não tem permissão para administrar este perfil.");
      }

      if (data.role === "DIRECTOR" && context.role !== "OWNER") {
        throw forbidden("Somente o OWNER pode atribuir o perfil DIRECTOR.");
      }

      if (
        data.role &&
        ["ADMIN", "DIRECTOR"].includes(data.role) &&
        !["OWNER", "DIRECTOR"].includes(context.role)
      ) {
        throw forbidden("Você não pode atribuir este nível de acesso.");
      }

      if (data.email) {
        const existingUser = await tx.user.findUnique({
          where: { email: data.email },
          select: { id: true },
        });

        if (existingUser && existingUser.id !== membership.userId) {
          throw new ServiceConflictError(
            "Este e-mail já está cadastrado para outro usuário."
          );
        }
      }

      await tx.user.update({
        where: { id: membership.userId },
        data: {
          ...(data.name !== undefined ? { name: data.name } : {}),
          ...(data.email !== undefined ? { email: data.email } : {}),
        },
      });

      return tx.membership.update({
        where: { id: membership.id },
        data: {
          ...(data.role !== undefined ? { role: data.role } : {}),
        },
        select: {
          id: true,
          role: true,
          createdAt: true,
          revokedAt: true,
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              disabledAt: true,
            },
          },
        },
      });
    });

    return NextResponse.json(
      { member: result },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(request: Request, { params }: RouteParams) {
  try {
    const { companyId, membershipId } = await params;
    const context = await getAuthorizedContext(request, companyId);

    const membership = await prisma.membership.findFirst({
      where: {
        id: membershipId,
        companyId: context.companyId,
      },
      select: {
        id: true,
        role: true,
        revokedAt: true,
        userId: true,
      },
    });

    if (!membership) throw new ServiceNotFoundError("Membership");

    if (membership.revokedAt) {
      throw new ServiceConflictError("Este acesso já foi revogado.");
    }

    if (membership.role === "OWNER") {
      throw forbidden("O vínculo OWNER é protegido e não pode ser revogado.");
    }

    if (membership.userId === context.userId) {
      throw forbidden("Você não pode revogar seu próprio acesso.");
    }

    if (!canManageTarget(context.role, membership.role)) {
      throw forbidden("Você não tem permissão para revogar este perfil.");
    }

    const updated = await prisma.$transaction(async (tx) => {
      const activeAdministrators = await tx.membership.count({
        where: {
          companyId: context.companyId,
          revokedAt: null,
          user: { is: { disabledAt: null } },
          role: { in: ["OWNER", "DIRECTOR", "ADMIN"] },
        },
      });

      if (
        ["OWNER", "DIRECTOR", "ADMIN"].includes(membership.role) &&
        activeAdministrators <= 1
      ) {
        throw new ServiceConflictError(
          "Não é possível revogar o último acesso administrativo ativo da empresa."
        );
      }

      return tx.membership.update({
        where: { id: membership.id },
        data: { revokedAt: new Date() },
        select: {
          id: true,
          role: true,
          revokedAt: true,
        },
      });
    });

    return NextResponse.json(
      { member: updated },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    return apiErrorResponse(error);
  }
}
