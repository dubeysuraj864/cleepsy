import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { prisma } from "@/lib/db"
import { readJson } from "@/lib/http"
import { getSettings, publicSettings, updateSettings } from "@/lib/settings/store"
import { serverAiSummary } from "@/lib/system/doctor"

export async function GET(request: NextRequest) {
  return withUser(request, async (user) => {
    const settings = await getSettings(prisma, user.id)
    return Response.json({
      settings: publicSettings(settings),
      isAdmin: user.role === "admin",
      ai: serverAiSummary(settings.ollamaModel),
    })
  })
}

export async function PUT(request: NextRequest) {
  return withUser(request, async (user) => {
    const body = await readJson<Record<string, unknown>>(request)
    const settings = await updateSettings(prisma, user, body)
    return Response.json({
      settings: publicSettings(settings),
      isAdmin: user.role === "admin",
      ai: serverAiSummary(settings.ollamaModel),
    })
  })
}
