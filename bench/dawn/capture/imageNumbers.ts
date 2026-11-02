// The engine's numbers of the bench's frames: each frame's image found in the engine's frame time
// window by its number, never by its position.
import {
  HELD_FRAME_VERDICTS,
  type FrameMetrics,
} from '../../../packages/sdk-core/src/contracts/metrics.ts'
import type { TimeImage, TimeWindow } from '../../../packages/sdk-core/src/diagnostic/frameTime.ts'
import type { FrameRecord } from './frames.ts'

/** Each record of an image takes that image's numbers from `time`, matched by its number, never by
 *  position (`TimeImage.frame`), the held frames left out: one held on an answer bears the number
 *  of the image to come. A record whose image `time` does not hold — the last, its frame left for
 *  a read to come (`TimeHandle.read`) — takes none. */
export function engineNumbers(records: FrameRecord[], time: TimeWindow | null) {
  const images = new Map<number, TimeImage>()
  for (const image of time?.images ?? [])
    if (!HELD_FRAME_VERDICTS.has(image.verdict)) images.set(image.frame, image)
  for (const record of records) {
    const image = record.frame === null ? undefined : images.get(record.frame)
    if (!image) continue
    record.engineCpuMs = image.cpuMs
    record.engineGpuMs = image.gpuMs
  }
}

/** The number of the image a frame drew (`FrameMetrics.frame`), `null` for one held. */
export const imageNumber = (metrics: FrameMetrics) =>
  metrics.frameVerdict && HELD_FRAME_VERDICTS.has(metrics.frameVerdict)
    ? null
    : (metrics.frame ?? null)
