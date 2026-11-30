import { stdin, stdout } from "node:process";
import { bootstrapFailureCode, createAuthenticatedPrisma } from "./bootstrap-runtime.mjs";

function readHidden(prompt) {
  if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
    const error = new Error("interactive_tty_required");
    error.code = "interactive_tty_required";
    throw error;
  }

  stdout.write(prompt);
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding("utf8");

  return new Promise((resolve, reject) => {
    let value = "";
    let finished = false;
    const finish = (error) => {
      if (finished) return;
      finished = true;
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write("\n");
      if (error) reject(error);
      else resolve(value);
    };
    const onData = (chunk) => {
      for (const character of String(chunk)) {
        if (character === "\u0003") {
          return finish(Object.assign(new Error("operator_cancelled"), { code: "operator_cancelled" }));
        }
        if (character === "\r" || character === "\n") return finish();
        if (character === "\u007f" || character === "\b") value = value.slice(0, -1);
        else if (character >= " ") value += character;
      }
    };
    stdin.on("data", onData);
  });
}

let password = "";
let prisma;
let stage = "connection";
let success = false;
let failureCode = "postgres_connection_failed";

try {
  password = await readHidden("Senha PostgreSQL (entrada oculta): ");
  if (!password) {
    failureCode = "database_password_required";
  } else {
    prisma = createAuthenticatedPrisma(password);
    password = "";
    await prisma.$connect();

    stage = "query";
    const [row] = await prisma.$queryRaw`
      SELECT 1 AS resultado, current_database() AS banco, current_user AS usuario
    `;

    if (Number(row?.resultado) === 1 && row?.banco === "customer_experience_hub" && row?.usuario === "postgres") {
      success = true;
    } else {
      failureCode = "database_target_mismatch";
    }
  }
} catch (error) {
  if (error?.code === "operator_cancelled") failureCode = "operator_cancelled";
  else if (stage === "connection") failureCode = bootstrapFailureCode("connection", error);
  else failureCode = "postgres_query_failed";
} finally {
  password = "";
  if (prisma) {
    try {
      await prisma.$disconnect();
    } catch {
      if (success) failureCode = "postgres_disconnect_failed";
      success = false;
    }
  }
}

if (success) {
  stdout.write("AUTENTICAÇÃO VALIDADA\nBanco: customer_experience_hub\nUsuário: postgres\nSELECT 1: OK\n");
} else {
  stdout.write(`${failureCode}\n`);
  process.exitCode = 1;
}
