import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { prisma } from "@/lib/db"
import { HttpError } from "@/lib/http"
import { streamFile } from "@/lib/media"

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withApi(request, async () => {
    const { id } = await context.params
    const clip = await prisma.clip.findUnique({ where: { id } })
    if (!clip?.outputPath) throw new HttpError(404, "This clip has no rendered file yet.")
    return streamFile(request, clip.outputPath)
  })
}
