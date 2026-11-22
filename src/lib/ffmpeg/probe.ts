import { buildProbeArgs } from "./commands"
import { runChecked } from "./exec"

export type MediaInfo = {
  durationSec: number
  width: number
  height: number
  videoCodec: string
  audioCodec: string
  hasAudio: boolean
}

export function parseProbe(json: unknown): MediaInfo {
  const data = json as {
    format?: { duration?: string }
    streams?: { codec_type?: string; codec_name?: string; width?: number; height?: number }[]
  }
  const streams = data.streams ?? []
  const video = streams.find((stream) => stream.codec_type === "video")
  const audio = streams.find((stream) => stream.codec_type === "audio")
  return {
    durationSec: Number(data.format?.duration ?? 0) || 0,
    width: video?.width ?? 0,
    height: video?.height ?? 0,
    videoCodec: video?.codec_name ?? "",
    audioCodec: audio?.codec_name ?? "",
    hasAudio: Boolean(audio),
  }
}

export async function probeFile(input: string): Promise<MediaInfo> {
  const result = await runChecked("ffprobe", buildProbeArgs(input), 60_000)
  return parseProbe(JSON.parse(result.stdout))
}
