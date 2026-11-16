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

/**
 * THE DISTANCE FIELDS OF THE MESHES A WORLD CUT AT RUN TIME (`runtimeMeshDistanceFields`): a mesh no compiler saw has no field, so one is built
 * where the mesh is made, by the compiler's own program on the page's device. The triangles are those of the tree rays walk over the mesh
 * (`Primitive.rayTracing`), which every placement of the primitive shares and which is made only for a mesh that does not deform: a mesh that
 * does, or that has no tree, gets none. The build is cut in three where the work is: the CPU's first half (the scene, the grid, the bricks to
 * measure) and last (the voxels in doubt measured again, the field assembled) run in the page's workers (`tasks`), the voxels between them on
 * the device (`measureField`), so the page's frames never wait on a tree. A field is built once for each tree. The device measures one build
 * at a time, in the order they were asked, and the workers' halves run beside it: the build behind plans while the one ahead measures — one
 * plan ahead, so a world of a thousand meshes holds two plans, not a thousand —, and a build is assembled while the one behind measures. Where
 * each build waited for the one ahead to end, every build's two trips to the workers stood one after the other, the device idle through them.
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

/** What a step's end is to whoever waits for it, whatever it was. */
const ENDED = () => undefined

/** The two halves of a build that run off the page's thread: the triangles are nine floats each. */
export interface RuntimeFieldTasks {
  plan(positions: Float32Array, doubleSided: boolean): Promise<PreparedField | undefined>
  finish(
    mesh: number,
    positions: Float32Array,
    doubleSided: boolean,
    measured: Measured,
  ): Promise<MeshDistanceField | undefined>
}

/** A build asked: its tree and the material's two-sidedness, where its field goes, its triangles and its plan once asked, and its end
 *  told. */
interface Build {
  readonly tree: RayTracingTree
  readonly doubleSided: boolean
  readonly into: { field?: MeshDistanceField }
  positions?: Float32Array
  plan?: Promise<PreparedField | undefined>
  readonly end: () => void
}

/** What the builds of `createRuntimeFields` share. */
interface Fields {
  readonly abort: AbortController
  readonly kernel: VoxelKernel
  readonly tasks: RuntimeFieldTasks
  readonly failed: (error: unknown) => void
  readonly built: () => void
  /** The builds asked and not measured yet, in order, and whether the device goes through them. */
  readonly line: Build[]
  measuring: boolean
  /** Held once every build asked so far ended. */
  ended: Promise<unknown>
  /** The halves in the workers, each held till it lands, whatever it answers (`settled`). */
  readonly working: Set<Promise<void>>
  version: number
  /** The builds asked and not ended (`building`). */
  queued: number
  /** The next field's number: below every compiled mesh's, which start at 0. */
  mesh: number
}

/** `half`, held among the halves in the workers of `fields` till it lands. */
function inWorkers<T>({ working }: Fields, half: Promise<T>) {
  const landed = half.then(ENDED, ENDED)
  working.add(landed)
  void landed.then(() => working.delete(landed))
  return half
}

/** The plan of `build`, asked of the workers the first time — at once: a barrier that follows finds it in flight —; none once the
 *  fields are let go. */
function planOf(fields: Fields, build: Build) {
  if (build.plan) return build.plan
  if (fields.abort.signal.aborted) return (build.plan = Promise.resolve(undefined))
  const asked = (async () => {
    build.positions = treeTriangles(build.tree).positions
    return fields.tasks.plan(build.positions, build.doubleSided)
  })()
  return (build.plan = inWorkers(fields, asked))
}

/** `build` ended with `field`, or none. */
function close(fields: Fields, build: Build, field?: MeshDistanceField) {
  try {
    if (fields.abort.signal.aborted) return
    build.into.field = field
    fields.version++
    if (field) fields.built()
  } finally {
    fields.queued--
    build.end()
  }
}

/** `build`, measured, assembled as the mesh `number` in the workers, beside the builds behind it on the device. */
async function assemble(fields: Fields, build: Build, number: number, measured: Measured) {
  let field: MeshDistanceField | undefined
  try {
    const { positions, doubleSided } = build
    const finished = fields.tasks.finish(number, positions!, doubleSided, measured)
    field = await inWorkers(fields, finished)
  } catch (error) {
    if (!fields.abort.signal.aborted) fields.failed(error)
  }
  close(fields, build, field)
}

/** The device goes through the line of `fields`, a build at a time. */
async function measureLine(fields: Fields) {
  const { abort, line } = fields
  fields.measuring = true
  for (let build = line.shift(); build; build = line.shift()) {
    let measured: Measured | undefined
    try {
      const prepared = await planOf(fields, build)
      if (prepared && !abort.signal.aborted) {
        // The build behind plans while this one measures: one plan ahead, never more.
        if (line[0]) void planOf(fields, line[0])
        measured = await measureField(fields.kernel, prepared)
      }
    } catch (error) {
      if (!abort.signal.aborted) fields.failed(error)
    }
    if (measured && !abort.signal.aborted) void assemble(fields, build, fields.mesh--, measured)
    else close(fields, build)
  }
  fields.measuring = false
}

/** A build of `tree` asked, its field going `into`: in line for the device, which goes through the line if it is not already. */
function ask(fields: Fields, tree: RayTracingTree, doubleSided: boolean, into: Build['into']) {
  fields.queued++
  let end!: () => void
  const over = new Promise<void>((done) => (end = done))
  fields.ended = fields.ended.then(() => over)
  fields.line.push({ tree, doubleSided, into, end })
  if (!fields.measuring) void measureLine(fields)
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
 *  hears a build that did not end, `built` one that built a field: what the traces meet changed, a resource landed. */
export function createRuntimeFields(
  kernelOf: (signal: AbortSignal) => VoxelKernel,
  tasks: RuntimeFieldTasks,
  failed: (error: unknown) => void,
  built: () => void,
): RuntimeFields {
  const abort = new AbortController()
  const fields: Fields = {
    abort,
    kernel: kernelOf(abort.signal),
    tasks,
    failed,
    built,
    line: [],
    measuring: false,
    ended: Promise.resolve(),
    working: new Set(),
    version: 0,
    queued: 0,
    mesh: -1,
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
