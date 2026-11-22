export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}

export class PermanentError extends Error {
  readonly permanent = true
}

export function isPermanentError(error: unknown): boolean {
  if (error instanceof PermanentError) return true
  const message = error instanceof Error ? error.message : String(error)
  return /permission|not confirmed|quota|public publishing is locked|refusing to upload|already uploaded|invalid privacy|disk space/i.test(
    message,
  )
}

export function jsonError(status: number, message: string, extra?: Record<string, unknown>) {
  return Response.json({ error: message, ...extra }, { status })
}

export function assertLocalhost(request: Request) {
  const host = request.headers.get("host") || ""
  const hostname = host.replace(/:\d+$/, "")
  if (hostname !== "127.0.0.1" && hostname !== "localhost") {
    throw new HttpError(403, "Shortbay only accepts requests on localhost.")
  }
  const origin = request.headers.get("origin")
  if (origin) {
    let parsed: URL
    try {
      parsed = new URL(origin)
    } catch {
      throw new HttpError(403, "Blocked a request with a bad Origin header.")
    }
    if (parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost") {
      throw new HttpError(403, "Cross-origin requests are blocked.")
    }
  }
}

export async function readJson<T>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T
  } catch {
    throw new HttpError(400, "Request body must be JSON.")
  }
}
