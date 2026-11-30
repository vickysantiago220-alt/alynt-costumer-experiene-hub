import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const SESSION_COOKIE = "ceh_session";
const MAX_SESSION_SECONDS = 12 * 60 * 60;
const sessionPayloadSchema = z.object({
  sub: z.string().min(1),
  iat: z.number().int().positive(),
  exp: z.number().int().positive(),
}).strict();

export type AuthenticatedIdentity = { userId: string };

function getSigningSecret(): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret || Buffer.byteLength(secret, "utf8") < 32) {
    throw new Error("AUTH_SECRET must contain at least 32 bytes");
  }
  return secret;
}

function signatureFor(payload: string, secret: string): Buffer {
  return createHmac("sha256", secret).update(payload).digest();
}

/** Call only after a trusted login flow has authenticated the user. */
export function signSession(userId: string, expiresAt: Date): string {
  const now = Math.floor(Date.now() / 1000);
  const exp = Math.floor(expiresAt.getTime() / 1000);
  if (exp <= now || exp - now > MAX_SESSION_SECONDS) throw new Error("Session expiry must be within the next 12 hours");
  const payload = Buffer.from(JSON.stringify({ sub: userId, iat: now, exp })).toString("base64url");
  const signature = signatureFor(payload, getSigningSecret()).toString("base64url");
  return `${payload}.${signature}`;
}

export function verifySession(token: string, now = new Date()): AuthenticatedIdentity | null {
  const [payload, suppliedSignature, extra] = token.split(".");
  if (!payload || !suppliedSignature || extra !== undefined) return null;

  let expectedSignature: Buffer;
  let decodedSignature: Buffer;
  try {
    expectedSignature = signatureFor(payload, getSigningSecret());
    decodedSignature = Buffer.from(suppliedSignature, "base64url");
  } catch {
    return null;
  }
  if (decodedSignature.length !== expectedSignature.length || !timingSafeEqual(decodedSignature, expectedSignature)) return null;

  try {
    const parsed = sessionPayloadSchema.safeParse(JSON.parse(Buffer.from(payload, "base64url").toString("utf8")));
    const nowSeconds = Math.floor(now.getTime() / 1000);
    if (!parsed.success || parsed.data.exp <= nowSeconds || parsed.data.iat > nowSeconds + 60 || parsed.data.exp - parsed.data.iat > MAX_SESSION_SECONDS) return null;
    return { userId: parsed.data.sub };
  } catch {
    return null;
  }
}

function cookieValue(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return value.join("=") || null;
  }
  return null;
}

/** Identity is derived only from a server-verified signature, never request parameters. */
export function identityFromRequest(request: Request): AuthenticatedIdentity | null {
  const token = cookieValue(request.headers.get("cookie"), SESSION_COOKIE);
  return token ? verifySession(token) : null;
}

export const sessionCookieName = SESSION_COOKIE;
