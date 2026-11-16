// The fog's kit: what the tests and fixtures outside its folder read of it beyond its door
// (`./engine.ts`) — the volume's programs, resources, GPU work and voxelisation, its static term's
// light, the local volumes' plan and programs, the sun's light pattern's text and what the volume
// reads of it —, and its code loaded as its family loads it. Production files alone: no fixture of
// a device.
export {
  FOG_PROGRAMS,
  fogGraphProgram,
  fogProgramsFor,
  fogProgramsWithoutLocal,
  fogTracedProgram,
} from './programs.ts'
export { createFogVolumeResources } from './resources.ts'
export { createFogVolumeGpu } from './gpu.ts'
export type { FogVolumeInputs } from './gpu.ts'
export { layoutEntries } from './layoutEntries.ts'
export { createGraphValues, voxelGraphSet } from './voxelGraph.ts'
export { FOG_VOXEL_FRAME, FOG_VOXEL_OBJECT, writeVoxelObjects } from './voxelLayout.ts'
export { createVoxelBuffers } from './voxelGpu.ts'
export { newFogStaticLight, setFogStaticLight } from './staticLight.ts'
export {
  LOCAL_CULL_PROGRAM,
  LOCAL_CULL_PYRAMID_PROGRAM,
  LOCAL_SKY_PROGRAM,
} from './localPrograms.ts'
export { planFogSphere } from './localPlan.ts'
export type { FogSpherePlanSettings, FogSphereView } from './localPlan.ts'
export { sunFogResources, sunFogWaiting } from './sunFunction/frame.ts'
export { sunFogRenderWgsl } from './sunFunction/renderWgsl.ts'

/** The fog's code, loaded as its family loads it (`session/host/families.ts`): for a test that
 *  serves the family itself (`frame/slots/passSlot.fixture.ts`, `servedFamily`). */
export const loadFogCode = () => import('./fogCode.ts')
