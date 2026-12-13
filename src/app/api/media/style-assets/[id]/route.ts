import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { prisma } from "@/lib/db"
import { HttpError } from "@/lib/http"
import { serveObject } from "@/lib/media"
import { storageContext } from "@/lib/storage/context"

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withUser(request, async (user) => {
    const { id } = await context.params
    const asset = await prisma.styleAsset.findFirst({ where: { id, userId: user.id } })
    if (!asset) throw new HttpError(404, "File not found.")
    const { store } = await storageContext(prisma)
    return serveObject(request, store, asset.key, { contentType: asset.contentType || "application/octet-stream" })
  })
}
