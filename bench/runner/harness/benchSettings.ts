// Validated, resolved campaign settings, split out of `harness/options.ts` to keep it under the file
// line budget.

import type { TemporalAntialiasingLevel } from '../../../packages/sdk-core/src/contracts/compilerAbi.ts'

/** Pools set in session after warmup; a texture pool either in bytes or as a fraction of the
 *  texture bytes the settled pose holds resident (`harness/poolFill.ts`). */
export type LivePools = {
  geometryPoolBytes?: number | null
  texturePoolBytes?: number | null
  textureResidentFraction?: number
}

/** Every field a series or a report reads. */
export interface BenchSettings {
  engine: string
  frames: number
  warmup: number
  pixelErrors: number[]
  maxPages: number | null
  geometryPoolBytes: number | null
  texturePoolBytes: number | null
  livePools: LivePools | null
  width: number
  height: number
  dpr: number
  port: number
  trace: boolean
  textureUploadMs: number | null
  /** The WebGPU engine's temporal antialiasing level (`--antialiasing`); none asked without it. */
  temporalAntialiasing: TemporalAntialiasingLevel | undefined
  visible: boolean
  bounce: boolean
  lights: number
  lightShadows: boolean
  lightIntensity: number
  lightRangeFactor: number
  movingLight: boolean
  importedLights: boolean
  translucentShadows: boolean
  sun: boolean
  movingNode: string | null
  movingNodeRadius: number
  movingCamera: boolean
  gazeNetwork: boolean
  instances: number
  isolation: boolean
}
