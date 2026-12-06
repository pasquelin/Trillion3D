import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { noiseClock } from '../revisions.ts'
import { anchorNoise, noiseFrame } from './noiseFrame.ts'

/**
 * THE INDICES AN IMAGE DRAWS FROM, read between two frames (`world.diagnostic.sequences`): two runs
 * of one sequence of frames on a fixed time step draw one image at a frame only where every one
 * agrees, so a run that compares them names the first that differs (#1598). In order, what has
 * arrived, then the clocks, then the sequences: −1 for one the session does not have.
 */
export interface ImageSequences {
  /** The streaming pages of geometry landed so far (`arrivals`). */
  pages: number
  /** The texture tiles served so far (`textureTilesServed`). */
  tiles: number
  /** The session's image number (`run.frame`, `advanceImageNumber`): from 0 at its opening, never
   *  restarted; the image's own index wherever a pass hashes it. */
  image: number
  /** The real seconds the world's steps lived (`realClock`): the image's own clock on a fixed
   *  step (`imageTimeMs`), which runs through a paused world's frames. */
  real: number
  /** The world's time, in seconds (`world.clock.time`). */
  world: number
  /** The noise clock's index (`noiseFrame`, `lightingPhase`): the lighting's, the shadows', the
   *  reflections', the probes' and the resolve's noise. */
  noise: number
  /** The temporal antialiasing's jitter rank (`TaaFrameState.sample`), zero at a cut. */
  jitter: number
  /** The images its history accumulated (`TaaFrameState.accumulated`). */
  history: number
  /** The texture feedback's rotation (`phaseWord`): the pixels that ask the tiles at this image. */
  feedback: number
}

/** The indices the next image of `rt`'s main view draws from (`ImageSequences`). */
export function imageSequences(rt: WebgpuPagesRuntime): ImageSequences {
  const taa = rt.gpu.temporal?.frame
  return {
    pages: rt.services.residency.arrivals,
    tiles: rt.vis.textures?.counters.served ?? -1,
    image: rt.run.frame,
    real: rt.context.realClock?.[0] ?? -1,
    world: rt.context.worldClock?.[0] ?? -1,
    noise: noiseFrame(rt),
    jitter: taa?.sample ?? -1,
    history: taa?.accumulated ?? -1,
    feedback: rt.vis.textures?.feedback.phaseWord(false) ?? -1,
  }
}

/**
 * Restarts the image's sequences of a session whose image clock is the world's (a fixed time step,
 * `WorldOptions.fixedTimeStep`, or a reference), as its view's first image finds them: the view
 * cut, every history of it dropped at its next image and the jitter back to its first rank
 * (`cutView`, `dropTaaHistory`), and the noise clock new, counted from that image (`noiseClock`).
 * Two runs that reach one view by loadings of other lengths draw their next images on the same
 * phase from there, as two sessions do from their opening. Refused by name on the wall clock
 * (`SEQUENCES_NOT_FIXED`), where no two runs draw one image at a frame anyway.
 */
export function restartImageSequences(rt: WebgpuPagesRuntime) {
  if (rt.context.worldImageClock !== true)
    throw new EngineError(
      'SEQUENCES_NOT_FIXED',
      'The image sequences restart only in a world on a fixed time step (WorldOptions.fixedTimeStep)',
    )
  const { gate } = rt.run
  gate.cutView()
  // Anchored on the images counted, which the clock counts from (`noiseFrame`), never the frame; the
  // images and frames other views drew are kept (`away`, `framesAway`), the view's own counts running on.
  const clock = gate.hold.noise
  Object.assign(clock, noiseClock(), { away: clock.away, framesAway: clock.framesAway })
  anchorNoise(clock, rt.run.images)
}
