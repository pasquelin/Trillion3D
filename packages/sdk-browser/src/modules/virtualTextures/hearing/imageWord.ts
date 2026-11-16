import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { taaPhaseCount } from '../../../post/taa/frame.ts'
import { hearsEveryPixel, verifyImages } from '../barrier/convergeRules.ts'
import { texturesStream } from '../session/streams.ts'

/** A tile was served or left pending within a whole round of the jitter, by a session that streams
 *  (`texturesStream`): one that streams nothing waits for no tile its pixels named. */
export const texturesVerifying = (rt: WebgpuPagesRuntime) =>
  !!rt.vis.textures?.counters.verifying(verifyImages(taaPhaseCount(rt))) && texturesStream(rt)

/** What a seat's still hearing decided, and at which image, and the scene and view revisions it saw then: decided once an image, read alike by every
 *  pass that asks tiles and by the reduction. One record a seat, made once. */
type StillHearing = {
  frame: number
  every: boolean
  scene: number
  view: number
  /** The texture pool the last image saw, and the image it changed at. */
  pool: object | undefined
  grownAt: number
}
const hearings = new WeakMap<object, StillHearing>()
const UNHEARD: StillHearing = {
  frame: -1,
  every: false,
  scene: -1,
  view: -1,
  pool: undefined,
  grownAt: -Infinity,
}

/**
 * Whether every pixel of this image speaks (`FEEDBACK_EVERY`): a barrier's images (`textureConverging`), and a still view's after a pass landed tiles
 * with none left to land (`hearsEveryPixel`). The barrier's rule on the live loop: an image hears its speaking pixels alone, one in 256, and a pixel
 * names one missing pick at a time, so a still view that hears only them finds the second missing tile of a pixel a whole round of the rows after
 * its first, 512 images, and the verification each find restarts never ends — long-district at rest still found tiles 900 images on. The images
 * that hear every pixel name at once what each pixel misses next; a view that moves, or a scene that does, hears as before.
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
  const { scene, view } = run.gate.revisions,
    still = heard.scene === scene && heard.view === view
  heard.frame = run.frame
  heard.scene = scene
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
