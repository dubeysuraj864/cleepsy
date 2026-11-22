import { existsSync } from "node:fs"
import { spawnSync } from "node:child_process"

import { resolveWhisperBinary, resolveWhisperModel } from "../whisper/whisper"

function version(bin: string, args: string[]) {
  const result = spawnSync(bin, args, { encoding: "utf8" })
  if (result.error || result.status !== 0) return null
  return (result.stdout || result.stderr).split("\n")[0].trim()
}

export function toolReport(settings?: { whisperBinaryPath?: string; whisperModelPath?: string }) {
  const whisperBinary = resolveWhisperBinary(settings?.whisperBinaryPath || "")
  const whisperModel = resolveWhisperModel(settings?.whisperModelPath || "")
  return {
    ffmpeg: version("ffmpeg", ["-version"]),
    ffprobe: version("ffprobe", ["-version"]),
    ytdlp: version("yt-dlp", ["--version"]),
    ollama: version("ollama", ["--version"]),
    whisperBinary: existsSync(whisperBinary) ? whisperBinary : null,
    whisperModel: existsSync(whisperModel) ? whisperModel : null,
    node: process.version,
  }
}
