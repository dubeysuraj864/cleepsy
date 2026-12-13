import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { prisma } from "@/lib/db"
import { workerHealth } from "@/lib/queue/heartbeat"

export async function GET(request: NextRequest) {
  return withUser(request, async () => Response.json(await workerHealth(prisma)))
}
