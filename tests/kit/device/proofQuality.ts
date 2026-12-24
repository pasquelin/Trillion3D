// The quality the GPU proofs' worlds open at. Under `'auto'`, the default, a world opens at
// `balanced` while the hardware benchmark measures beside its frames, and the answer is kept for the
// adapter (`../../../packages/sdk-browser/src/session/world/qualityHardware.ts`): every world opened
// after it in the process draws the measured levels — `smooth`, no shadow at all, or `fine`, another
// pool and other reflections —, measured beside the first world's compiles on a machine the other
// proofs load. Two worlds of one scene then draw two images, and a proof's expectation meets
// another level than the one it was written at. Named, the level is the one a world draws before any
// answer, the same in every world of every run.
import type { WorldOptions } from '../../../packages/sdk-browser/src/session/world/options.ts'

export const PROOF_QUALITY: NonNullable<WorldOptions['quality']> = { preset: 'balanced' }

/** The top level, the settings' defaults: the proofs of the view probes, whose gather `balanced`
 *  replaces by the diffuse grid, and of the reference capture they were written with. */
export const TOP_QUALITY: NonNullable<WorldOptions['quality']> = { preset: 'max' }
