import { describe, expect, it } from "vitest"

import { gate, isDirectLocalRequest, safeNextPath, type AuthEnv } from "../src/lib/auth/gate"
import { hostnameOf, isHostAllowed, parseAllowedHosts } from "../src/lib/auth/hosts"
import { hashPassword, verifyPassword } from "../src/lib/auth/password"
import { createRateLimiter } from "../src/lib/auth/rate-limit"
import { signSession, verifySession } from "../src/lib/auth/session"
import { assertLocalhost } from "../src/lib/http"
import { hashPassword as cliHash, upsertEnv } from "../scripts/set-password.mjs"

const SECRET = "test-session-secret-0123456789abcdef"

describe("host allowlist", () => {
  it("always allows localhost and 127.0.0.1", () => {
    expect(isHostAllowed("localhost", "")).toBe(true)
    expect(isHostAllowed("127.0.0.1", undefined)).toBe(true)
    expect(isHostAllowed(hostnameOf("127.0.0.1:43123"), "")).toBe(true)
  })

  it("rejects other hosts unless listed", () => {
    expect(isHostAllowed("evil.example.com", "")).toBe(false)
    expect(isHostAllowed("shortbay.example.com", "shortbay.example.com")).toBe(true)
    expect(isHostAllowed("", "*.trycloudflare.com")).toBe(false)
  })

  it("matches a single-label wildcard only", () => {
    const allowed = "*.trycloudflare.com, other.dev"
    expect(isHostAllowed("calm-river-1234.trycloudflare.com", allowed)).toBe(true)
    expect(isHostAllowed("CALM-river.TryCloudflare.com", allowed)).toBe(true)
    expect(isHostAllowed("trycloudflare.com", allowed)).toBe(false)
    expect(isHostAllowed("a.b.trycloudflare.com", allowed)).toBe(false)
    expect(isHostAllowed("trycloudflare.com.evil.net", allowed)).toBe(false)
    expect(isHostAllowed("eviltrycloudflare.com", allowed)).toBe(false)
    expect(isHostAllowed("other.dev", allowed)).toBe(true)
  })

  it("normalises entries", () => {
    expect(parseAllowedHosts(" https://A.example.com:443/ ,, *.x.io ")).toEqual(["a.example.com", "*.x.io"])
  })
})

describe("session tokens", () => {
  it("signs and verifies", () => {
    const now = Date.now()
    const token = signSession(SECRET, now)
    expect(verifySession(token, SECRET, now)).toBe(true)
  })

  it("rejects a wrong secret, tampering, and expiry", () => {
    const now = Date.now()
    const token = signSession(SECRET, now, 60)
    expect(verifySession(token, "another-secret-0123456789abcdef", now)).toBe(false)
    const parts = token.split(".")
    const forged = [parts[0], String(Number(parts[1]) + 9999), parts[2], parts[3]].join(".")
    expect(verifySession(forged, SECRET, now)).toBe(false)
    expect(verifySession(token, SECRET, now + 61_000)).toBe(false)
    expect(verifySession("", SECRET, now)).toBe(false)
    expect(verifySession("garbage", SECRET, now)).toBe(false)
  })

  it("lasts seven days by default", () => {
    const now = Date.now()
    const token = signSession(SECRET, now)
    expect(verifySession(token, SECRET, now + 6.9 * 86400_000)).toBe(true)
    expect(verifySession(token, SECRET, now + 7.1 * 86400_000)).toBe(false)
  })

  it("refuses a short secret", () => {
    expect(() => signSession("short")).toThrow()
  })
})

describe("password hashing", () => {
  it("verifies the right password only", () => {
    const hash = hashPassword("correct horse battery")
    expect(hash.includes("$")).toBe(false)
    expect(verifyPassword("correct horse battery", hash)).toBe(true)
    expect(verifyPassword("wrong", hash)).toBe(false)
    expect(verifyPassword("x", "")).toBe(false)
    expect(verifyPassword("x", "scrypt:bad")).toBe(false)
  })

  it("accepts hashes from the set-password script", () => {
    const hash = cliHash("from the cli script")
    expect(verifyPassword("from the cli script", hash)).toBe(true)
  })

  it("set-password replaces or appends env lines", () => {
    expect(upsertEnv('A="1"\nAPP_PASSWORD_HASH="old"\n', "APP_PASSWORD_HASH", "new")).toBe('A="1"\nAPP_PASSWORD_HASH="new"\n')
    expect(upsertEnv('A="1"', "SESSION_SECRET", "s")).toBe('A="1"\nSESSION_SECRET="s"\n')
  })
})

