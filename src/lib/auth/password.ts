import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";

const BCRYPT_COST = 12;
let dummyHashPromise: Promise<string> | undefined;

export function isPasswordWithinBcryptLimit(password: string): boolean {
  return !bcrypt.truncates(password);
}

export async function hashPassword(password: string): Promise<string> {
  if (!isPasswordWithinBcryptLimit(password)) throw new Error("Password exceeds bcrypt's 72-byte limit");
  return bcrypt.hash(password, BCRYPT_COST);
}

export async function verifyPassword(password: string, storedHash: string | null): Promise<boolean> {
  if (!isPasswordWithinBcryptLimit(password)) return false;
  const hash = storedHash ?? await (dummyHashPromise ??= bcrypt.hash(randomBytes(32).toString("hex"), BCRYPT_COST));
  try {
    return await bcrypt.compare(password, hash);
  } catch {
    return false;
  }
}
