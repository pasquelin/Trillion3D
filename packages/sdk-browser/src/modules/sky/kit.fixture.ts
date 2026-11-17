/**
 * The sky's kit: what the tests, the fixtures and the benches read of the module's files beyond its
 * doors — the frame steps, the captures and their schedule, the programs' sources and the sessions
 * the landing's tests draw — re-exported from the files that declare them. Named as a fixture, no bundle and no production gate reads it.
 */

export { BACKDROP_CODE } from './backdrop/backdropWgsl.ts'
export {
  buildBackdropPicture,
  makeBackdropPicture,
  releaseBackdropPicture,
} from './backdrop/picture.ts'
export { cloudSetupOf } from './clouds/cloudModes.ts'
export { composeProgram } from './clouds/composeWgsl.ts'
export { depthRangeProgram } from './clouds/depthRangeWgsl.ts'
export { emptySpaceProgram } from './clouds/emptySpaceWgsl.ts'
export { encodeCloudShadow, setCloudShadowSource } from './clouds/encodeShadowMaps.ts'
export { cloudsMoved } from './clouds/encodeViewClouds.ts'
export { LIGHTNING_CODE } from './clouds/lightningWgsl.ts'
export { MASK_CODE } from './clouds/maskWgsl.ts'
export { materialEntries } from './clouds/materialEntries.fixture.ts'
export { cloudMaterialLayoutEntries } from './clouds/materialWgsl.ts'
export { MIP_CODE } from './clouds/mipsWgsl.ts'
export { PROFILE_CODE } from './clouds/profileWgsl.ts'
export { reconstructProgram } from './clouds/reconstructWgsl.ts'
export { CLOUD_SHADOW_DEBUG_WGSL } from './clouds/shadowDebugWgsl.ts'
export {
  CLOUD_SHADOW_FILTER_PROGRAM,
  CLOUD_SHADOW_TEMPORAL_PROGRAM,
  CLOUD_SHADOW_TRACE_PROGRAM,
} from './clouds/shadowWgsl.ts'
export { SKY_OCCLUSION_FILTER_PROGRAM } from './clouds/skyOcclusionWgsl.ts'
export { captureCloudKey } from './clouds/traceExtraLayout.ts'
export { cloudHazeProgram } from './clouds/traceHazeProgram.ts'
export { cloudTraceProgram } from './clouds/traceWgsl.ts'
export type { CloudShown } from './clouds/viewTargets.ts'
export { writeAirlessFrame } from './frame/airlessFrame.ts'
export { captureCloudsOf } from './frame/captureCloudsState.ts'
export { applySkyToRuntime, followSkyModule, skyStateOf } from './frame/encodeCloudsSky.ts'
export { renderSkyMeshes, skyMeshesOf } from './frame/encodeSkyMeshes.ts'
export { drawSkySurfaces } from './frame/encodeSkyMeshFace.ts'
export { followSkyBackdrop, releaseSkyBackdrop, skyBackdropPending } from './frame/skyBackdrop.ts'
export { followSkyCubemaps, releaseSkyCubemaps } from './frame/skyCubemaps.ts'
export type { SkyCubemaps } from './frame/skyCubemaps.ts'
export { cloudShadowSourceOf } from './frame/skyModuleSources.ts'
export { landSky } from './shown.ts'
export { programsHeld, skySession, start, untilShown } from './skyLanding.fixture.ts'
export { capturedClouds } from './skyLight/captureClouds.ts'
export type { SkyLightBackdrop, SkyLightInputs } from './skyLight/captureInputs.ts'
export type { SceneCaptureHost } from './skyLight/captureScene.ts'
export { lookAtScene, newSceneCaptureState } from './skyLight/captureSceneSchedule.ts'
export { COPY_CODE } from './skyLight/copyWgsl.ts'
export { CUBE_HALF_ENTRY, cubeHalfShader } from './skyLight/cubeHalfWgsl.ts'
export { cubemapKey } from './skyLight/cubemapKey.ts'
export { cubePeak } from './skyLight/cubePeak.ts'
export { cubePeakKernel } from './skyLight/cubePeak.fixture.ts'
export { cubeDownsampleMaxShader, cubeMaxLuminanceShader } from './skyLight/cubePeakWgsl.ts'
export { SCENE_CUBE_TURN } from './skyLight/cubeTurn.ts'
export { encodeSkyCapture } from './skyLight/encodeCapture.ts'
export {
  BACKDROP_FACE_CODE,
  COMPOSE_FACE_CODE,
  fogFaceProgram,
  skyFaceProgram,
} from './skyLight/faceWgsl.ts'
export { FILTER_CODE } from './skyLight/filterWgsl.ts'
export { IRRADIANCE_CODE } from './skyLight/irradianceWgsl.ts'
export { HARMONICS_SET_VECTORS, HARMONICS_SETS } from './skyLight/layout.ts'
export {
  advanceCapture,
  cubesAwaited,
  newCaptureState,
  oweCubes,
  type CubeBarrier,
} from './skyLight/schedule.ts'
export { SKY_MESH_CODE } from './skyLight/skyMeshWgsl.ts'
export type { SkyLightTargets } from './skyLight/targets.ts'
export {
  SKY_RAYS_SIDE,
  skyCompositeProgram,
  skyRaysProgram,
  skyTraceProgram,
} from './skyLightTraced/skyLightTracedWgsl.ts'
