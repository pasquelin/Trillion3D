import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import type { MeasuredWorldOptions } from '../../session/options.ts'
import { REFERENCE_APPROXIMATIONS } from './referenceApproximations.ts'

/**
 * THE ENGINE'S REFERENCE MODE (#1281, #1553): the image a rendering technique is held to
 * (CONTRIBUTING.md, "Image and fidelity", class 2), drawn by the engine itself with every
 * approximation it names switched off:
 * - `renderScale`: the frame drawn at the display, 1, never reconstructed from fewer pixels;
 * - `temporalReuse`: no temporal antialiasing, no jitter, no history of the image itself;
 * - `shadowResolution`: shadows at the level they ask, from the full page pool; a pool the GPU
 *   budget shrank, or a full one whose fill raised the maps' resolution bias
 *   (`shadowResolutionBias` above 0), refuses the capture by name, never passes for the reference;
 * - `supersampling`: `factor²` samples a pixel, each a whole frame of the main view shifted to one
 *   cell of a grid over the pixel, accumulated in linear light (`referenceCapture.ts`);
 * - `wallClock`: the clock the image reads is the world's, which stands while the capture draws.
 * The lighting's histories (bounced light, reflections, filtered shadows) and the exposure are the
 * view's own, converged before the first sample and kept through them; the effect chain is drawn.
 * The capture is of a held view, refused while it does not hold.
 */

/** Samples per pixel and axis the reference draws unless the page asks another. */
const REFERENCE_FACTOR = 8

/** The frames a capture waits for the view to hold its image, unless the page asks another. */
const REFERENCE_HOLD_FRAMES = 600

/** What a page asks of the reference mode: `true` for the defaults. */
export type ReferenceOptions =
  | boolean
  | {
      /** Samples per pixel and axis: the image is the mean of `factor²` frames. @defaultValue 8 */
      factor?: number
      /** The most frames a capture draws waiting for the view to hold. @defaultValue 600 */
      holdFrames?: number
    }

/** What the reference mode of an open session draws: the samples a pixel gets, the frames a hold
 *  may take, every approximation it names, and what the last capture drew. */
export interface ReferenceMode {
  /** Samples per pixel and axis. */
  factor: number
  /** Samples per pixel, `factor²`. */
  samples: number
  /** The most frames a capture waits for the view to hold its image. */
  holdFrames: number
  approximations: typeof REFERENCE_APPROXIMATIONS
  /** The frames the last capture drew to hold the view and the samples it accumulated; null before
   *  the first capture. */
  last: { holdFrames: number; samples: number } | null
}

/** A whole number from 1 up, the default where none is asked; any other is refused by name. */
function count(asked: number | undefined, fallback: number, name: string) {
  if (asked === undefined) return fallback
  if (!Number.isInteger(asked) || asked < 1)
    throw new EngineError(
      'INVALID_REFERENCE',
      `The reference's ${name} is a whole number from 1 up`,
    )
  return asked
}

/** The options a session opens on: `options` itself outside reference mode; in it, every named
 *  approximation off. The reference is drawn at the display, so the canvas keeps its size and the
 *  session may be interactive: the capture holds the loop while it draws. */
export function referenceOptions(options: MeasuredWorldOptions): {
  options: MeasuredWorldOptions
  reference: ReferenceMode | null
} {
  const asked = options.reference
  if (!asked) return { options, reference: null }
  const given = typeof asked === 'object' ? asked : {}
  const factor = count(given.factor, REFERENCE_FACTOR, 'factor')
  return {
    options: { ...options, renderScale: 1, temporalAntialiasing: false },
    reference: {
      factor,
      samples: factor * factor,
      holdFrames: count(given.holdFrames, REFERENCE_HOLD_FRAMES, 'holdFrames'),
      approximations: REFERENCE_APPROXIMATIONS,
      last: null,
    },
  }
}
