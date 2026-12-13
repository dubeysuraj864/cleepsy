import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { prisma } from "@/lib/db"
import { storageContext } from "@/lib/storage/context"
import { deleteAsset, ownedStyle, publicStyle } from "@/lib/styles/store"

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string; assetId: string }> }) {
  return withUser(request, async (user) => {
    const { id, assetId } = await context.params
    const { store } = await storageContext(prisma)
    await deleteAsset(prisma, user.id, id, assetId, store)
    return Response.json({ style: publicStyle(await ownedStyle(prisma, user.id, id)) })
  })
}
