import type { HairScene } from './scene.ts'

/** What the strands are on the runtime (`WebgpuPagesRuntime.hair`, `./frame.ts`): the scene made of
 *  their file, the read in flight or done, started once, and whether it failed (said once, never
 *  asked again). A file of types alone, so the module's door names it without reaching the frame's
 *  code, which reaches the renderer's passes that read that door. */
export interface HairFrameState {
  scene?: HairScene
  reading?: Promise<void>
  failed: boolean
  /** The visibility's failure said to the runtime's diagnostics, made once with the state (`encodeHairStrands`). */
  visibilityFail?: (error: unknown) => void
}
