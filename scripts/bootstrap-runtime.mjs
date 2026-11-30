import { PrismaClient } from "@prisma/client";

const BOOTSTRAP_URL = "postgresql://postgres@localhost:5432/customer_experience_hub?schema=public";

/** Build an authenticated URL in memory for the same fixed target used by scripts/local.ps1. */
export function createAuthenticatedPrisma(password, PrismaClientClass = PrismaClient) {
  if (typeof password !== "string" || password.length === 0) {
    const error = new Error("database_password_required");
    error.code = "database_password_required";
    throw error;
  }
  const url = new URL(BOOTSTRAP_URL);
  url.password = password;
  return new PrismaClientClass({ datasources: { db: { url: url.toString() } }, log: [] });
}

/** Return only fixed, non-sensitive codes. Never include the underlying exception message. */
export function bootstrapFailureCode(stage, error) {
  if (stage === "connection") {
    const safeMessage = typeof error?.message === "string" ? error.message : "";
    return /authentication failed|password authentication failed|invalid.*credentials/i.test(safeMessage)
      ? "postgres_authentication_failed"
      : "postgres_connection_failed";
  }
  if (typeof error?.code === "string" && /^P\d{4}$/.test(error.code)) {
    return `${stage}_prisma_${error.code.toLowerCase()}`;
  }
  return `${stage}_failed`;
}

export function failureAuditRecord(failureCode) {
  return {
    operation: "initial_bootstrap",
    database: "customer_experience_hub",
    result: "failed",
    failureCode,
  };
}
