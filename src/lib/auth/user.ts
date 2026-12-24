import type { PrismaClient, User } from "@prisma/client"
import type { NextRequest } from "next/server"

import { withApi } from "../api"
import { prisma } from "../db"
import { HttpError } from "../http"
import { authDisabled } from "./gate"
import { SESSION_COOKIE, verifySession } from "./session"

export type SessionUser = Pick<User, "id" | "email" | "name" | "image" | "role">

export function parseAdminEmails(value: string | null | undefined): Set<string> {
  return new Set(
    (value || "")
      .split(",")
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean),
  )
}

export function isAdmin(user: Pick<User, "role">): boolean {
  return user.role === "admin"
}

export function requireAdmin(user: Pick<User, "role">) {
  if (!isAdmin(user)) throw new HttpError(403, "Only an admin can change server settings.")
}

async function localDefaultUser(db: PrismaClient): Promise<SessionUser> {
  const select = { id: true, email: true, name: true, image: true, role: true } as const
  const preferredEmail = process.env.LOCAL_USER_EMAIL?.trim().toLowerCase()
  const existing =
    (preferredEmail ? await db.user.findUnique({ where: { email: preferredEmail }, select }) : null) ??
    (await db.user.findFirst({ where: { role: "admin" }, orderBy: { createdAt: "asc" }, select })) ??
    (await db.user.findFirst({ where: { videos: { some: {} } }, orderBy: { createdAt: "asc" }, select })) ??
    (await db.user.findFirst({ orderBy: { createdAt: "asc" }, select }))
  if (existing) return { ...existing, role: "admin" }
  const created = await db.user.create({
    data: { email: preferredEmail || "local@cleepsy.local", name: "Local User", role: "admin", lastLoginAt: new Date() },
    select,
  })
  await db.userSetting.upsert({ where: { userId: created.id }, create: { userId: created.id }, update: {} })
  return created
}

/** The user behind the request's session cookie, or the local user when AUTH_DISABLED=true. */
export async function sessionUser(request: NextRequest, db: PrismaClient = prisma): Promise<SessionUser | null> {
  const session = verifySession(request.cookies.get(SESSION_COOKIE)?.value, process.env.SESSION_SECRET || "")
  if (session) {
    const user = await db.user.findUnique({
      where: { id: session.userId },
      select: { id: true, email: true, name: true, image: true, role: true },
    })
    if (user) return user
  }
  if (authDisabled()) return localDefaultUser(db)
  return null
}

/** withApi, plus a signed-in user. Responds 401 when there is none (or it was deleted). */
export function withUser(
  request: NextRequest,
  handler: (user: SessionUser) => Promise<Response>,
  options?: { dynamic?: boolean },
) {
  return withApi(
    request,
    async () => {
      const user = await sessionUser(request)
      if (!user) throw new HttpError(401, "Sign in first.")
      return handler(user)
    },
    options,
  )
}

/** Creates or refreshes a user at sign-in. The role follows ADMIN_EMAILS every time. */
export async function upsertSignedInUser(
  db: PrismaClient,
  input: { email: string; name?: string; image?: string; googleSub?: string | null },
  adminEmails = parseAdminEmails(process.env.ADMIN_EMAILS),
) {
  const email = input.email.trim().toLowerCase()
  if (!email || !email.includes("@")) throw new HttpError(400, "A valid email is required to sign in.")
  const role = adminEmails.has(email) ? "admin" : "user"
  const now = new Date()
  const profile = {
    ...(input.name ? { name: input.name.slice(0, 120) } : {}),
    ...(input.image ? { image: input.image.slice(0, 500) } : {}),
  }
  // Match the Google subject first (emails can change), then the email.
  const existing =
    (input.googleSub ? await db.user.findUnique({ where: { googleSub: input.googleSub } }) : null) ??
    (await db.user.findUnique({ where: { email } }))
  const user = existing
    ? await db.user.update({
        where: { id: existing.id },
        data: { ...profile, email, role, lastLoginAt: now, ...(input.googleSub ? { googleSub: input.googleSub } : {}) },
      })
    : await db.user.create({
        data: { ...profile, email, role, lastLoginAt: now, googleSub: input.googleSub || null },
      })
  await db.userSetting.upsert({ where: { userId: user.id }, create: { userId: user.id }, update: {} })
  return user
}

/** Local development only: email sign-in without Google. */
export function devLoginEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV !== "production" && env.AUTH_DEV_LOGIN === "true"
}
