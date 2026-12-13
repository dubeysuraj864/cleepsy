import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { handleWebhook } from "@/lib/billing/stripe"
import { prisma } from "@/lib/db"
import { HttpError } from "@/lib/http"

/** Stripe → Cleepsy. Public: the Stripe-Signature header is the authentication. */
export async function POST(request: NextRequest) {
  return withApi(request, async () => {
    const signature = request.headers.get("stripe-signature")
    if (!signature) throw new HttpError(400, "Missing Stripe-Signature header.")
    // The signature covers the exact bytes, so read the body as text, untouched.
    const result = await handleWebhook(prisma, await request.text(), signature)
    return Response.json({ received: true, ...result })
  })
}
