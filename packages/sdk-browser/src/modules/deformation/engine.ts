/**
 * The deformation's door to the renderer: what a session's preparation and the placements' growth
 * call of it — the code and the compute a session asks (`deformationAhead`, `prepareDeformation*`),
 * whether roots deform (`deformsAny`), the sources a session gains (`prepareDeformationGrowth`,
 * `joinDeformation`, `rebindDeformedWorlds`, `placeDeformation`) —, the session following a turn of
 * the module (`followDeformationGate`), the words a row and a blended span name a placement's
 * results by (`deformOutputWord`, `deformCountWord`, `writeSpanDeformation`), the poses the scene trace
 * reads of the deformed placements (`tracedPoseSource`), and the types of
 * what a session holds of it. The stage's code loads behind the code families
 * (`deformationCode.ts`, read here as a type alone); the core reads the pass labels alone, through
 * `labels/engine.ts`, and the physics the soft source through `soft/engine.ts`, so that neither
 * reaches the files behind this door (`check:module-borders`).
 */
export {
  deformationAhead,
  prepareDeformationCompute,
  prepareDeformationGeometry,
} from './prepare.ts'
export {
  followDeformationGate,
  joinDeformation,
  placeDeformation,
  prepareDeformationGrowth,
  rebindDeformedWorlds,
} from './growth.ts'
export { deformsAny, type SessionDeformation } from './session.ts'
export { tracedPoseSource } from './tracedPoses.ts'
export { deformCountWord, deformOutputWord, writeSpanDeformation } from './outputs.ts'
export { WAVE_FLOATS } from './layout.ts'
export type { DeformationCompute } from './compute.ts'
export type { DeformedEntries } from './blendedRows.ts'
export type { PooledTable, pooledDeformationRows } from './pooledRows.ts'
export type * as DeformationCode from './deformationCode.ts'
