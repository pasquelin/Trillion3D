/**
 * The baked light's door to the surfaces' lighting (`frame/render/surfaceLighting.ts`), which alone
 * draws it: the debug view of the lightmap's samples (`encodeVolumetricLightmapVisualize`), drawn
 * into the surfaces before the lighting. Apart from the module's door to the renderer
 * (`../engine.ts`): the draw reads the temporal pass's matrix (`post/taa/frame.ts`), which reaches
 * the lit passes, and those read the lightmap through that door, so the draw behind it would close a
 * ring. Its release is that door's (`disposeVolumetricLightmapVisualize`). The view's files stand
 * at the module's root.
 */
export { encodeVolumetricLightmapVisualize } from '../visualize.ts'
