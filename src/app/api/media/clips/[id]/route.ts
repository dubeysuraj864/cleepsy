import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { prisma } from "@/lib/db"
import { HttpError } from "@/lib/http"
import { serveObject } from "@/lib/media"
import { storageContext } from "@/lib/storage/context"

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withUser(request, async (user) => {
    const { id } = await context.params
    const clip = await prisma.clip.findFirst({ where: { id, userId: user.id } })
    if (!clip?.outputKey) throw new HttpError(404, "This clip has no rendered file yet.")
    const { store } = await storageContext(prisma, user.id)
    const download = request.nextUrl.searchParams.get("download") === "1"
    return serveObject(request, store, clip.outputKey, download ? { downloadName: `${clip.title || "short"}.mp4` } : undefined)
  })
}
