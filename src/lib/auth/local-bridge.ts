import type { NextRequest } from "next/server"

const DEFAULT_TRUSTED_ORIGINS = [
  "https://cleepsy.vercel.app",
  "http://127.0.0.1:43123",
  "http://localhost:43123",
]

export function isBridgeOrigin(origin: string | null | undefined): boolean {
  if (!origin) return false
  const normalized = origin.replace(/\/$/, "").toLowerCase()
  if (DEFAULT_TRUSTED_ORIGINS.includes(normalized)) return true
  const appUrl = process.env.APP_URL?.trim().replace(/\/$/, "").toLowerCase()
  if (appUrl && normalized === appUrl) return true
  const extra = (process.env.ALLOWED_BRIDGE_ORIGINS || "")
    .split(",")
    .map((s) => s.trim().replace(/\/$/, "").toLowerCase())
    .filter(Boolean)
  return extra.includes(normalized)
}

export function isBridgePath(pathname: string): boolean {
  return (
    pathname === "/api/videos/local-folder" ||
    pathname.startsWith("/api/videos/local-folder/") ||
    pathname === "/api/worker/local" ||
    pathname === "/api/clips" ||
    pathname.startsWith("/api/clips/") ||
    pathname === "/api/youtube/upload" ||
    pathname === "/api/instagram/upload"
  )
}

export function bridgeCorsHeaders(origin: string): HeadersInit {
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "access-control-allow-headers": "content-type",
    "access-control-allow-private-network": "true",
    vary: "Origin",
  }
}

export function withBridgeCors(request: Request, response: Response): Response {
  const origin = request.headers.get("origin")
  if (!origin || !isBridgeOrigin(origin)) return response
  const headers = new Headers(response.headers)
  for (const [key, value] of Object.entries(bridgeCorsHeaders(origin))) {
    headers.set(key, value)
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

export async function bridgeOptions(request: NextRequest): Promise<Response> {
  const origin = request.headers.get("origin")
  if (!origin || !isBridgeOrigin(origin)) {
    return new Response(null, { status: 403 })
  }
  return new Response(null, { status: 204, headers: bridgeCorsHeaders(origin) })
}
