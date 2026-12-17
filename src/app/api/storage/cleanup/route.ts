import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { prisma } from "@/lib/db"
import { readJson } from "@/lib/http"
import { pruneCompletedBlobSources } from "@/lib/pipeline/jobs"
import { storageContext } from "@/lib/storage/context"
import { cleanTemp } from "@/lib/storage/disk"

export async function POST(request: NextRequest) {
  return withUser(request, async (user) => {
    const body = await readJson<{ publishedRenders?: boolean }>(request).catch(() => ({ publishedRenders: false }))
    const { local: storage, store } = await storageContext(prisma)
    // The temp folder is shared by every user's jobs; only an admin may empty it.
    const tempRemoved = user.role === "admin" ? await cleanTemp(storage.root, 0) : 0
    let rendersRemoved = 0
    if (body.publishedRenders) {
      const publishedClips = await prisma.clip.findMany({
        where: {
          userId: user.id,
          outputKey: { not: "" },
          OR: [
            { status: { in: ["published", "uploaded"] } },
            { uploads: { some: { status: { in: ["uploaded", "scheduled"] } } } },
          ],
        },
        select: { id: true, outputKey: true },
      })
      for (const clip of publishedClips) {
        await store.delete(clip.outputKey).catch(() => undefined)
        await prisma.clip.update({ where: { id: clip.id }, data: { outputKey: "" } })
        rendersRemoved += 1
      }
      await pruneCompletedBlobSources(prisma).catch(() => 0)
    }
    return Response.json({ tempRemoved, rendersRemoved })
  })
}
