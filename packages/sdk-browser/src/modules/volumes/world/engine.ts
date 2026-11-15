/**
 * The heterogeneous volumes' light door to the core: the world's gate on its volumes
 * (`VolumesGate`), which every session it opens reads, and the life the module's hooks start and
 * stop. Its files are the module's word alone, no pass, program nor file read: the volumes' code
 * loads behind the code families (`check:module-borders`), the renderer reads the rest through
 * `../engine.ts`, a session's reader of their file through `../file/engine.ts`.
 */
export { createVolumesGate, type VolumesGate } from './gate.ts'
export { createVolumesLife } from './volumesLife.ts'
