// The sampled lighting's kit: what the tests and fixtures outside its folder read of it beyond its
// door (`./engine.ts`) — the WGSL texts of its passes, which the engine's shader table compiles
// (`gpu/core/engineShaders.manyLights.fixture.ts`) and the lights' tests read —, and its code as its
// family loads it. Light: no fixture of the fake device.
export { clearResolvedWgsl } from './clearResolvedWgsl.ts'
export { SAMPLED_CLOSURE_WGSL } from './closurePickWgsl.ts'
export { compactArgsWgsl, compactWgsl } from './compactWgsl.ts'
export { HEATMAP_WGSL, costWgsl } from './debug/complexity/costWgsl.ts'
export { replayWgsl } from './debug/complexity/replayWgsl.ts'
export { castersHairWgsl } from './debug/casters/castersHairWgsl.ts'
export { castersWgsl } from './debug/casters/castersWgsl.ts'
export { TILE_OVERLAY_WGSL } from './debug/tileOverlay.ts'
export { VISUALIZE_WGSL } from './debug/visualizeWgsl.ts'
export { frontLightWgsl } from './frontLightWgsl.ts'
export { frontTileArgsWgsl, frontTileListWgsl } from './frontTilesWgsl.ts'
export { hairSurfaceTraceWgsl } from './hairSurfaceTraceWgsl.ts'
export { hairMaskWgsl, hairSampleWgsl } from './hairWgsl.ts'
export { filterHashWgsl, hashWgsl } from './hashWgsl.ts'
export { powerDeltaWgsl } from './powerDeltaWgsl.ts'
export { clearSamplesWgsl, samplingWgsl } from './samplingWgsl.ts'
export { screenTraceWgsl } from './screenTraceWgsl.ts'
export { shadingWgsl } from './shadingWgsl.ts'
export { softwareTraceWgsl } from './softwareTraceWgsl.ts'
export { spatialWgsl } from './spatialWgsl.ts'
export { temporalWgsl } from './temporalWgsl.ts'
export { tileArgsWgsl, tileBitmaskWgsl, tileListsWgsl } from './tileWgsl.ts'
export { volumeHashText, volumeSampleText, volumeTraceText } from './volumeText.ts'
export {
  volumeCompactArgsText,
  volumeCompactResetText,
  volumeCompactText,
} from './volumeTraceWgsl.ts'
export { pagedShadowTraceSamplesWgsl } from './pagedShadowTraceWgsl.ts'

/** The sampled lighting's code, loaded as its family loads it (`session/host/families.ts`): for a
 *  test that serves the family itself (`frame/slots/passSlot.fixture.ts`, `servedFamily`). */
export const loadSampledLightsCode = () => import('./sampledLightsCode.ts')
