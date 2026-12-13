import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { prisma } from "@/lib/db"
import { readJson } from "@/lib/http"
import { DEFAULT_PRESET_ID } from "@/lib/styles/presets"
import { createStyle, ensureStarterStyle, publicStyle } from "@/lib/styles/store"

export async function GET(request: NextRequest) {
  return withUser(request, async (user) => {
    const styles = await ensureStarterStyle(prisma, user.id)
    return Response.json({ styles: styles.map(publicStyle) })
  })
}

export async function POST(request: NextRequest) {
  return withUser(request, async (user) => {
    const body = await readJson<{ name?: string; presetId?: string }>(request)
    const style = await createStyle(prisma, user.id, String(body.name ?? ""), body.presetId || DEFAULT_PRESET_ID)
    return Response.json({ style: publicStyle(style) }, { status: 201 })
  })
}
