import { createHmac, randomBytes, timingSafeEqual } from "node:crypto"

export function createOauthState(key: string) {
  const nonce = randomBytes(16).toString("base64url")
  const body = Buffer.from(JSON.stringify({ n: nonce, t: Date.now() })).toString("base64url")
  const sig = createHmac("sha256", key).update(body).digest("base64url")
  return `${body}.${sig}`
}

export function verifyOauthState(token: string, key: string, maxAgeMs = 10 * 60 * 1000) {
  const [body, sig] = token.split(".")
  if (!body || !sig) return false
  const expected = createHmac("sha256", key).update(body).digest("base64url")
  const left = Buffer.from(sig)
  const right = Buffer.from(expected)
  if (left.length !== right.length || !timingSafeEqual(left, right)) return false
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { t?: number }
    return typeof parsed.t === "number" && Date.now() - parsed.t < maxAgeMs
  } catch {
    return false
  }
}
