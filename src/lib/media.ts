import { createReadStream } from "node:fs"
import { stat } from "node:fs/promises"
import { Readable } from "node:stream"

export async function streamFile(request: Request, filePath: string, contentType = "video/mp4") {
  const info = await stat(filePath)
  const range = request.headers.get("range")
  if (!range) {
    const stream = Readable.toWeb(createReadStream(filePath)) as ReadableStream
    return new Response(stream, {
      headers: {
        "content-type": contentType,
        "content-length": String(info.size),
        "accept-ranges": "bytes",
        "cache-control": "private, max-age=0",
      },
    })
  }
  const match = /bytes=(\d+)-(\d*)/.exec(range)
  if (!match) return new Response(null, { status: 416 })
  const start = Number(match[1])
  const end = match[2] ? Number(match[2]) : Math.max(0, info.size - 1)
  if (start >= info.size || end >= info.size || start > end) {
    return new Response(null, { status: 416, headers: { "content-range": `bytes */${info.size}` } })
  }
  const stream = Readable.toWeb(createReadStream(filePath, { start, end })) as ReadableStream
  return new Response(stream, {
    status: 206,
    headers: {
      "content-type": contentType,
      "content-length": String(end - start + 1),
      "content-range": `bytes ${start}-${end}/${info.size}`,
      "accept-ranges": "bytes",
      "cache-control": "private, max-age=0",
    },
  })
}
