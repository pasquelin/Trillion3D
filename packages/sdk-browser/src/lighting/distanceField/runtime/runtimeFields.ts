import { measureField } from '../../../../../sdk-core/src/lighting/distanceFieldBuild.ts'
import type { MeshField } from '../../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import type {
  Measured,
  PreparedField,
  VoxelKernel,
} from '../../../../../sdk-core/src/lighting/distanceFieldGpu.ts'
import {
  treePositions,
  treeTriangles,
  type RayTracingTree,
} from '../../../../../sdk-core/src/lighting/rayTracingTree.ts'
import type { TrackedRoot } from '../objectTable.ts'
import { fieldTreeOf } from '../../../../../sdk-core/src/lighting/rayTracingDeformation.ts'
import { ABANDONED } from '../../../../../sdk-core/src/runtime/abandoned.ts'
import type { FieldTaskRun } from '../../../geometry/work/workCode.ts'
import { countedKernel, lap, newBuildClock, type FieldBuildRecord } from './buildClock.ts'
import { keptOrInLine } from './keptFields.ts'
import { nextOf, plansAhead, upNext } from './lineNext.ts'
import { cpuTakes, measureOnCpu } from './cpuMeasure.ts'
import { pageFieldCache, type FieldCache } from './fieldCache.ts'
import {
  close,
  ENDED,
  endedSince,
  readTo,
  finished,
  inWorkers,
  numberOf,
  ready,
  type Build,
  type Fields,
  type LineOrder,
  type RuntimeFieldTasks,
} from './fieldLine.ts'
import type { KernelProgram } from './voxelKernel.ts'
import type { KernelLine } from './voxelLine.ts'

/**
 * THE DISTANCE FIELDS OF THE MESHES A WORLD CUT AT RUN TIME (`runtimeMeshFields`): a mesh no compiler saw has no field, so one is built
 * where the mesh is made, by the compiler's own program on the page's device. The triangles are those of the tree rays walk over the mesh
 * (`Primitive.rayTracing`), which every placement of the primitive shares: a mesh that deforms (`fieldTreeOf`), or that has no tree, gets
 * none. The build is cut in three where the work is: the CPU's first half (the scene, the grid, the bricks to
 * measure) and last (the voxels in doubt measured again, the field assembled) run in the page's workers (`tasks`), the voxels between them on
 * the device (`measureField`), so the page's frames never wait on a tree. A field is built once for each tree, and once a page for the
 * same triangles: a tree gets the field the page kept for them, ending as a build ends (`keptFields.ts`). The device sends one build
 * at a time, in the order they were asked — the next one's chunks going once every voxel of the last one is sent, while its last chunks land
 * (`KernelLine`) —, and the workers' halves run beside it: the build behind plans while the one ahead measures — one plan ahead, so a world
 * of a thousand meshes holds two plans, not a thousand —, and a build is assembled while the one behind measures. Where each build waited
 * for the one ahead to end, every build's two trips to the workers stood one after the other, the device idle through them.
 * While the kernel's program is not ready the device waits for nothing: the workers measure builds whole meanwhile, as many as they have
 * room for, and the device races them once it is (`cpuMeasure.ts`). Each build's parts are timed and told once it ends (`FieldBuildRecord`).
 * A placement asks (`fieldOf`) and gets none until its field is built, when `version` moves and the scene places the placements of
 * that tree (`endedSince`). A build that
 * fails is said (`failed`) and not tried again. While the session's first image is not shown (`LineOrder`), the builds whose meshes its
 * view's traces reach go first, and the workers plan as many ahead as they have room for: their plans run side by side, the device
 * never idle behind one. That image waits for none of them (`sessionFields.ts`).
 */
export interface RuntimeFields {
  /** The field built for the primitive `root` places, none while it is being built or when it gets none; starts the build the first time. */
  fieldOf(root: TrackedRoot): MeshField | undefined
  /** Whether the primitive `root` places has its field under way: its build asked and not ended — built, failed or let go. */
  awaits(root: TrackedRoot): boolean
  /** A number that moves each time a build ends. */
  readonly version: number
  /** The trees whose builds ended — built, failed or let go — after `version` was `since`, in the order they ended; none where the
   *  fields no longer hold that far back (`CLOSED_HELD`). One reader, which asks from the version it last read: what it is handed is let
   *  go. The scene places the fields of those trees alone, never reading every root again (`../objectTracker.ts`). */
  endedSince(since: number): readonly RayTracingTree[] | undefined
  /** The reader read every root at `version`, placing each field built by then: the trees ended up to it are let go (`readTo`). */
  readTo(version: number): void
  /** Whether a build is queued or under way: a view is drawn till none is (`fieldsBuilding`, `../../../frame/loop/unsettled.ts`). */
  readonly building: boolean
  /** Held once every build asked so far ended — built, failed or let go —; one asked after this call is not waited for. */
  endedSoFar(): Promise<unknown>
  /** Held once no half of a build is in a worker and the build the device measures waits for an image's turn — `waiting`, held at once
   *  while it does, else told by its next ask (`VoxelPace.turn`) —, or every build queued so far ended: built, failed or let go. At the
   *  load's pace no build waits for an image (`VoxelPace.loading`): every one ends first. */
  settled(waiting: () => Promise<void>): Promise<void>
  /** Stops the build in flight and the ones queued. */
  dispose(): void
}

