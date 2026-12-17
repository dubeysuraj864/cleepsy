import type { NextRequest } from "next/server"

import { appUrl } from "@/lib/auth/google-signin"
import { allowedHosts } from "@/lib/auth/gate"
import { hostnameOf, isHostAllowed } from "@/lib/auth/hosts"
import { activatePayuPro, verifyPayuCallback, verifyPayuPaymentLink } from "@/lib/billing/payu"
import { prisma } from "@/lib/db"
import { log } from "@/lib/log"

function redirectBilling(status: "success" | "cancelled" | "pending") {
  return Response.redirect(`${appUrl()}/billing?checkout=${status}`, 303)
}

async function handleCallback(request: NextRequest) {
  const hostname = hostnameOf(request.headers.get("host"))
  const allowed = allowedHosts({ ALLOWED_HOSTS: process.env.ALLOWED_HOSTS, APP_URL: process.env.APP_URL })
  if (!isHostAllowed(hostname, allowed)) {
    return new Response("Forbidden host.", { status: 403 })
  }

  const params = request.nextUrl.searchParams
  const invoice = params.get("invoice") || ""
  const uid = params.get("uid") || ""
  const sig = params.get("sig") || ""

  if (!verifyPayuCallback(sig, uid, invoice)) {
    return redirectBilling("cancelled")
  }

  try {
    const verification = await verifyPayuPaymentLink(invoice)
    if (!verification.paid) {
      return redirectBilling("pending")
    }
    if (verification.userId && verification.userId !== uid) {
      return redirectBilling("cancelled")
    }
    await activatePayuPro(prisma, uid, invoice)
    return redirectBilling("success")
  } catch (error) {
    log("warn", "payu callback verification failed", {
      invoice,
      message: error instanceof Error ? error.message : String(error),
    })
    return redirectBilling("pending")
  }
}

/** PayU Payment Link successURL redirect (GET or POST). */
export async function GET(request: NextRequest) {
  return handleCallback(request)
}

export async function POST(request: NextRequest) {
  return handleCallback(request)
}
