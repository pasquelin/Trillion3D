import { measureField } from '../../../../../sdk-core/src/lighting/distanceFieldBuild.ts'
import type { MeshDistanceField } from '../../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import type {
  Measured,
  PreparedField,
  VoxelKernel,
} from '../../../../../sdk-core/src/lighting/distanceFieldGpu.ts'
import {
  treeTriangles,
  type RayTracingTree,
} from '../../../../../sdk-core/src/lighting/rayTracingTree.ts'
import type { TrackedRoot } from '../objectTable.ts'
import { ABANDONED } from '../../../../../sdk-core/src/runtime/abandoned.ts'
import type { FieldTaskRun } from '../../../geometry/work/workCode.ts'
import { countedKernel, lap, newBuildClock, type FieldBuildRecord } from './buildClock.ts'
import { cpuTakes, measureOnCpu } from './cpuMeasure.ts'
import {
  close,
  ENDED,
  finished,
  inWorkers,
  numberOf,
  ready,
  type Build,
  type Fields,
  type RuntimeFieldTasks,
} from './fieldLine.ts'
import type { KernelProgram } from './voxelKernel.ts'
import type { KernelLine } from './voxelLine.ts'

/**
 * THE DISTANCE FIELDS OF THE MESHES A WORLD CUT AT RUN TIME (`runtimeMeshDistanceFields`): a mesh no compiler saw has no field, so one is built
 * where the mesh is made, by the compiler's own program on the page's device. The triangles are those of the tree rays walk over the mesh
 * (`Primitive.rayTracing`), which every placement of the primitive shares and which is made only for a mesh that does not deform: a mesh that
 * does, or that has no tree, gets none. The build is cut in three where the work is: the CPU's first half (the scene, the grid, the bricks to
 * measure) and last (the voxels in doubt measured again, the field assembled) run in the page's workers (`tasks`), the voxels between them on
 * the device (`measureField`), so the page's frames never wait on a tree. A field is built once for each tree. The device sends one build
 * at a time, in the order they were asked — the next one's chunks going once every voxel of the last one is sent, while its last chunks land
 * (`KernelLine`) —, and the workers' halves run beside it: the build behind plans while the one ahead measures — one plan ahead, so a world
 * of a thousand meshes holds two plans, not a thousand —, and a build is assembled while the one behind measures. Where each build waited
 * for the one ahead to end, every build's two trips to the workers stood one after the other, the device idle through them.
 * While the kernel's program is not ready the device waits for nothing: the workers measure builds whole meanwhile, as many as they have
 * room for, and the device races them once it is (`cpuMeasure.ts`). Each build's parts are timed and told once it ends (`FieldBuildRecord`).
 * A placement asks (`fieldOf`) and gets none until its field is built, when `version` moves and the scene reads its roots again. A build that
 * fails is said (`failed`) and not tried again.
 */
export interface RuntimeFields {
  /** The field built for the primitive `root` places, none while it is being built or when it gets none; starts the build the first time. */
  fieldOf(root: TrackedRoot): MeshDistanceField | undefined
  /** A number that moves each time a build ends. */
  readonly version: number
  /** Whether a build is queued or under way: a view is drawn till none is (`fieldsBuilding`, `../../../frame/loop/unsettled.ts`). */
  readonly building: boolean
  /** Held once no half of a build is in a worker and the build the device measures waits for an image's turn — `waiting`, held at once
   *  while it does, else told by its next ask (`VoxelPace.turn`) —, or every build queued so far ended: built, failed or let go. */
  settled(waiting: () => Promise<void>): Promise<void>
  /** Stops the build in flight and the ones queued. */
  dispose(): void
}

/** The plan of `build`, asked of the workers the first time — at once: a barrier that follows finds it in flight —, timed on its clock;
 *  none once the fields are let go. */
function planOf(fields: Fields, build: Build) {
  if (build.plan) return build.plan
  if (fields.abort.signal.aborted) return (build.plan = Promise.resolve(undefined))
  const { clock } = build
  const asked = (async () => {
    build.positions = treeTriangles(build.tree).positions
    clock.record.triangles = build.positions.length / 9
    clock.record.queued = fields.tasks.waiting?.() ?? NaN
    const run: FieldTaskRun = {}
    lap(clock)
    const prepared = await fields.tasks.plan(build.positions, build.doubleSided, run)
    clock.record.planMs = lap(clock)
    clock.record.planTaskMs = run.taskMs ?? NaN
    clock.record.voxels = prepared ? prepared.points.length / 4 : 0
    return prepared
  })()
  return (build.plan = inWorkers(fields, asked))
}

/** `build`, measured, assembled in the workers, beside the builds behind it on the device; a failure left to the workers' whole measure
 *  where they have it. */
async function assemble(fields: Fields, build: Build, measured: Measured) {
  const run: FieldTaskRun = {}
  const began = performance.now()
  let field: MeshDistanceField | undefined
  try {
    const { positions, doubleSided } = build
    const asked = fields.tasks.finish(
      numberOf(fields, build),
      positions!,
      doubleSided,
      measured,
      run,
    )
    field = await inWorkers(fields, asked)
    if (field) finished(build, began, run, false)
  } catch (error) {
    if (!fields.abort.signal.aborted) fields.failed(error)
  }
  if (field || !fields.cpu.has(build)) close(fields, build, field)
}

/** The device's measure of `build` landed, then assembled beside the builds behind it; a failure said, and left to the workers' whole
 *  measure where they have it. */
