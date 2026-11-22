"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { useEffect, useState } from "react"
import { Clapperboard, House, Library, LogOut, Send, Settings } from "lucide-react"

const links = [
  { href: "/", label: "Overview", icon: House },
  { href: "/create", label: "Create", icon: Clapperboard },
  { href: "/library", label: "Library", icon: Library },
  { href: "/publishing", label: "Publishing", icon: Send },
  { href: "/settings", label: "Settings", icon: Settings },
]

function useAuthEnabled(pathname: string) {
  const [enabled, setEnabled] = useState(false)
  useEffect(() => {
    let alive = true
    fetch("/api/auth/session")
      .then((response) => (response.ok ? response.json() : { enabled: false }))
      .then((body: { enabled?: boolean }) => alive && setEnabled(Boolean(body.enabled)))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [pathname])
  return enabled
}

async function logout() {
  await fetch("/api/auth/logout", { method: "POST" }).catch(() => {})
  window.location.assign("/login")
}

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const authEnabled = useAuthEnabled(pathname)
  if (pathname === "/login") {
    return <main className="mx-auto w-full max-w-6xl px-4 py-6 md:px-8 md:py-8">{children}</main>
  }
  return (
    <div className="min-h-full md:grid md:grid-cols-[220px_1fr]">
      <aside className="hidden border-r border-border bg-sidebar md:flex md:flex-col md:px-4 md:py-6">
        <Link href="/" className="px-2">
          <p className="text-[11px] tracking-[0.22em] text-muted-foreground uppercase">Local studio</p>
          <p className="font-display text-3xl leading-none text-primary" style={{ fontFamily: "var(--font-display)" }}>
            Shortbay
          </p>
        </Link>
        <nav className="mt-8 flex flex-col gap-1">
          {links.map((link) => {
            const active = pathname === link.href
            const Icon = link.icon
            return (
              <Link
                key={link.href}
                href={link.href}
                className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm ${active ? "bg-primary text-primary-foreground" : "text-foreground/80 hover:bg-muted"}`}
              >
                <Icon className="size-4" />
                {link.label}
              </Link>
            )
          })}
        </nav>
        {authEnabled ? (
          <button
            type="button"
            onClick={logout}
            className="mt-auto flex items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-foreground/80 hover:bg-muted"
          >
            <LogOut className="size-4" />
            Log out
          </button>
        ) : null}
        <p className={`${authEnabled ? "mt-3" : "mt-auto"} px-2 text-xs leading-5 text-muted-foreground`}>
          Runs on this Mac. Nothing is uploaded until you approve it.
        </p>
      </aside>
      {authEnabled ? (
        <button
          type="button"
          onClick={logout}
          aria-label="Log out"
          className="fixed top-3 right-3 z-40 rounded-full border border-border bg-sidebar/95 p-2 text-muted-foreground md:hidden"
        >
          <LogOut className="size-4" />
        </button>
      ) : null}
      <div className="pb-20 md:pb-0">
        <main className="mx-auto w-full max-w-6xl px-4 py-6 md:px-8 md:py-8">{children}</main>
      </div>
      <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-border bg-sidebar/95 backdrop-blur md:hidden">
        {links.map((link) => {
          const active = pathname === link.href
          const Icon = link.icon
          return (
            <Link key={link.href} href={link.href} className={`flex flex-col items-center gap-1 py-2 text-[11px] ${active ? "text-primary" : "text-muted-foreground"}`}>
              <Icon className="size-4" />
              {link.label}
            </Link>
          )
        })}
      </nav>
    </div>
  )
}
