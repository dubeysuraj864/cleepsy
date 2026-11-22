import { NextResponse, type NextRequest } from "next/server"

export function proxy(request: NextRequest) {
  const host = request.headers.get("host") || ""
  const hostname = host.replace(/:\d+$/, "")
  if (hostname !== "127.0.0.1" && hostname !== "localhost") {
    return NextResponse.json({ error: "Shortbay only listens for localhost." }, { status: 403 })
  }
  return NextResponse.next()
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
}