/** The plan of `build`, asked of the workers the first time — at once: a barrier that follows finds it in flight —, timed on its clock;
 *  none once the fields are let go or it ended (`landKept`). */
function planOf(fields: Fields, build: Build) {
  if (build.plan) return build.plan
  if (fields.abort.signal.aborted || build.closed) return Promise.resolve(undefined)
  const { clock } = build
  const asked = (async () => {
    build.positions = treePositions(build.tree)
    clock.record.triangles = treeTriangles(build.tree)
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
  let field: MeshField | undefined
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

/** The device's program awaited for `build` — the builds ahead of it and the program timed on its clock. */
async function programFor(fields: Fields, { clock }: Build) {
  clock.record.lineMs = lap(clock)
  if (!ready(fields)) await fields.kernel.program
  clock.record.programMs = lap(clock)
}

/** `build` measured by the device — its chunks timed on its clock — and assembled once it landed (`landed`): held once the device takes
 *  the next build, when every voxel of this one is sent (`KernelLine.sent`: the next one's chunks go while its last ones land), else when
 *  they landed. Withdrawn once it ends otherwise (`Build.withdraw`): no chunk more. */
function measureOnDevice(fields: Fields, build: Build, prepared: PreparedField) {
  const { clock } = build
  // The kernel is asked as the measure starts: what it then has to send is this build's.
  const kernel = countedKernel(fields.kernel, clock, fields.order)
  const measured = measureField(kernel, prepared, (build.withdraw ??= new AbortController()).signal)
  void landed(fields, build, measured)
  return fields.kernel.sent?.() ?? measured.then(ENDED, ENDED)
}

/** `build` taken by the device: planned — the ones behind it then planning (`plansAhead`), never more —, handed to the workers whole
 *  where they take it (`cpuTakes`), else measured once the device's program is ready, then assembled beside the builds behind it. A build
 *  that ended while it waited — its field given by another (`landKept`) — is measured by neither: a measure starts, its withdrawal with it
 *  (`Build.withdraw`), in the turn that finds the build open, so the build's end withdraws every measure it has. */
async function measureOne(fields: Fields, build: Build) {
  const { abort } = fields
  const open = () => !abort.signal.aborted && !build.closed
  try {
    const prepared = await planOf(fields, build)
    if (prepared && open()) {
      for (const behind of upNext(fields, plansAhead(fields))) void planOf(fields, behind)
      const whole = await cpuTakes(fields, build)
      if (!whole) await programFor(fields, build)
      if (open())
        return whole
          ? measureOnCpu(fields, build, prepared)
          : await measureOnDevice(fields, build, prepared)
    }
  } catch (error) {
    if (!abort.signal.aborted) fields.failed(error)
  }
  if (!fields.cpu.has(build)) close(fields, build)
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

/** A build of `tree`, which `root` places, asked, its field going `into`: the page's field for its triangles, or in line for the device
 *  (`keptOrInLine`). */
function ask(fields: Fields, tree: RayTracingTree, root: TrackedRoot, into: Build['into']) {
  // The pace read before this build counts: a first image shown since the last read waits only for the builds asked before it
  // (`firstImageLoading`), never for this one.
  fields.order?.loading()
  fields.queued++
  let end!: () => void
  const over = new Promise<void>((done) => (end = done))
  fields.ended = fields.ended.then(() => over)
  const doubleSided = !!root.doubleSided
  keptOrInLine(fields, { tree, root, doubleSided, into, clock: newBuildClock(), end })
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
 *  record once it ended; `order`, the line's order while the session's first image is not shown — none keeps the order asked; `cache`,
 *  the fields built for the same triangles before, the page's (`fieldCache.ts`). */
export function createRuntimeFields(
  kernelOf: (signal: AbortSignal) => VoxelKernel & Partial<KernelProgram & KernelLine>,
  tasks: RuntimeFieldTasks,
  failed: (error: unknown) => void,
  built: () => void,
  timed?: (record: FieldBuildRecord) => void,
  order?: LineOrder,
  cache: FieldCache = pageFieldCache,
): RuntimeFields {
  const abort = new AbortController()
  const fields: Fields = {
    ...{ abort, kernel: kernelOf(abort.signal), tasks, failed, built, timed, order, cache },
    line: [],
    measuring: false,
    resume() {
      if (!fields.measuring) void measureLine(fields)
    },
    cpu: new Map(),
    raced: [],
    ended: Promise.resolve(),
    working: new Set(),
    byKey: new Map(),
    ...{ version: 0, closed: [], closedFrom: 0, queued: 0, mesh: -1 },
  }
  const held = new WeakMap<RayTracingTree, Build['into']>()
  return {
    fieldOf(root) {
      const rayTracing = fieldTreeOf(root.rayTracing)
      if (!rayTracing) return undefined
      let state = held.get(rayTracing)
      if (!state) {
        held.set(rayTracing, (state = {}))
        ask(fields, rayTracing, root, state)
      }
      return state.field
    },
    awaits({ rayTracing }) {
      const state = rayTracing && held.get(rayTracing)
      return !!state && !state.ended
    },
    get version() {
      return fields.version
    },
    endedSince: (since) => endedSince(fields, since),
    readTo: (read) => readTo(fields, read),
    get building() {
      return fields.queued > 0
    },
    endedSoFar: () => fields.ended,
    settled: (waiting) => settledOf(fields, waiting),
    dispose: () => abort.abort(ABANDONED),
  }
}
