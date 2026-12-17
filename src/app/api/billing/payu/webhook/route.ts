import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { activatePayuPro, verifyPayuPaymentLink, verifyPayuResponseHash } from "@/lib/billing/payu"
import { prisma } from "@/lib/db"
import { HttpError } from "@/lib/http"
import { log } from "@/lib/log"

async function parsePayload(request: NextRequest): Promise<Record<string, string>> {
  const contentType = (request.headers.get("content-type") || "").toLowerCase()
  const raw = await request.text()
  if (!raw.trim()) return {}
  if (contentType.includes("application/json")) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>
      const out: Record<string, string> = {}
      for (const [k, v] of Object.entries(parsed)) {
        if (v !== null && v !== undefined) out[k] = typeof v === "object" ? JSON.stringify(v) : String(v)
      }
      return out
    } catch {
      throw new HttpError(400, "Invalid JSON webhook payload.")
    }
  }
  const params = new URLSearchParams(raw)
  const out: Record<string, string> = {}
  for (const [k, v] of params.entries()) out[k] = v
  return out
}

/**
 * PayU → Cleepsy webhook.
 * Authenticates via server-to-server PayU Payment Link verification (when invoiceNumber is present)
 * or SHA-512 reverse hash (when PAYU_MERCHANT_SALT is configured).
 */
export async function POST(request: NextRequest) {
  return withApi(request, async () => {
    const payload = await parsePayload(request)
    const invoice = (payload.invoiceNumber || payload.invoice_number || payload.merchantTransactionId || payload.txnid || "").trim()
    const salt = (process.env.PAYU_MERCHANT_SALT || "").trim()

    if (payload.hash && salt) {
      if (!verifyPayuResponseHash(payload, salt)) {
        throw new HttpError(400, "Invalid PayU signature.")
      }
      const status = (payload.status || "").toLowerCase()
      const userId = (payload.udf1 || "").trim()
      if (status === "success" && userId) {
        await activatePayuPro(prisma, userId)
        return Response.json({ received: true, activated: true, via: "hash" })
      }
      return Response.json({ received: true, activated: false, status })
    }

    if (!invoice) {
      throw new HttpError(400, "Missing PayU invoiceNumber or txnid.")
    }

    const verification = await verifyPayuPaymentLink(invoice)
    if (!verification.paid) {
      return Response.json({ received: true, activated: false, status: verification.status })
    }

    const userId = verification.userId || (payload.udf1 || "").trim()
    if (!userId) {
      log("warn", "payu webhook paid without udf1 userId", { invoice })
      return Response.json({ received: true, activated: false, reason: "missing_user" })
    }

    await activatePayuPro(prisma, userId)
    return Response.json({ received: true, activated: true, via: "oneapi" })
  })
}
