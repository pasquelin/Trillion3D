/** THE MESHES' STAGE'S GROUPS, the words and layouts every stage that traces the meshes' fields
 *  binds (the view probes', the reflections'): the fields and the grid, and the list of its rays. */
import {
  computeBufferEntry,
  computeUniformEntry,
  withoutBindings,
} from '../../../gpu/core/computeBindings.ts'
import { MESH_FIELD_BOUNDS, sceneLayoutEntries } from '../../distanceField/sceneBindings.ts'
import { MESH_TRACE_BINDING } from './traceWgsl.ts'
import { MESH_GRID_PARAMS_BYTES } from './layout.ts'

/** The group the meshes' stage binds what it reads of the meshes' fields in: the fields' bindings but their bounds, then the grid's uniform and its cells and lists (`MESH_TRACE_BINDING`). The scene stage's group is 0, the reflection group 1. */
export const TRACE_MESH_GROUP = 2

/** The layout of the meshes' stage's group 2. */
export const traceMeshEntries = () => [
  ...withoutBindings(sceneLayoutEntries(0), [MESH_FIELD_BOUNDS]),
  computeUniformEntry(MESH_TRACE_BINDING.params, { minBindingSize: MESH_GRID_PARAMS_BYTES }),
  computeBufferEntry(MESH_TRACE_BINDING.grid, 'read-only-storage'),
]

/** The layout of the group 2 of the opaque surfaces' first compaction: the grid's uniform alone, the meshes' fields and the grid's lists it does not read left out. The panes' reads both and binds the trace's group (`traceMeshEntries`). */
export const traceMeshParamsEntries = () => [
  computeUniformEntry(MESH_TRACE_BINDING.params, { minBindingSize: MESH_GRID_PARAMS_BYTES }),
]

/** The group the meshes' stage binds the list of the rays it traces in, at binding 0: the first compaction fills it (`compactMeshRays`) and the trace reads it, each through a group of its own. */
export const TRACE_MESH_LIST = 3

/** The layout of the group of the list of the rays the meshes' stage traces: written by the compaction (`write`), read by the trace. */
export const traceMeshListEntries = (write: boolean) => [
  computeBufferEntry(0, write ? 'storage' : 'read-only-storage'),
]
