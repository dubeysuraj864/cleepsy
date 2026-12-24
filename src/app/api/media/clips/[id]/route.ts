import type { NextRequest } from "next/server"
import { connection } from "next/server"

import { isHostAllowed } from "@/lib/auth/hosts"
import { allowedHosts } from "@/lib/auth/gate"
import { sessionUser } from "@/lib/auth/user"
import { prisma } from "@/lib/db"
import { HttpError, jsonError } from "@/lib/http"
import { serveObject } from "@/lib/media"
import { storageContext } from "@/lib/storage/context"

function allowedCorsOrigin(request: NextRequest): string | null {
  const origin = request.headers.get("origin")
  if (!origin) return null
  try {
    const parsed = new URL(origin)
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null
    const extra = allowedHosts({ ALLOWED_HOSTS: process.env.ALLOWED_HOSTS || "*.vercel.app", APP_URL: process.env.APP_URL })
    if (isHostAllowed(parsed.hostname, extra)) return origin
    return null
  } catch {
    return null
  }
}

function applyCors(headers: Headers, origin: string | null) {
  if (!origin) return
  headers.set("Access-Control-Allow-Origin", origin)
  headers.set("Access-Control-Allow-Credentials", "true")
  headers.set("Access-Control-Allow-Private-Network", "true")
  headers.set("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
  headers.set("Access-Control-Allow-Headers", "Range, Content-Type")
  headers.set("Access-Control-Expose-Headers", "Content-Length, Content-Range, Accept-Ranges")
  headers.append("Vary", "Origin")
}

export async function OPTIONS(request: NextRequest) {
  const origin = allowedCorsOrigin(request)
  if (!origin) return new Response(null, { status: 403 })
  const headers = new Headers()
  applyCors(headers, origin)
  return new Response(null, { status: 204, headers })
}

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const origin = allowedCorsOrigin(request)
  try {
    await connection()
    const user = await sessionUser(request)
    if (!user) return jsonError(401, "Sign in first.")
    const { id } = await context.params
    const clip = await prisma.clip.findFirst({ where: { id, userId: user.id } })
    if (!clip?.outputKey) throw new HttpError(404, "This clip has no rendered file yet.")
    const { store } = await storageContext(prisma, user.id)
    const download = request.nextUrl.searchParams.get("download") === "1"
    const response = await serveObject(
      request,
      store,
      clip.outputKey,
      download ? { downloadName: `${clip.title || "short"}.mp4` } : undefined,
    )
    if (origin) {
      const headers = new Headers(response.headers)
      applyCors(headers, origin)
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
    }
    return response
  } catch (error) {
    if (error instanceof HttpError) {
      const res = jsonError(error.status, error.message)
      if (origin) applyCors(res.headers, origin)
      return res
    }
    const message = error instanceof Error ? error.message : "Request failed"
    if (message.includes("During prerendering")) throw error
    const res = jsonError(500, message)
    if (origin) applyCors(res.headers, origin)
    return res
  }
}
