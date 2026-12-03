/**
 * The baked light's door to the renderer: the lightmap a lit image reads, made at the first image
 * that asks it and kept for the session (`bakedLightVolumeOf`), which the lighting's gather, the
 * body shadows, the fog's static term and the strands' static light share, the session's close
 * (`disposeBakedLightVolume`), the release of the debug view of its samples
 * (`disposeBakedLightVolumeVisualize`; its draw has a door of its own, `samples/engine.ts`), the
 * session's following of the module's word
 * (`followBakedLight`), and the types of what a frame holds of it. The lightmap
 * draws no pass of its own beside the lighting's: its code rides with the renderer. A session reads
 * the cache's file through `file/engine.ts`; the read side every program that reads the lightmap
 * binds or carries — the sampling's text, the textures' layout and bindings, the view block —
 * stays the lighting's (`lighting/bakedLightVolume/`).
 */
export {
  disposeBakedLightVolume,
  followBakedLight,
  bakedLightVolumeOf,
  type BakedLightVolumeFrameState,
} from './frame.ts'
export type { BakedLightVolumeGpu } from './gpu.ts'
export { disposeBakedLightVolumeVisualize } from './visualizeState.ts'
