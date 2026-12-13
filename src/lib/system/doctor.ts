import { existsSync } from "node:fs"
import { spawnSync } from "node:child_process"

import { aiModelName, aiProvider } from "../ai/provider"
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
    ollama: aiProvider() === "ollama" ? version("ollama", ["--version"]) : null,
    /** Which AI picks moments, e.g. "claude · claude-opus-5-5", or null if it can't run. */
    ai:
      aiProvider() === "claude"
        ? process.env.ANTHROPIC_API_KEY?.trim()
          ? `claude · ${aiModelName()}`
          : null
        : version("ollama", ["--version"]) ? "ollama" : null,
    whisperBinary: existsSync(whisperBinary) ? whisperBinary : null,
    whisperModel: existsSync(whisperModel) ? whisperModel : null,
    node: process.version,
  }
}
