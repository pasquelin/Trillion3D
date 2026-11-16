// One capture of a ghost run judged (#1598): every play's picture of it decoded once and read by
// LDR-FLIP once (`flipImage`), held to the reference of the same instant — itself decoded and read
// once — inside the disocclusion mask, made once of the references' depths; and each play past the
// first held to the first's (the A/A floor), the first's reading serving both. A capture is judged
// in a worker thread (`judgePool.ts`) or in place: its numbers are the same bit for bit.
import { readFileSync } from 'node:fs'
import { decodePng } from '../../../packages/sdk-node/src/image/png.mts'
import { compareImages } from '../../../packages/sdk-core/src/diagnostic/compareImages.ts'
import { flipImage, type FlipImage } from '../../runner/references/flip.ts'
import type { CameraRecord } from '../capture/cameraRecord.ts'
import { readDepthView } from '../truth/depthView.ts'
import { disocclusionMask } from './disocclusion.ts'
import { judgeRead, sameSize, type Picture, type ShotError } from './judge.ts'

/** A reference's depth as its record keeps it: the file and the camera it was drawn from. */
export type DepthRecord = { depth: string; camera: CameraRecord }

/** A capture to judge: its name, each play's picture — the first play's first —, the reference the
 *  plays are held to where there is one, with the depths of it and of the frame before where a
 *  window's mask is made, and whether the pictures go back (a still view's flicker reads them). */
export interface CaptureJob {
  shot: string
  lives: string[]
  reference?: { image: string; depths?: { now: DepthRecord; before: DepthRecord } }
  pictures?: boolean
}

/** What a play past the first differs from the first's by: its pixels, the image error's mean and
 *  95th percentile (0 where no pixel differs). */
type AaHeld = { differing: number; mean: number; p95: number }

/** A capture judged: each play held to the reference (none without one) and the mask; each play
 *  past the first held to the first; the first play's picture and the reference where held to one
 *  (what a kept frame shows), and every picture where asked. */
export interface CaptureResult {
  shot: string
  judged: ShotError[]
  mask: Uint8Array | null
  aa: AaHeld[]
  kept: { live: Picture; reference: Picture } | null
  pictures: Picture[] | null
}

const picture = (path: string): Picture => decodePng(readFileSync(path))

/** `job` judged (`CaptureResult`). */
export function judgeCapture(job: CaptureJob): CaptureResult {
  const pictures = job.lives.map(picture)
  const [first] = pictures
  // Each play's picture read by LDR-FLIP once, when first asked: by the reference, or the floor.
  const read: (FlipImage | undefined)[] = []
  const readOf = (k: number) =>
    (read[k] ??= flipImage(pictures[k].rgba, pictures[k].width, pictures[k].height))
  let judged: ShotError[] = [],
    mask: Uint8Array | null = null,
    kept: CaptureResult['kept'] = null
  if (job.reference) {
    const reference = picture(job.reference.image)
    const { width, height } = reference
    const depths = job.reference.depths
    mask = depths
      ? disocclusionMask(
          readDepthView(depths.now.depth, depths.now.camera, width, height),
          readDepthView(depths.before.depth, depths.before.camera, width, height),
        )
      : null
    for (const live of pictures) sameSize(reference, 'live picture', live)
    const held = flipImage(reference.rgba, width, height)
    judged = pictures.map((_, k) => judgeRead(readOf(k), held, { mask }))
    kept = { live: first, reference }
  }
  const aa = pictures.slice(1).map((other, at): AaHeld => {
    const { differentPixels } = compareImages(first.rgba, other.rgba, { alpha: false })
    if (differentPixels === 0) return { differing: 0, mean: 0, p95: 0 }
    sameSize(first, 'live picture', other)
    const { mean, p95 } = judgeRead(readOf(at + 1), readOf(0))
    return { differing: differentPixels, mean, p95 }
  })
  return { shot: job.shot, judged, mask, aa, kept, pictures: job.pictures ? pictures : null }
}

/** The buffers of `result` handed over, not copied, when it goes to another thread: each once, and
 *  only one a view spans whole — a view into a shared pool is copied, never taken from it. */
export function transfersOf(result: CaptureResult) {
  const views: ArrayBufferView[] = [
    ...result.judged.map(({ map }) => map),
    ...(result.mask ? [result.mask] : []),
    ...(result.kept ? [result.kept.live.rgba, result.kept.reference.rgba] : []),
    ...(result.pictures ?? []).map(({ rgba }) => rgba),
  ]
  const whole = views.filter(
    (view) => view.byteOffset === 0 && view.byteLength === view.buffer.byteLength,
  )
  return [...new Set(whole.map(({ buffer }) => buffer as ArrayBuffer))]
}
