import { mkdir, writeFile } from "node:fs/promises"
import path from "node:path"

import { buildAss } from "../subtitles/ass"
import type { Segment } from "../highlights/types"
import { buildRenderArgs, computeCoverCrop, type CropMode, type EncoderName } from "./commands"
import { runChecked } from "./exec"
import { probeFile } from "./probe"
import { detectContentCrop } from "./signals"

export async function renderShort(input: {
  sourcePath: string
  outputPath: string
  start: number
  end: number
  mode: CropMode
  encoder: EncoderName
  crf: number
  preset: string
  segments?: Segment[]
  subtitles: boolean
  subtitlePath?: string
}): Promise<{ outputPath: string; durationSec: number; width: number; height: number; videoCodec: string; audioCodec: string }> {
  await mkdir(path.dirname(input.outputPath), { recursive: true })
  const source = await probeFile(input.sourcePath)
  let smartCrop = null
  if (input.mode === "smart" && source.width > 0 && source.height > 0) {
    const detected = await detectContentCrop(input.sourcePath, input.start, input.end)
    smartCrop = computeCoverCrop(source.width, source.height, detected)
  }
  let subtitlesPath: string | undefined
  if (input.subtitles && input.segments && input.segments.length > 0) {
    subtitlesPath = input.subtitlePath || input.outputPath.replace(/\.mp4$/i, ".ass")
    await mkdir(path.dirname(subtitlesPath), { recursive: true })
    await writeFile(subtitlesPath, buildAss(input.segments, input.start, input.end), "utf8")
  }
  const args = buildRenderArgs({
    input: input.sourcePath,
    output: input.outputPath,
    start: input.start,
    end: input.end,
    mode: input.mode,
    encoder: input.encoder,
    crf: input.crf,
    preset: input.preset,
    subtitlesPath,
    smartCrop,
    hasAudio: source.hasAudio,
  })
  await runChecked("ffmpeg", args, 30 * 60 * 1000)
  const probed = await probeFile(input.outputPath)
  if (probed.width !== 1080 || probed.height !== 1920) {
    throw new Error(`Expected 1080x1920, got ${probed.width}x${probed.height}.`)
  }
  if (probed.videoCodec !== "h264") {
    throw new Error(`Expected H.264 video, got ${probed.videoCodec || "none"}.`)
  }
  if (source.hasAudio && probed.audioCodec !== "aac") {
    throw new Error(`Expected AAC audio, got ${probed.audioCodec || "none"}.`)
  }
  return {
    outputPath: input.outputPath,
    durationSec: probed.durationSec,
    width: probed.width,
    height: probed.height,
    videoCodec: probed.videoCodec,
    audioCodec: probed.audioCodec,
  }
}
