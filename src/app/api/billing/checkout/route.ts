import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { checkoutUrl } from "@/lib/billing/stripe"
import { prisma } from "@/lib/db"

/** Starts Stripe Checkout for Pro. The browser follows the returned URL. */
export async function POST(request: NextRequest) {
  return withUser(request, async (user) => Response.json({ url: await checkoutUrl(prisma, user) }))
}
