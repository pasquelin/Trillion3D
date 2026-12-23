/**
 * The sky's read-side door: what the lighting, the frame and the world read of the module whatever it
 * says — the sky light's read side and its layout, the clouds' translucent read and reconstruction
 * layout, the stand-ins, the cube helpers and whether the sky's parts are shown (`skyShown`) —
 * re-exported from the files that declare them, nothing else. No pass of the module is loaded
 * behind it, but its read side is: the renderer's to import, never the core's, which reads the sky
 * through `../world/engine.ts`.
 */

export { cloudFogStandIn } from '../clouds/cloudFogStandIn.ts'
export type { ImageSize, Size } from '../clouds/reconstructLayout.ts'
export {
  CLOUD_FOG_BLOCK,
  cloudFogLayoutEntries,
  cloudFogReadWgsl,
  writeCloudFogBlock,
} from '../clouds/translucentRead.ts'
export type { CloudFogSet } from '../clouds/translucentRead.ts'
export { skyShown } from '../shown.ts'
export { uploadCubeFloats } from '../skyLight/cubeFloatUpload.ts'
export { cubemapPairFit, followMeasured } from '../skyLight/cubemap.ts'
export { takeFloatCube } from '../skyLight/cubePeak.ts'
export { cubeStepsOf, noteCubeStep } from '../skyLight/cubeSteps.ts'
export { SKY_CUBE_WGSL, SKY_SAMPLING_WGSL } from '../skyLight/cubeWgsl.ts'
export {
  BLOCK_STRIDE,
  CAPTURED_CUBE_USAGE,
  CUBE_FACES,
  FILTERED_CUBE_USAGE,
  FILTER_GROUP_SIDE,
  IRRADIANCE_VECTORS,
  SKY_LIGHT_CUBE_FORMAT,
  capturedIrradianceMip,
  groupsOver,
} from '../skyLight/layout.ts'
export { skyLightDiffuseOcclusionWgsl, skyLightOcclusionWgsl } from '../skyLight/occlusionWgsl.ts'
export {
  NO_SKY_LIGHT_OCCLUSION,
  SKY_LIGHT_READ_WORDS,
  skyLightAfterTone,
  skyLightCappedWgsl,
  skyLightDiffuseBindEntries,
  skyLightDiffuseLayoutEntries,
  skyLightDiffuseWgsl,
  skyLightReadBindEntries,
  skyLightReadLayoutEntries,
  skyLightReadWgsl,
  writeSkyLightRead,
} from '../skyLight/read.ts'
export type { SkyLightBindings, SkyLightOcclusionUse, SkyLightReadSet } from '../skyLight/read.ts'
export { skyLightStandIn } from '../skyLight/standIn.ts'
