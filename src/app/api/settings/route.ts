import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { prisma } from "@/lib/db"
import { readJson } from "@/lib/http"
import { getSettings, publicSettings, updateSettings } from "@/lib/settings/store"

export async function GET(request: NextRequest) {
  return withApi(request, async () => {
    const settings = await getSettings(prisma)
    return Response.json({ settings: publicSettings(settings) })
  })
}

export async function PUT(request: NextRequest) {
  return withApi(request, async () => {
    const body = await readJson<Record<string, unknown>>(request)
    const settings = await updateSettings(prisma, body)
    return Response.json({ settings: publicSettings(settings) })
  })
}