describe("auth gate", () => {
  const hash = hashPassword("throwaway-test-password")
  const env: AuthEnv = { ALLOWED_HOSTS: "*.trycloudflare.com", APP_PASSWORD_HASH: hash, SESSION_SECRET: SECRET }
  const tunnel = (extra: Record<string, string> = {}) =>
    new Headers({ host: "calm-river.trycloudflare.com", "x-forwarded-for": "203.0.113.9", "cf-connecting-ip": "203.0.113.9", ...extra })
  const local = () => new Headers({ host: "127.0.0.1:43123" })

  it("blocks hosts that are not allowed, even with no password", () => {
    expect(gate({ pathname: "/", headers: new Headers({ host: "evil.com" }), env: {} }).action).toBe("forbidden-host")
    expect(gate({ pathname: "/", headers: tunnel(), env: {} }).action).toBe("forbidden-host")
  })

  it("allows everything when no password is set", () => {
    expect(gate({ pathname: "/api/overview", headers: local(), env: {} }).action).toBe("allow")
  })

  it("redirects pages and 401s APIs without a session", () => {
    expect(gate({ pathname: "/", headers: tunnel(), env }).action).toBe("login")
    expect(gate({ pathname: "/library", headers: tunnel(), env }).action).toBe("login")
    expect(gate({ pathname: "/api/overview", headers: tunnel(), env }).action).toBe("unauthorized")
    expect(gate({ pathname: "/api/media/clips/1", headers: tunnel(), env }).action).toBe("unauthorized")
  })

  it("requires login on localhost too unless AUTH_LOCAL_BYPASS=true", () => {
    expect(gate({ pathname: "/api/overview", headers: local(), env }).action).toBe("unauthorized")
    const bypass = { ...env, AUTH_LOCAL_BYPASS: "true" }
    expect(gate({ pathname: "/api/overview", headers: local(), env: bypass }).action).toBe("allow")
    // Tunnelled traffic never gets the bypass, even if it claims a local Host.
    expect(gate({ pathname: "/api/overview", headers: tunnel(), env: bypass }).action).toBe("unauthorized")
    expect(isDirectLocalRequest(new Headers({ host: "localhost", "cf-connecting-ip": "1.2.3.4" }))).toBe(false)
  })

  it("keeps login, auth API, OAuth callback and static assets public", () => {
    for (const pathname of ["/login", "/api/auth/login", "/api/youtube/callback", "/_next/static/x.js", "/favicon.ico"]) {
      expect(gate({ pathname, headers: tunnel(), env }).action).toBe("allow")
    }
  })

  it("lets a valid session through and rejects a forged one", () => {
    const cookie = signSession(SECRET)
    expect(gate({ pathname: "/api/overview", headers: tunnel(), env, cookie }).action).toBe("allow")
    const forged = signSession("some-other-secret-0123456789")
    expect(gate({ pathname: "/api/overview", headers: tunnel(), env, cookie: forged }).action).toBe("unauthorized")
  })

  it("fails closed when the session secret is missing", () => {
    const broken = { ...env, SESSION_SECRET: "" }
    expect(gate({ pathname: "/", headers: tunnel(), env: broken }).action).toBe("misconfigured")
  })

  it("only follows same-site next paths", () => {
    expect(safeNextPath("/library?x=1")).toBe("/library?x=1")
    expect(safeNextPath("//evil.com")).toBe("/")
    expect(safeNextPath("https://evil.com")).toBe("/")
    expect(safeNextPath(null)).toBe("/")
  })
})

describe("API host and origin check", () => {
  it("accepts allowlisted tunnel hosts with a matching origin", () => {
    const previous = process.env.ALLOWED_HOSTS
    process.env.ALLOWED_HOSTS = "*.trycloudflare.com"
    try {
      const ok = new Request("http://x/api", { headers: { host: "a-b.trycloudflare.com", origin: "https://a-b.trycloudflare.com" } })
      expect(() => assertLocalhost(ok)).not.toThrow()
      const cross = new Request("http://x/api", { headers: { host: "a-b.trycloudflare.com", origin: "https://c-d.trycloudflare.com" } })
      expect(() => assertLocalhost(cross)).toThrow(/Cross-origin/)
      const bad = new Request("http://x/api", { headers: { host: "evil.com" } })
      expect(() => assertLocalhost(bad)).toThrow(/not allowed/)
      const localOk = new Request("http://x/api", { headers: { host: "127.0.0.1:43123", origin: "http://localhost:43123" } })
      expect(() => assertLocalhost(localOk)).not.toThrow()
    } finally {
      if (previous === undefined) delete process.env.ALLOWED_HOSTS
      else process.env.ALLOWED_HOSTS = previous
    }
  })
})

describe("login rate limit", () => {
  it("allows 5 attempts per minute per key", () => {
    const limiter = createRateLimiter(5, 60_000)
    const t = 1_000_000
    for (let i = 0; i < 5; i++) expect(limiter.hit("ip", t)).toBe(0)
    expect(limiter.hit("ip", t + 1000)).toBeGreaterThan(0)
    expect(limiter.hit("other", t + 1000)).toBe(0)
    expect(limiter.hit("ip", t + 61_000)).toBe(0)
  })
})

describe("settings first load", () => {
  it("getSettings survives concurrent first calls", async () => {
    const { tempDb } = await import("./helpers/db")
    const { getSettings } = await import("../src/lib/settings/store")
    const { db, close } = await tempDb()
    try {
      await db.appSetting.deleteMany({})
      const rows = await Promise.all(Array.from({ length: 8 }, () => getSettings(db)))
      expect(rows.every((row) => row.id === "default")).toBe(true)
      expect(await db.appSetting.count()).toBe(1)
    } finally {
      await close()
    }
  })
})
