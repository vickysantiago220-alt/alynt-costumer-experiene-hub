import { verifyPassword } from "./password";

export type AuthRecord = {
  id: string;
  name: string | null;
  email: string;
  passwordHash: string | null;
  disabledAt: Date | null;
};

export interface CredentialRepository {
  findUserByEmail(email: string): Promise<AuthRecord | null>;
  hasActiveMembership(userId: string): Promise<boolean>;
}

export class InvalidCredentialsError extends Error {
  constructor() { super("Invalid email or password"); this.name = "InvalidCredentialsError"; }
}

/** The same public failure is used for unknown, disabled, unprovisioned and invalid-password accounts. */
export async function authenticateCredentials(
  repository: CredentialRepository,
  email: string,
  password: string,
): Promise<Pick<AuthRecord, "id" | "name" | "email">> {
  const normalizedEmail = email.trim().toLowerCase();
  const user = await repository.findUserByEmail(normalizedEmail);
  const passwordMatches = await verifyPassword(password, user?.passwordHash ?? null);

  if (!user || user.disabledAt || !user.passwordHash || !passwordMatches) throw new InvalidCredentialsError();
  if (!(await repository.hasActiveMembership(user.id))) throw new InvalidCredentialsError();
  return { id: user.id, name: user.name, email: user.email };
}
