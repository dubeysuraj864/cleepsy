import { PrismaClient } from "@prisma/client"

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient; pragma?: boolean }

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.PRISMA_LOG === "1" ? ["error", "warn"] : ["error"],
  })

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma

export async function prepareDatabase() {
  if (globalForPrisma.pragma) return
  await prisma.$queryRawUnsafe("PRAGMA journal_mode=WAL;")
  await prisma.$queryRawUnsafe("PRAGMA busy_timeout=5000;")
  globalForPrisma.pragma = true
}

export type Db = PrismaClient
