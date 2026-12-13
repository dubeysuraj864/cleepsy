import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { usageSummary } from "@/lib/billing/plan"
import { prisma } from "@/lib/db"

export async function GET(request: NextRequest) {
  return withUser(request, async (user) => {
    const [usage, row] = await Promise.all([
      usageSummary(prisma, user.id),
      prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { stripeCustomerId: true, cancelAtPeriodEnd: true } }),
    ])
    return Response.json({ ...usage, canManage: Boolean(row.stripeCustomerId), cancelAtPeriodEnd: row.cancelAtPeriodEnd })
  })
}
