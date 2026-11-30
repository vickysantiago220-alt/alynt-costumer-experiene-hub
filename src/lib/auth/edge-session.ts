const COOKIE_NAME = "ceh_session";
const MAX_AGE_SECONDS = 12 * 60 * 60;

function getCookie(request: Request): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [name, ...value] = part.trim().split("=");
    if (name === COOKIE_NAME) return value.join("=") || null;
  }
  return null;
}

function decodeBase64Url(value: string): Uint8Array {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function asArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

export async function hasValidEdgeSession(request: Request, nowSeconds = Math.floor(Date.now() / 1000)): Promise<boolean> {
  const token = getCookie(request);
  const secret = process.env.AUTH_SECRET;
  if (!token || !secret || new TextEncoder().encode(secret).length < 32) return false;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined) return false;
  try {
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    const valid = await crypto.subtle.verify("HMAC", key, asArrayBuffer(decodeBase64Url(signature)), asArrayBuffer(new TextEncoder().encode(payload)));
    if (!valid) return false;
    const claims: unknown = JSON.parse(new TextDecoder().decode(decodeBase64Url(payload)));
    if (!claims || typeof claims !== "object") return false;
    const { sub, iat, exp } = claims as { sub?: unknown; iat?: unknown; exp?: unknown };
    return typeof sub === "string" && sub.length > 0 && Number.isInteger(iat) && Number.isInteger(exp) &&
      (iat as number) <= nowSeconds + 60 && (exp as number) > nowSeconds && (exp as number) - (iat as number) <= MAX_AGE_SECONDS;
  } catch {
    return false;
  }
}
