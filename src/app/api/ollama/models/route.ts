import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { prisma } from "@/lib/db"
import { listOllamaModels } from "@/lib/ollama/client"
import { getSettings } from "@/lib/settings/store"

export async function GET(request: NextRequest) {
  return withApi(request, async () => {
    const settings = await getSettings(prisma)
    try {
      const models = await listOllamaModels(settings.ollamaBaseUrl)
      return Response.json({ models, ok: true })
    } catch (error) {
      return Response.json({
        models: [],
        ok: false,
        error: error instanceof Error ? error.message : "Ollama is not running.",
      })
    }
  })
}
