import type { NextRequest } from "next/server"

import { aiModelName, aiProvider } from "@/lib/ai/provider"
import { withUser } from "@/lib/auth/user"
import { prisma } from "@/lib/db"
import { readJson } from "@/lib/http"
import { getSettings, publicSettings, updateSettings } from "@/lib/settings/store"

function aiInfo(ollamaModel: string) {
  const provider = aiProvider()
  const model = aiModelName(process.env, ollamaModel)
  const configured =
    provider === "nvidia"
      ? Boolean(process.env.NVIDIA_API_KEY?.trim())
      : provider === "claude"
        ? Boolean(process.env.ANTHROPIC_API_KEY?.trim())
        : true
  return { provider, model, configured }
}

export async function GET(request: NextRequest) {
  return withUser(request, async (user) => {
    const settings = await getSettings(prisma, user.id)
    return Response.json({
      settings: publicSettings(settings),
      isAdmin: user.role === "admin",
      ai: aiInfo(settings.ollamaModel),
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
      ai: aiInfo(settings.ollamaModel),
    })
  })
}
