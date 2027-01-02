import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import {
  LEAST_HOLD_FRAMES,
  REFERENCE_DEFAULTS,
} from '../../../../sdk-core/src/contracts/referenceDefaults.ts'
import type { MeasuredWorldOptions } from '../../session/options.ts'
import { REFERENCE_APPROXIMATIONS } from './referenceApproximations.ts'

/**
 * THE ENGINE'S REFERENCE MODE (#1281, #1553): the image a rendering technique is held to
 * (CONTRIBUTING.md, "Image and fidelity", class 2), drawn by the engine itself with every
 * approximation it names switched off:
 * - `renderScale`: the frame drawn at the display, 1, never reconstructed from fewer pixels;
 * - `temporalReuse`: no temporal antialiasing, no history of the image itself: the samples are
 *   averaged by the capture, never blended by a temporal resolve;
 * - `shadowResolution`: shadows at the level they ask, from the full page pool; a pool the GPU
 *   budget shrank, or a full one whose fill raised the maps' resolution bias
 *   (`shadowResolutionBias` above 0), refuses the capture by name, never passes for the reference;
 * - `supersampling`: `factor²` samples a pixel, each a whole frame of the main view drawn with a
 *   sub-pixel jitter of its render matrices (the Hammersley set, `referenceSamples.ts`), its light
 *   summed before the display, which is drawn once, on the mean (`referenceMean.ts`);
 * - `wallClock`: the clock the image reads is the world's, which stands while the capture draws.
 * The lighting's histories (bounced light, reflections, filtered shadows) and the exposure are the
 * view's own, converged before the first sample and kept through them; each sample is a new image of
 * the still view, its noise one image on; the effect chain is drawn. What fades in on the image's own
 * clock — a mesh that arrives, the light shapes — is whole at once in every image of the session
 * (`EngineContext.reference`): that clock stands while a capture draws, and would hold the fade. No
 * loading mist stands in them either. The capture is of a held view,
 * refused while it does not hold.
 */

/** What a page asks of the reference mode: `true` for the defaults. */
export type ReferenceOptions =
  | boolean
  | {
      /** Samples per pixel and axis, a power of two: the image is the mean of `factor²` frames.
       *  @defaultValue 8 */
      factor?: number
      /** The most frames a capture draws waiting for the view to hold, two at least: it holds once two
       *  running say so. @defaultValue 600 */
      holdFrames?: number
      /** The most seconds a capture waits for the view to hold. @defaultValue 60 */
      holdSeconds?: number
      /** The most seconds a capture's samples take once the view holds. @defaultValue 600 */
      samplesSeconds?: number
    }

/** What the reference mode of an open session draws: the samples a pixel gets, the bounds of a hold,
 *  every approximation it names, and what the last capture drew. Read only: what the mode draws is
 *  decided when the session opens. */
export interface ExactMode {
  /** Samples per pixel and axis. */
  readonly factor: number
  /** Samples per pixel, `factor²`. */
  readonly samples: number
  /** The most frames a capture waits for the view to hold its image. */
  readonly holdFrames: number
  /** The most seconds it waits so. */
  readonly holdSeconds: number
  /** The most seconds its samples take once the view holds. */
  readonly samplesSeconds: number
  /** The approximations the mode switches off, by name: `renderScale`, `temporalReuse`,
   *  `shadowResolution`, `supersampling` and `wallClock`. */
  readonly approximations: typeof REFERENCE_APPROXIMATIONS
  /** What the last capture drew — the frames and seconds its hold took before the samples, and
   *  the image's size —; null before the first. Written out here, a public signature naming no
   *  type the SDK keeps to itself. */
  readonly last: {
    readonly holdFrames: number
    readonly holdSeconds: number
    readonly width: number
    readonly height: number
  } | null
}

/** A mode and what its captures record into it. */
export interface ExactModeKeep {
  readonly mode: ExactMode
  /** Records what a capture drew (`ExactMode.last`). */
  keep(record: NonNullable<ExactMode['last']>): void
}

/** A whole number from `least` up (a power of two when `twos`), the default where none is asked; any
 *  other is refused by name. */
function count(
  asked: number | undefined,
  fallback: number,
  name: string,
  { least = 1, twos = false } = {},
) {
  if (asked === undefined) return fallback
  if (!Number.isInteger(asked) || asked < least || (twos && (asked & (asked - 1)) !== 0))
    throw new EngineError(
      'INVALID_REFERENCE',
      `The reference's ${name} is a whole number from ${least} up${twos ? ', a power of two' : ''}`,
    )
  return asked
}

/** A number of seconds above 0, the default where none is asked; any other is refused by name. */
function seconds(asked: number | undefined, fallback: number, name: string) {
  if (asked === undefined) return fallback
  if (!(asked > 0) || !Number.isFinite(asked))
    throw new EngineError('INVALID_REFERENCE', `The reference's ${name} is a number above 0`)
  return asked
}

/** The mode `asked` describes, read only, and the keep its captures record by. */
function createExactMode(asked: Exclude<ReferenceOptions, false>): ExactModeKeep {
  const given = typeof asked === 'object' ? asked : {}
  const factor = count(given.factor, REFERENCE_DEFAULTS.factor, 'factor', { twos: true })
  let last: ExactMode['last'] = null
  const mode: ExactMode = Object.freeze({
    factor,
    samples: factor * factor,
    holdFrames: count(given.holdFrames, REFERENCE_DEFAULTS.holdFrames, 'holdFrames', {
      least: LEAST_HOLD_FRAMES,
    }),
    holdSeconds: seconds(given.holdSeconds, REFERENCE_DEFAULTS.holdSeconds, 'holdSeconds'),
    samplesSeconds: seconds(
      given.samplesSeconds,
      REFERENCE_DEFAULTS.samplesSeconds,
      'samplesSeconds',
    ),
    approximations: REFERENCE_APPROXIMATIONS,
    get last() {
      return last
    },
  })
  return { mode, keep: (record) => void (last = Object.freeze({ ...record })) }
}

/** The options a session opens on: `options` itself outside reference mode; in it, every named
 *  approximation off. The reference is drawn at the display, so the canvas keeps its size and the
 *  session may be interactive: the capture holds the loop while it draws. */
export function referenceOptions(options: MeasuredWorldOptions): {
  options: MeasuredWorldOptions
  reference: ExactModeKeep | null
} {
  const asked = options.reference
  if (!asked) return { options, reference: null }
  return {
    options: { ...options, renderScale: 1, temporalAntialiasing: false },
    reference: createExactMode(asked),
  }
}
