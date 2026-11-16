// The ambient occlusion's kit: what the tests and fixtures outside its folder read of it beyond its
// door (`./engine.ts`) — its frame's state and passes, its tables, plans and texts, the scene its
// tests draw, and its code loaded as its family loads it. Light: the runtime its tests draw it in,
// which loads the whole fake device, is the device's kit (`./device/kit.fixture.ts`).
export {
  ambientOcclusionMetrics,
  ambientOcclusionSettling,
  encodeAmbientOcclusion,
  occlusions,
} from './frame.ts'
export type { AmbientOcclusion } from './frame.ts'
export { forgettingImages, settlingImages } from './horizon/frame.ts'
export {
  HORIZON_SPATIAL_WGSL,
  HORIZON_TEMPORAL_WGSL,
  HORIZON_UPSAMPLE_WGSL,
} from './horizon/filterWgsl.ts'
export { RAY_TRACED_AO_SETTLING_IMAGES } from './rayTraced/rayTracedAoDenoise.ts'
export { rayTracedAoProgram } from './rayTraced/rayTracedAoWgsl.ts'
export { AO_QUALITY_SHAPES, AO_RANDOM_BASIS, AO_SAMPLE_SETS } from './tables.ts'
export { aoExtentOf, aoPasses, aoTargetExtent, aoTargetRect } from './plan.ts'
export { discMethod } from './discFrame.ts'
export { aoViewBytes } from './view.ts'
export { AO_PARAMS_BYTES } from './layout.ts'
export { HEIGHT, settingsOf, uniformOf, WIDTH } from './scene.fixture.ts'
export { referenceNoiseBytes } from './reference.fixture.ts'
export { aoShaders } from './shaders.fixture.ts'
export { AO_SETUP_WGSL } from './setupWgsl.ts'
export { AO_SMOOTH_WGSL } from './smoothWgsl.ts'

/** The horizon search's parameters' source and the occlusion's frame's, for a test that reads which
 *  clock their noise turns on (`../../lighting/surfaceAtlas/lighting/phase.test.ts`). */
export const HORIZON_PARAMS_SOURCE = new URL('./horizon/params.ts', import.meta.url)
export const AO_FRAME_SOURCE = new URL('./frame.ts', import.meta.url)

/** The occlusion's code, loaded as its family loads it (`session/host/families.ts`): for a test that
 *  serves the family itself (`frame/slots/passSlot.fixture.ts`). */
export const loadOcclusionCode = () => import('./aoCode.ts')
