import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { prisma } from "@/lib/db"
import { HttpError, readJson } from "@/lib/http"
import { saveInstagramConnection, verifyInstagramAccount } from "@/lib/instagram/service"

export async function POST(request: NextRequest) {
  return withUser(request, async (user) => {
    const body = await readJson<{
      accountId?: string
      accountName?: string
      accessToken?: string
      skipVerify?: boolean
    }>(request)

    const accountId = String(body.accountId || "").trim()
    const accessToken = String(body.accessToken || "").trim()
    if (!accountId) throw new HttpError(400, "Enter your Instagram Business / Creator Account ID.")
    if (!accessToken) throw new HttpError(400, "Enter your Meta Graph API access token.")

    let resolvedName = String(body.accountName || "").trim()
    if (!body.skipVerify) {
      try {
        const verified = await verifyInstagramAccount({ accountId, accessToken })
        resolvedName = verified.username ? `@${verified.username}` : verified.name
      } catch (error) {
        throw new HttpError(
          400,
          error instanceof Error ? error.message : "Could not verify Instagram account credentials.",
        )
      }
    }

    await saveInstagramConnection(prisma, user.id, {
      accountId,
      accountName: resolvedName || accountId,
      accessToken,
    })

    return Response.json({ ok: true, accountId, accountName: resolvedName || accountId })
  })
}
