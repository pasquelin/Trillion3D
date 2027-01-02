import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { taaPhaseCount } from '../../../post/taa/frame.ts'
import { hearsEveryPixel, verifyImages } from '../barrier/convergeRules.ts'
import { texturesStream } from '../session/streams.ts'

/** A tile was served or left pending within a whole round of the jitter, by a session that streams
 *  (`texturesStream`): one that streams nothing waits for no tile its pixels named. */
export const texturesVerifying = (rt: WebgpuPagesRuntime) =>
  texturesStream(rt) && !!rt.vis.textures?.counters.verifying(verifyImages(taaPhaseCount(rt)))

/** What a seat's still hearing decided, and at which image, and the view revision it saw then: decided once an image, read alike by every
 *  pass that asks tiles and by the reduction. One record a seat, made once. */
type StillHearing = {
  frame: number
  every: boolean
  view: number
  /** The texture pool the last image saw, and the image it changed at. */
  pool: object | undefined
  grownAt: number
}
const hearings = new WeakMap<object, StillHearing>()
const UNHEARD: StillHearing = {
  frame: -1,
  every: false,
  view: -1,
  pool: undefined,
  grownAt: -Infinity,
}

/**
 * Whether every pixel of this image speaks (`FEEDBACK_EVERY`): a barrier's images (`textureConverging`), and a still view's `ROWS_HEARD` images
 * after a pass landed tiles (`hearsEveryPixel`, `sinceLanded`), tiles still on their way or not. The barrier's rule on the live loop: an image hears its speaking pixels alone, one in 256, and a pixel
 * names one missing pick at a time, so a still view that hears only them finds the second missing tile of a pixel a whole round of the rows after
 * its first, 512 images, and the verification each find restarts never ends — long-district at rest still found tiles 900 images on. The images
 * that hear every pixel name at once what each pixel misses next; a view that moves hears as before, a scene that moves under a still view does not (#1677).
 */
export function texturesHearEvery(rt: WebgpuPagesRuntime) {
  const { run } = rt,
    textures = rt.vis.textures
  if (run.textureConverging) return true
  // A session that streams nothing hears nothing (`texturesStream`): no pixel of it speaks.
  if (!textures || !texturesStream(rt)) return false
  let heard = hearings.get(textures.counters)
  if (!heard) hearings.set(textures.counters, (heard = { ...UNHEARD }))
  if (heard.frame === run.frame) return heard.every
  // The view stands where its camera does: a scene that moves — the pages that stream in while it loads — names what its pixels miss next as
  // a still one does (#1677); counted on the view's revision alone, the scene's moved at each image of a load, and its tiles were found one
  // pixel in 256 at a time.
  const { view } = run.gate.revisions,
    still = heard.view === view
  heard.frame = run.frame
  heard.view = view
  const pool = rt.setup.texturePools?.pool
  if (pool !== heard.pool) {
    if (heard.pool) heard.grownAt = run.frame
    heard.pool = pool
  }
  heard.every = hearsEveryPixel(still, textures.counters, run.frame - heard.grownAt)
  textures.feedback.hearEvery(heard.every)
  return heard.every
}

/** The feedback word the opaque resolve speaks by: every pixel at a barrier, or on a still view's images after a landing (`texturesHearEvery`); else
 *  the image's own pixels, which name what is missing while the last tiles served are verified. A blended fragment keeps to its own read
 *  (`writeViewFrame`). */
export const imageFeedbackWord = (rt: WebgpuPagesRuntime) =>
  rt.vis.textures?.feedback.phaseWord(rt.run.textureConverging, texturesVerifying(rt)) ?? 0
