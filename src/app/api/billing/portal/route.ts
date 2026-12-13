import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { portalUrl } from "@/lib/billing/stripe"
import { prisma } from "@/lib/db"

/** Opens Stripe's Customer Portal: card, invoices, cancel. */
export async function POST(request: NextRequest) {
  return withUser(request, async (user) => Response.json({ url: await portalUrl(prisma, user.id) }))
}
