import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { prisma } from "@/lib/db"
import { HttpError } from "@/lib/http"
import { streamFile } from "@/lib/media"

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withApi(request, async () => {
    const { id } = await context.params
    const video = await prisma.sourceVideo.findUnique({ where: { id } })
    if (!video?.localPath) throw new HttpError(404, "The source file is not on disk.")
    return streamFile(request, video.localPath)
  })
}
