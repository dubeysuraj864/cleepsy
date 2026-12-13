import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { prisma } from "@/lib/db"
import { readJson } from "@/lib/http"
import { storageContext } from "@/lib/storage/context"
import { deleteStyleAndFiles, ownedStyle, publicStyle, updateStyle } from "@/lib/styles/store"

type Context = { params: Promise<{ id: string }> }

export async function GET(request: NextRequest, context: Context) {
  return withUser(request, async (user) => {
    const { id } = await context.params
    return Response.json({ style: publicStyle(await ownedStyle(prisma, user.id, id)) })
  })
}

export async function PATCH(request: NextRequest, context: Context) {
  return withUser(request, async (user) => {
    const { id } = await context.params
    const body = await readJson<{ name?: unknown; profile?: unknown; isDefault?: unknown }>(request)
    const style = await updateStyle(prisma, user.id, id, body)
    return Response.json({ style: publicStyle(style) })
  })
}

export async function DELETE(request: NextRequest, context: Context) {
  return withUser(request, async (user) => {
    const { id } = await context.params
    const { store } = await storageContext(prisma)
    await deleteStyleAndFiles(prisma, user.id, id, store)
    return Response.json({ deleted: true })
  })
}
