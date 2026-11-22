import { createHmac, randomBytes, timingSafeEqual } from "node:crypto"

export const SESSION_COOKIE = "shortbay_session"
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60

function b64url(buf: Buffer): string {
  return buf.toString("base64url")
}

function mac(payload: string, secret: string): string {
  return b64url(createHmac("sha256", secret).update(payload).digest())
}

/** Token format: v1.<expiresAtUnixSeconds>.<nonce>.<hmac> */
export function signSession(secret: string, nowMs = Date.now(), ttlSeconds = SESSION_TTL_SECONDS): string {
  if (!secret || secret.length < 16) throw new Error("SESSION_SECRET must be at least 16 characters.")
  const exp = Math.floor(nowMs / 1000) + ttlSeconds
  const payload = `v1.${exp}.${b64url(randomBytes(12))}`
  return `${payload}.${mac(payload, secret)}`
}

export function verifySession(token: string | null | undefined, secret: string, nowMs = Date.now()): boolean {
  if (!token || !secret || secret.length < 16) return false
  const parts = token.split(".")
  if (parts.length !== 4 || parts[0] !== "v1") return false
  const exp = Number(parts[1])
  if (!Number.isInteger(exp) || exp * 1000 <= nowMs) return false
  const expected = Buffer.from(mac(parts.slice(0, 3).join("."), secret))
  const given = Buffer.from(parts[3])
  return expected.length === given.length && timingSafeEqual(expected, given)
}
