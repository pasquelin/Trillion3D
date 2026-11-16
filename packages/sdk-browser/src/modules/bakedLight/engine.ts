/**
 * The baked light's door to the renderer: the lightmap a lit image reads, made at the first image
 * that asks it and kept for the session (`volumetricLightmapOf`), which the lighting's gather, the
 * capsule shadows, the fog's static term and the strands' static light share, the session's close
 * (`disposeVolumetricLightmap`), the debug view of its samples (`encodeVolumetricLightmapVisualize`,
 * `disposeVolumetricLightmapVisualize`), the session's following of the module's word
 * (`followBakedLight`), and the types of what a frame holds of it. The lightmap
 * draws no pass of its own beside the lighting's: its code rides with the renderer. A session reads
 * the cache's file through `file/engine.ts`; the read side every program that reads the lightmap
 * binds or carries — the sampling's text, the textures' layout and bindings, the view block —
 * stays the lighting's (`lighting/volumetricLightmap/`).
 */
export {
  disposeVolumetricLightmap,
  followBakedLight,
  volumetricLightmapOf,
  type VolumetricLightmapFrameState,
} from './frame.ts'
export type { VolumetricLightmapGpu } from './gpu.ts'
export {
  disposeVolumetricLightmapVisualize,
  encodeVolumetricLightmapVisualize,
} from './visualize.ts'
