import { describe, expect, it } from "vitest";
import { bootstrapFailureCode, createAuthenticatedPrisma, failureAuditRecord } from "../scripts/bootstrap-runtime.mjs";

describe("bootstrap database authentication", () => {
  it("passes the hidden password to Prisma in memory without mutating environment configuration", () => {
    const secret = "test:p@ss/word?not-for-logs";
    const before = process.env.DATABASE_URL;
    let adapterOptions: { connectionString: string; max: number; connectionTimeoutMillis: number } | undefined;
    let options: { adapter: unknown; log: string[] } | undefined;
    class FakePrismaPg {
      constructor(value: typeof adapterOptions) { adapterOptions = value; }
    }
    class FakePrismaClient {
      constructor(value: typeof options) { options = value; }
    }

    createAuthenticatedPrisma(secret, FakePrismaClient as never, FakePrismaPg as never);
    const parsed = new URL(adapterOptions!.connectionString);
    expect(parsed.hostname).toBe("localhost");
    expect(parsed.port).toBe("5432");
    expect(parsed.pathname).toBe("/customer_experience_hub");
    expect(parsed.username).toBe("postgres");
    expect(decodeURIComponent(parsed.password)).toBe(secret);
    expect(options!.log).toEqual([]);
    expect(process.env.DATABASE_URL).toBe(before);
  });

  it("reports authentication and connection failures with safe stage codes", async () => {
    const secret = "private-db-password";
    const exception = Object.assign(new Error(`Authentication failed; URL postgresql://postgres:${secret}@localhost/db`), {
      name: "PrismaClientInitializationError",
    });
    expect(bootstrapFailureCode("connection", exception)).toBe("postgres_authentication_failed");
    expect(bootstrapFailureCode("connection", new Error(`ECONNREFUSED ${secret}`))).toBe("postgres_connection_failed");

    const audit = failureAuditRecord(bootstrapFailureCode("connection", exception));
    expect(JSON.stringify(audit)).not.toContain(secret);
    expect(JSON.stringify(audit)).not.toContain("postgresql://");
    expect(JSON.stringify(audit)).toBe(JSON.stringify({
      operation: "initial_bootstrap",
      database: "customer_experience_hub",
      result: "failed",
      failureCode: "postgres_authentication_failed",
    }));
  });

  it("classifies a rejected Prisma connect without persisting or printing its secret", async () => {
    const secret = "never-print-this-db-secret";
    const initializationError = Object.assign(new Error(`Authentication failed for ${secret}`), {
      name: "PrismaClientInitializationError",
    });
    class FailingPrismaClient {
      constructor(_options: unknown) {}
      async $connect() { throw initializationError; }
    }
    const client = createAuthenticatedPrisma(secret, FailingPrismaClient as never) as unknown as { $connect(): Promise<void> };
    let failureCode: string | undefined;
    try {
      await client.$connect();
    } catch (error) {
      failureCode = bootstrapFailureCode("connection", error);
    }
    expect(failureCode).toBe("postgres_authentication_failed");
    expect(failureCode).not.toContain(secret);
    expect(JSON.stringify(failureAuditRecord(failureCode!))).not.toContain(secret);
  });

  it("does not expose raw query or person data in later-stage failure codes", () => {
    const secretException = Object.assign(new Error("Sensitive e-mail or password was present here"), { code: "P2034" });
    const code = bootstrapFailureCode("transaction", secretException);
    expect(code).toBe("transaction_prisma_p2034");
    expect(code).not.toContain("Sensitive");
    expect(code).not.toContain("password");
  });
});
