import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import type { ViewTile } from '../../camera/engineCamera.ts'
import type { ReferenceMode } from './referenceMode.ts'
import { createLinearMean, sampleOffsets, sampleTile } from './referenceSamples.ts'

/** What a reference capture reads of a frame. */
export type ReferenceMetrics = Pick<
  FrameMetrics,
  'frameHeld' | 'frameVerdict' | 'shadowResolutionBias' | 'renderWidth' | 'renderHeight'
>

/** The size a frame was drawn at, 0 × 0 while it drew no image. */
const sizeOf = (metrics: ReferenceMetrics) => [metrics.renderWidth ?? 0, metrics.renderHeight ?? 0]

/** What a reference capture reaches the session by: its frames, its image, its pose window. */
export interface ReferenceInputs {
  /** Draws a frame of the main view; its metrics are `metrics()`'s. */
  render(): unknown
  /** The metrics of the frame drawn last. */
  metrics(): ReferenceMetrics
  /** The image shown, bottom row first, at the canvas's size. */
  read(): Promise<Uint8Array>
  /** Lets the work a frame left in flight land: pages, shadows, compiles. */
  settle(): Promise<void>
  /** Sets the projection window the main view draws, none for the view whole. */
  setTile(tile: ViewTile | null): void
  /** Puts the render scale and the temporal antialiasing back to the mode's. */
  fix(): void
}

/** Refuses a frame whose shadows draw coarser than they ask because of their page pool
 *  (`shadowResolutionBias` above 0, `vsmStats.ts`): a pool the GPU budget shrank, or a full one
 *  whose fill raised the maps' resolution bias. Such an image never passes for the reference.
 *  Null — no shadow map ran — and 0 pass. */
function assertFullShadowPool(bias: number | null | undefined) {
  if (bias)
    throw new EngineError(
      'REFERENCE_SHADOWS_REDUCED',
      'The shadows draw coarser than asked, their page pool short: no reference is drawn',
      { shadowResolutionBias: bias },
    )
}

/** Draws the main view until it holds its image, as a view the page leaves alone does: its
 *  lighting histories converged, its noise through a cycle. Returns the frames drawn. */
async function holdView(mode: ReferenceMode, inputs: ReferenceInputs) {
  for (let frames = 1; ; frames++) {
    inputs.render()
    const metrics = inputs.metrics()
    assertFullShadowPool(metrics.shadowResolutionBias)
    if (metrics.frameHeld && metrics.frameVerdict === 'still') return frames
    if (frames >= mode.holdFrames)
      throw new EngineError(
        'REFERENCE_NOT_HELD',
        `The view did not hold its image within ${mode.holdFrames} frames: no reference is drawn`,
        { frames, verdict: metrics.frameVerdict ?? null },
      )
    await inputs.settle()
  }
}

/** The canvas changed size while the reference was drawn: its samples are of two images. */
const resized = (details: Record<string, number>) =>
  new EngineError(
    'REFERENCE_CANVAS_RESIZED',
    'The canvas changed size while the reference was drawn: no reference is drawn',
    details,
  )

/**
 * The reference image, drawn as whole frames of the main view (`referenceMode.ts`): the view held
 * on its converged image, then `mode.samples` frames, each its projection shifted to one cell of a
 * grid over the pixel (`sampleOffsets`), read back and accumulated in linear light. The lighting's
 * histories are not reset between samples and the exposure is the view's one; the world's time
 * stands, as no step of it is taken. Refused by name while the view does not hold, while the shadows
 * draw coarser than they ask, and when the canvas changes size. Records what it drew in `mode.last`.
 */
export function referenceCapture(mode: ReferenceMode, inputs: ReferenceInputs) {
  return async () => {
    inputs.fix()
    const holdFrames = await holdView(mode, inputs)
    const [width, height] = sizeOf(inputs.metrics())
    const mean = createLinearMean(width * height)
    try {
      for (const offset of sampleOffsets(mode.factor)) {
        inputs.setTile(sampleTile(offset, width, height))
        inputs.render()
        const metrics = inputs.metrics()
        assertFullShadowPool(metrics.shadowResolutionBias)
        const [sampleWidth, sampleHeight] = sizeOf(metrics)
        if (sampleWidth !== width || sampleHeight !== height)
          throw resized({ width: sampleWidth, height: sampleHeight })
        const rgba = await inputs.read()
        if (rgba.length !== width * height * 4) throw resized({ bytes: rgba.length })
        mean.add(rgba)
      }
    } finally {
      inputs.setTile(null)
    }
    mode.last = { holdFrames, samples: mode.samples }
    return mean.result()
  }
}
