import { hostnameOf, isHostAllowed, isLocalHostname } from "./hosts"
import { SESSION_COOKIE, verifySession } from "./session"

export type AuthEnv = {
  ALLOWED_HOSTS?: string
  APP_PASSWORD_HASH?: string
  SESSION_SECRET?: string
  AUTH_LOCAL_BYPASS?: string
}

export type GateInput = {
  pathname: string
  headers: Headers
  cookie?: string | null
  env: AuthEnv
  now?: number
}

export type GateResult =
  | { action: "allow" }
  | { action: "forbidden-host" }
  | { action: "misconfigured" }
  | { action: "login" } // page: redirect to /login
  | { action: "unauthorized" } // API: 401

const PUBLIC_PATHS = new Set(["/login", "/api/auth/login", "/api/auth/logout", "/api/auth/session", "/api/youtube/callback"])

export function isPublicPath(pathname: string): boolean {
  if (PUBLIC_PATHS.has(pathname)) return true
  return pathname.startsWith("/_next/") || pathname === "/favicon.ico"
}

export function authEnabled(env: AuthEnv): boolean {
  return Boolean(env.APP_PASSWORD_HASH && env.APP_PASSWORD_HASH.trim())
}

/** True only for a request that reached us directly on loopback, not through a tunnel or proxy. */
export function isDirectLocalRequest(headers: Headers): boolean {
  if (!isLocalHostname(hostnameOf(headers.get("host")))) return false
  return !headers.get("cf-connecting-ip") && !headers.get("x-forwarded-for") && !headers.get("cf-ray")
}

export function clientIp(headers: Headers): string {
  return (
    headers.get("cf-connecting-ip") ||
    (headers.get("x-forwarded-for") || "").split(",")[0].trim() ||
    headers.get("x-real-ip") ||
    "local"
  )
}

export function isHttps(headers: Headers, protocol: string): boolean {
  const forwarded = (headers.get("x-forwarded-proto") || "").split(",")[0].trim().toLowerCase()
  return forwarded === "https" || protocol === "https:"
}

/** Only same-site relative paths, so /login?next= cannot bounce to another site. */
export function safeNextPath(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "/"
  return value
}

export function hasValidSession(cookie: string | null | undefined, env: AuthEnv, now = Date.now()): boolean {
  return verifySession(cookie, env.SESSION_SECRET || "", now)
}

export function gate({ pathname, headers, cookie, env, now = Date.now() }: GateInput): GateResult {
  if (!isHostAllowed(hostnameOf(headers.get("host")), env.ALLOWED_HOSTS)) return { action: "forbidden-host" }
  if (!authEnabled(env)) return { action: "allow" }
  if (isPublicPath(pathname)) return { action: "allow" }
  if (env.AUTH_LOCAL_BYPASS === "true" && isDirectLocalRequest(headers)) return { action: "allow" }
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 16) return { action: "misconfigured" }
  if (hasValidSession(cookie, env, now)) return { action: "allow" }
  return pathname.startsWith("/api/") ? { action: "unauthorized" } : { action: "login" }
}

export function authEnv(): AuthEnv {
  return {
    ALLOWED_HOSTS: process.env.ALLOWED_HOSTS,
    APP_PASSWORD_HASH: process.env.APP_PASSWORD_HASH,
    SESSION_SECRET: process.env.SESSION_SECRET,
    AUTH_LOCAL_BYPASS: process.env.AUTH_LOCAL_BYPASS,
  }
}

export { SESSION_COOKIE }
