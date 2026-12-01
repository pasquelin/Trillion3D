// What the tests of the page's run-time fields make (`fieldCache.test.ts`, `fieldCacheShare.test.ts`): trees of the same triangles
// made anew, as each world's cut makes them, and sessions whose builds are counted.
import assert from 'node:assert/strict'
import { WORLD_FIELD_RULES } from '../../../../../sdk-core/src/contracts/worldFieldOptions.ts'
import { resolveSettings } from '../../../../../sdk-core/src/contracts/settingRules.ts'
import type { MeshField } from '../../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import type { VoxelKernel } from '../../../../../sdk-core/src/lighting/distanceFieldGpu.ts'
import type { RayTracingTree } from '../../../../../sdk-core/src/lighting/rayTracingTree.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { sha256Hex } from '../../../geometry/streaming/sha256Hex.ts'
import type { TrackedRoot } from '../objectTable.ts'
import type { FieldBuildRecord } from './buildClock.ts'
import type { FieldCache } from './fieldCache.ts'
import type { RuntimeFieldTasks } from './fieldLine.ts'
import { createRuntimeFields } from './runtimeFields.ts'
import { dropping, tasksIn, treeOf } from './runtimeFields.fixture.ts'

/** The tree of the tetrahedron of `size` metres made anew, with its triangles' digest, as a world's cut makes it
 *  (`geometry/work/task.ts`). */
export const digested = async (size: number): Promise<RayTracingTree> => {
  const tree = treeOf(size)
  return { ...tree, digest: await sha256Hex(tree.triangles as Uint32Array<ArrayBuffer>) }
}

/** A session's fields reading `cache`, measured by `measure`, its builds counted (`asked`: plans, measures and assemblies) and their records kept. */
export function session(cache: FieldCache, measure: VoxelKernel = dropping) {
  const asked: string[] = []
  const records: FieldBuildRecord[] = []
  let built = 0
  const tasks = tasksIn()
  const counted: RuntimeFieldTasks = {
    plan: (...args) => (asked.push('plan'), tasks.plan(...args)),
    finish: (...args) => (asked.push('finish'), tasks.finish(...args)),
  }
  const kernel: VoxelKernel = (job, land) => (asked.push('measure'), measure(job, land))
  const fields = createRuntimeFields(
    () => kernel,
    counted,
    assert.ifError,
    () => void built++,
    (record) => records.push(record),
    undefined,
    cache,
  )
  return { fields, asked, records, built: () => built }
}

/** The session `fields` holds, its first image at the camera, about the placements `roots`. */
export const runtimeOf = (fields: ReturnType<typeof session>['fields'], roots: TrackedRoot[]) =>
  ({
    runtimeFields: { fields },
    layout: { selectionRoots: roots },
    distanceFields: { settings: resolveSettings(WORLD_FIELD_RULES, {}) },
    run: { initialLoad: true, gate: { cam: { eye: new Float64Array(3) } } },
  }) as unknown as WebgpuPagesRuntime

/** `field` without its number: the bytes a build gives. */
export const bytesOf = ({ mesh: _, ...rest }: MeshField) => rest
