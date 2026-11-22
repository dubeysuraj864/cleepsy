import { existsSync } from "node:fs"
import path from "node:path"

import type { Segment, WordTiming } from "../highlights/types"
import { runChecked } from "../ffmpeg/exec"

export type WhisperJson = {
  transcription?: {
    text?: string
    offsets?: { from?: number; to?: number }
    timestamps?: { from?: string; to?: string }
    tokens?: { text?: string; offsets?: { from?: number; to?: number } }[]
  }[]
}

function secondsFromOffsets(from?: number, to?: number, fallbackStart = 0, fallbackEnd = 0) {
  const start = typeof from === "number" ? from / 1000 : fallbackStart
  const end = typeof to === "number" ? to / 1000 : fallbackEnd
  return { start, end: Math.max(start + 0.05, end) }
}

export function parseWhisperJson(data: WhisperJson): Segment[] {
  const rows = data.transcription ?? []
  const segments: Segment[] = []
  for (const row of rows) {
    const text = String(row.text ?? "").replace(/\s+/g, " ").trim()
    if (!text) continue
    const range = secondsFromOffsets(row.offsets?.from, row.offsets?.to)
    const words: WordTiming[] = []
    for (const token of row.tokens ?? []) {
      const tokenText = String(token.text ?? "").replace(/\s+/g, " ").trim()
      if (!tokenText || tokenText.startsWith("[")) continue
      const timing = secondsFromOffsets(token.offsets?.from, token.offsets?.to, range.start, range.end)
      words.push({ ...timing, text: tokenText })
    }
    segments.push({ start: range.start, end: range.end, text, words: words.length > 0 ? words : undefined })
  }
  return segments
}

export function resolveWhisperBinary(configured: string): string {
  if (configured && existsSync(configured)) return configured
  const candidates = [
    path.join(process.cwd(), "vendor", "whisper.cpp", "build", "bin", "whisper-cli"),
    path.join(process.cwd(), "vendor", "whisper.cpp", "build", "bin", "main"),
    "/tmp/whisper.cpp/build/bin/whisper-cli",
    "/tmp/whisper.cpp/build/bin/main",
  ]
  return candidates.find((candidate) => existsSync(candidate)) || configured || "whisper-cli"
}

export function resolveWhisperModel(configured: string): string {
  if (configured && existsSync(configured)) return configured
  const candidates = [
    path.join(process.cwd(), "vendor", "whisper.cpp", "models", "ggml-base.en.bin"),
    path.join(process.cwd(), "vendor", "whisper.cpp", "models", "ggml-small.en.bin"),
    "/tmp/whisper.cpp/models/ggml-tiny.en.bin",
    "/tmp/whisper.cpp/models/ggml-base.en.bin",
  ]
  return candidates.find((candidate) => existsSync(candidate)) || configured
}

export function buildWhisperArgs(input: {
  model: string
  wav: string
  outputBase: string
  threads: number
}): string[] {
  return [
    "-m",
    input.model,
    "-f",
    input.wav,
    "-of",
    input.outputBase,
    "-ojf",
    "-t",
    String(Math.max(1, input.threads)),
    "-l",
    "en",
    "-np",
  ]
}

export async function transcribeWav(input: {
  binary: string
  model: string
  wav: string
  outputBase: string
  threads: number
  timeoutMs?: number
}): Promise<Segment[]> {
  await runChecked(input.binary, buildWhisperArgs(input), input.timeoutMs ?? 3 * 60 * 60 * 1000)
  const { readFile } = await import("node:fs/promises")
  const raw = await readFile(`${input.outputBase}.json`, "utf8")
  return parseWhisperJson(JSON.parse(raw) as WhisperJson)
}
