import { PrismaClient } from "@prisma/client"

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient; connected?: boolean }

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.PRISMA_LOG === "1" ? ["error", "warn"] : ["error"],
  })

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma

/** Connects early so the worker fails loudly at startup if Postgres is unreachable. */
export async function prepareDatabase() {
  if (globalForPrisma.connected) return
  await prisma.$connect()
  globalForPrisma.connected = true
}

export type Db = PrismaClient
