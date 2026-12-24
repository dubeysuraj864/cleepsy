import type { NextRequest } from "next/server"

import { createRateLimiter } from "@/lib/auth/rate-limit"
import { withUser } from "@/lib/auth/user"
import { HACK_UNLIMITED_STATUS, verifyHackCode } from "@/lib/billing/plan"
import { prisma } from "@/lib/db"
import { HttpError, readJson } from "@/lib/http"

const globalLimiter = globalThis as unknown as { cleepsyHackLimiter?: ReturnType<typeof createRateLimiter> }
const limiter = () => (globalLimiter.cleepsyHackLimiter ??= createRateLimiter(5, 60_000))

/** Redeems a hack code (e.g. dubeesuraj864) to grant unlimited access to the signed-in account. */
export async function POST(request: NextRequest) {
  return withUser(request, async (user) => {
    const wait = limiter().hit(`hack:${user.id}`)
    if (wait > 0) throw new HttpError(429, `Too many attempts. Try again in ${wait}s.`)

    const body = await readJson<{ code?: unknown }>(request)
    const code = typeof body.code === "string" ? body.code : ""
    if (!verifyHackCode(code)) {
      throw new HttpError(403, "Invalid hack code.")
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { subscriptionStatus: HACK_UNLIMITED_STATUS },
    })

    return Response.json({ ok: true, plan: "unlimited" })
  })
}