async function landed(fields: Fields, build: Build, measuring: Promise<Measured>) {
  let measured: Measured | undefined
  try {
    measured = await measuring
  } catch (error) {
    if (!fields.abort.signal.aborted) fields.failed(error)
  }
  if (measured && !fields.abort.signal.aborted && !build.closed)
    await assemble(fields, build, measured)
  else if (!fields.cpu.has(build)) close(fields, build)
}

/** `build` measured by the device — the builds ahead of it, the kernel's program and its chunks timed on its clock — and assembled once it
 *  landed (`landed`): held once the device takes the next build, when every voxel of this one is sent (`KernelLine.sent`: the next one's
 *  chunks go while its last ones land), else when they landed. */
async function measureOnDevice(fields: Fields, build: Build, prepared: PreparedField) {
  const { clock } = build
  clock.record.lineMs = lap(clock)
  if (!ready(fields)) await fields.kernel.program
  clock.record.programMs = lap(clock)
  // The kernel is asked as the measure starts: what it then has to send is this build's.
  const measured = measureField(countedKernel(fields.kernel, clock), prepared)
  void landed(fields, build, measured)
  return fields.kernel.sent?.() ?? measured.then(ENDED, ENDED)
}

/** `build` taken by the device: planned — the one behind it then planning, one plan ahead, never more —, handed to the workers whole
 *  where they take it (`cpuTakes`), else measured, then assembled beside the builds behind it. */
async function measureOne(fields: Fields, build: Build) {
  const { abort, line } = fields
  try {
    const prepared = await planOf(fields, build)
    if (prepared && !abort.signal.aborted && !build.closed) {
      if (line[0]) void planOf(fields, line[0])
      if (await cpuTakes(fields, build)) return measureOnCpu(fields, build, prepared)
      return await measureOnDevice(fields, build, prepared)
    }
  } catch (error) {
    if (!abort.signal.aborted) fields.failed(error)
  }
  if (!fields.cpu.has(build)) close(fields, build)
}

/** The next build the device takes: once its program is ready, one the workers measure whole and that has not ended — the device races
 *  it —, else the line's head. */
function nextOf(fields: Fields) {
  for (;;) {
    const raced = ready(fields) ? fields.raced.shift() : undefined
    if (!raced?.closed) return raced ?? fields.line.shift()
  }
}

/** With nothing to take, whether the device waits for more: while its program is not ready and the workers measure builds, held till the
 *  first of the program, a build they measured, or one asked (`wake`). */
function waitsFor(fields: Fields) {
  if (ready(fields) || !fields.cpu.size || fields.abort.signal.aborted) return undefined
  return new Promise<void>((wake) => {
    fields.wake = wake
    void fields.kernel.program?.then(wake)
  })
}

/** The device goes through the line of `fields`, a build at a time — the first taken at once, its plan asked in the same turn. */
async function measureLine(fields: Fields) {
  fields.measuring = true
  for (;;) {
    const build = nextOf(fields)
    if (build) await measureOne(fields, build)
    else {
      const more = waitsFor(fields)
      if (!more) break
      await more
      fields.wake = undefined
    }
  }
  fields.measuring = false
}

/** A build of `tree` asked, its field going `into`: in line for the device, which goes through the line if it is not already. */
function ask(fields: Fields, tree: RayTracingTree, doubleSided: boolean, into: Build['into']) {
  fields.queued++
  let end!: () => void
  const over = new Promise<void>((done) => (end = done))
  fields.ended = fields.ended.then(() => over)
  fields.line.push({ tree, doubleSided, into, clock: newBuildClock(), end })
  fields.wake?.()
  fields.resume()
}

/** Held once no half is in the workers of `fields` and the device waits for an image's turn (`waiting`), or every build ended. A half
 *  that lands may start another — a plan the build it serves measuring and the one behind planning, a chunk the assembly —: the wait
 *  ends where none is in flight once the device waits. */
async function settledOf(fields: Fields, waiting: () => Promise<void>) {
  for (;;) {
    await Promise.all(fields.working)
    await Promise.race([fields.ended, waiting()])
    if (!fields.working.size) return
  }
}

/** The fields of the trees of the page, measured by the kernel `kernelOf` makes for the signal that stops it (`createVoxelKernel`); `failed`
 *  hears a build that did not end, `built` one that built a field: what the traces meet changed, a resource landed; `timed` each build's
 *  record once it ended. */
export function createRuntimeFields(
  kernelOf: (signal: AbortSignal) => VoxelKernel & Partial<KernelProgram & KernelLine>,
  tasks: RuntimeFieldTasks,
  failed: (error: unknown) => void,
  built: () => void,
  timed?: (record: FieldBuildRecord) => void,
): RuntimeFields {
  const abort = new AbortController()
  const fields: Fields = {
    ...{ abort, kernel: kernelOf(abort.signal), tasks, failed, built, timed, line: [] },
    measuring: false,
    resume() {
      if (!fields.measuring) void measureLine(fields)
    },
    ...{ cpu: new Map(), raced: [], ended: Promise.resolve(), working: new Set() },
    ...{ version: 0, queued: 0, mesh: -1 },
  }
  const held = new WeakMap<RayTracingTree, { field?: MeshDistanceField }>()
  return {
    fieldOf({ rayTracing, doubleSided }) {
      if (!rayTracing) return undefined
      let state = held.get(rayTracing)
      if (!state) {
        held.set(rayTracing, (state = {}))
        ask(fields, rayTracing, !!doubleSided, state)
      }
      return state.field
    },
    get version() {
      return fields.version
    },
    get building() {
      return fields.queued > 0
    },
    settled: (waiting) => settledOf(fields, waiting),
    dispose: () => abort.abort(ABANDONED),
  }
}
