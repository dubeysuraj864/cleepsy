import type { NextRequest } from "next/server"

import { verifyCallbackToken, stopIdleSandbox } from "@/lib/queue/sandbox"

export async function POST(request: NextRequest) {
  let body: { token?: unknown; exp?: unknown } = {}
  try {
    body = (await request.json()) as { token?: unknown; exp?: unknown }
  } catch {
    return Response.json({ error: "Invalid payload" }, { status: 400 })
  }
  const token = typeof body.token === "string" ? body.token : ""
  const exp = typeof body.exp === "number" ? body.exp : Number(body.exp)
  if (!verifyCallbackToken(token, exp)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 })
  }
  const result = await stopIdleSandbox()
  return Response.json(result)
}
