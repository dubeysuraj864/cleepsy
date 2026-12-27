import { describe, expect, it } from "vitest"

import { bridgeCorsHeaders, isBridgeOrigin, isBridgePath } from "@/lib/auth/local-bridge"

describe("local bridge CORS security", () => {
  it("allows only trusted Cleepsy origins", () => {
    expect(isBridgeOrigin("https://cleepsy.vercel.app")).toBe(true)
    expect(isBridgeOrigin("http://127.0.0.1:43123")).toBe(true)
    expect(isBridgeOrigin("http://localhost:43123")).toBe(true)
    expect(isBridgeOrigin("https://evil.example.com")).toBe(false)
    expect(isBridgeOrigin("")).toBe(false)
    expect(isBridgeOrigin(null)).toBe(false)
  })

  it("exposes only intended bridge paths", () => {
    expect(isBridgePath("/api/videos/local-folder")).toBe(true)
    expect(isBridgePath("/api/videos/local-folder/cover")).toBe(true)
    expect(isBridgePath("/api/videos/local-folder/sync-status")).toBe(true)
    expect(isBridgePath("/api/worker/local")).toBe(true)
    expect(isBridgePath("/api/clips")).toBe(true)
    expect(isBridgePath("/api/clips/abc123")).toBe(true)
    expect(isBridgePath("/api/clips/abc123/approve")).toBe(true)
    expect(isBridgePath("/api/clips/abc123/render")).toBe(true)
    expect(isBridgePath("/api/youtube/upload")).toBe(true)
    expect(isBridgePath("/api/instagram/upload")).toBe(true)
    // Sensitive endpoints stay blocked cross-origin
    expect(isBridgePath("/api/settings")).toBe(false)
    expect(isBridgePath("/api/auth/session")).toBe(false)
    expect(isBridgePath("/api/billing")).toBe(false)
  })

  it("includes all required HTTP methods and PNA header", () => {
    const headers = bridgeCorsHeaders("https://cleepsy.vercel.app") as Record<string, string>
    expect(headers["access-control-allow-origin"]).toBe("https://cleepsy.vercel.app")
    expect(headers["access-control-allow-methods"]).toContain("PATCH")
    expect(headers["access-control-allow-methods"]).toContain("DELETE")
    expect(headers["access-control-allow-private-network"]).toBe("true")
  })
})
