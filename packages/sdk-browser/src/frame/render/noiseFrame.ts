import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { dropTaaHistory } from '../../post/taa/landing.ts'
import { stochasticCycle, stochasticPhase } from '../../post/taa/frameState.ts'
import { isFinalImage } from './finalImage.ts'
import { blueNoisePending } from '../../gpu/noise/blueNoiseTextures.ts'
import type { noiseClock } from '../revisions.ts'

/**
 * THE NOISE'S CLOCK: the image number the per-image noise is indexed by — the images counted
 * (`run.images`): a frame asked and not drawn moves none —, the images other views drew meanwhile left out (`viewImages`), counted from an anchor so that two worlds that reach the same view by other histories meet the same noise on the
 * image they hold. The anchor is the later of the light's start and the view's last change once the accumulation has been through a cycle of the noise since (until then the index never
 * breaks), and the final image of the establishment is drawn at zero. `beginNoiseImage` advances it once an image; `noiseFrame` only reads.
 */
export function noiseFrame(
  rt: Pick<WebgpuPagesRuntime, 'run' | 'surfaceAtlas' | 'lights' | 'context' | 'gpu'>,
) {
  // A session that freezes its temporal sequences draws every image on the final image's phase.
  if (rt.context.freezeTemporalSequences === true) return 0
  const start = lightStart(rt)
  // The light has not begun: zero while it will (the view is not held meanwhile).
  if (start === undefined) return 0
  const clock = rt.run.gate?.hold?.noise
  if (!clock) return Math.max(0, rt.run.images - start)
  // The start and the anchor in the view's own images: each less the images other views had drawn by then.
  const litAway = clock.litAt === start ? clock.litAway : clock.away
  const base = Math.max(start - litAway, clock.anchor - clock.anchorAway)
  return Math.max(0, viewImages(rt.run) - base)
}

/** The drawn view's own images: the session's (`run.images`) less those other views drew while it
 *  was aside (`away`); one view alone counts the session's. */
export const viewImages = (run: WebgpuPagesRuntime['run']) => run.images - run.gate.hold.noise.away

/** The drawn view's own frames: the session's (`run.frame`) less those other views moved while it
 *  was aside (`framesAway`); one view alone counts the session's. What a history that follows the
 *  frame before by its number reads: a frame another view drew between two of its own is none of
 *  them. */
export const viewFrames = (run: WebgpuPagesRuntime['run']) =>
  run.frame - run.gate.hold.noise.framesAway

/** Sets the drawn view's counts aside (`sign` -1, as it leaves) or takes them back (`sign` 1, as it
 *  is drawn again) at the session's image and frame: what other views draw meanwhile lands in its
 *  `away` and `framesAway` (`viewImages`, `viewFrames`, `useWebgpuView`). */
export function setViewCountsAside(run: WebgpuPagesRuntime['run'], sign: 1 | -1) {
  const clock = run.gate.hold.noise
  clock.away += sign * run.images
  clock.framesAway += sign * run.frame
}

/** Anchors the drawn view's noise at the session's image `image` (`noiseFrame`). */
export function anchorNoise(clock: ReturnType<typeof noiseClock>, image: number) {
  clock.anchor = image
  clock.anchorAway = clock.away
}

/** The image the surface atlas's light began on: zero with no cache or no light to begin, `undefined` while it can begin and has not. */
function lightStart(rt: Pick<WebgpuPagesRuntime, 'surfaceAtlas' | 'lights' | 'gpu'>) {
  // The blue noise's file is an input of the light, cache or none (`lightInputsReady`): until
  // it lands the light has not begun, so that its beginning drops the stand-in's history.
  if (lightCanBegin(rt) && blueNoisePending(rt.gpu.device)) return undefined
  const cache = rt.surfaceAtlas
  if (!cache) return 0
  const begunAt = cache.lighting?.begunAt
  return begunAt === undefined && lightCanBegin(rt) ? undefined : (begunAt ?? 0)
}

/**
 * Advances the view's clock for the image about to be drawn or held, once; `quiet` says the view stands with everything else established, `accumulating` that a temporal pass runs
 * on this image (`taaRuns`). The index counts from the start of the burst of changes the image belongs to (changes less than a cycle of the noise apart, `stochasticCycle`): it never
 * breaks while the view keeps changing, whatever the history before. Once the view has been calm for a cycle it counts from the last change, and the first quiet image jumps it to
 * zero. Returns whether the image must be drawn for the clock: within the cycle, or the final image. A term unsettled again after the final image continues the index from it.
 */
export function beginNoiseImage(
  rt: Pick<WebgpuPagesRuntime, 'run' | 'surfaceAtlas' | 'lights' | 'gpu'>,
  quiet: boolean,
  accumulating: boolean,
) {
  const { run } = rt
  const { hold } = run.gate
  const clock = hold.noise
  const sample = stochasticPhase(rt.gpu.temporal?.frame),
    cycle = stochasticCycle(accumulating)
  // Changed: a revision moved since the frame the gate kept, or one moved while that frame was drawn (a tile landed), which leaves the witness unstable; counted once. The temporal
  // pass turning on or off changes the noise as well, and so does the light beginning, which also starts the temporal history again: it was accumulated on a noise frozen at zero
  // (`noiseFrame`), which no later image averages away.
  const start = lightStart(rt)
  const lit = start !== undefined
  const lightBegan = lit && !clock.lit
  const changed =
    !hold.same(run.gate.revisions) ||
    (hold.stable === false && !clock.changed) ||
    accumulating !== clock.accumulating ||
    lit !== clock.lit
  clock.changed = changed
  clock.accumulating = accumulating
  clock.lit = lit
  if (lightBegan) dropTaaHistory(rt.gpu.temporal?.frame)
  // The light's start seen first, in the view's own images from here (`noiseFrame`).
  if (lit && clock.litAt !== start) {
    clock.litAt = start
    clock.litAway = clock.away
  }
  if (changed) {
    if (clock.changedAt === -Infinity || sample - clock.sampleAt >= cycle)
      anchorNoise(clock, run.images)
    clock.changedAt = run.images
    clock.changedAway = clock.away
    clock.sampleAt = sample
    return (clock.final = false)
  }
  const established = quiet && lit
  if (sample - clock.sampleAt < cycle) return established
  // The cycle is over: the index counts from the last change, once.
  if (clock.calmAt !== clock.changedAt) {
    clock.calmAt = clock.changedAt
    clock.anchor = clock.changedAt
    clock.anchorAway = clock.changedAway
  }
  if (!established) {
    if (clock.anchor < run.images) clock.final = false
    return false
  }
  // A final image drawn before the light began is not the final one: the light's start moves no revision.
  if (!clock.final || clock.anchor < start) {
    anchorNoise(clock, run.images)
    clock.final = true
  }
  return isFinalImage(run)
}

/** The images of the drawn view since it last changed (a revision moved, in or between images): what its temporal histories have had to
 *  follow the change — the session's images less those other views drew meanwhile (`away` since `changedAway`), which move no
 *  history of this one —; unbounded for a view that never changed. */
export const imagesSinceChange = (run: WebgpuPagesRuntime['run']) => {
  const clock = run.gate?.hold?.noise
  return clock ? run.images - clock.changedAt - (clock.away - clock.changedAway) : Infinity
}

/** Whether the surface atlas's light can begin in this session: it lights the scene's lights from their buffer, and a store with no lit light has none. */
const lightCanBegin = ({ lights }: Pick<WebgpuPagesRuntime, 'lights'>) =>
  !!lights?.buffer && !lights.store.unlit
