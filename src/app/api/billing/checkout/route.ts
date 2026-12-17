import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { createPayuPaymentLink } from "@/lib/billing/payu"
import { activePaymentProvider } from "@/lib/billing/plan"
import { checkoutUrl } from "@/lib/billing/stripe"
import { prisma } from "@/lib/db"

/** Starts Pro checkout via PayU (Payment Link) or Stripe Checkout. The browser follows the returned URL. */
export async function POST(request: NextRequest) {
  return withUser(request, async (user) => {
    const provider = activePaymentProvider()
    if (provider === "payu") {
      const link = await createPayuPaymentLink(user)
      return Response.json({ url: link.url, invoiceNumber: link.invoiceNumber, provider: "payu" })
    }
    return Response.json({ url: await checkoutUrl(prisma, user), provider: "stripe" })
  })
}
