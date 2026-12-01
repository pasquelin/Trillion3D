import type { MeshField } from '../../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import type {
  Measured,
  PreparedField,
  VoxelKernel,
} from '../../../../../sdk-core/src/lighting/distanceFieldGpu.ts'
import {
  treeTriangles,
  type RayTracingTree,
} from '../../../../../sdk-core/src/lighting/rayTracingTree.ts'
import type { FieldTaskRun } from '../../../geometry/work/workCode.ts'
import type { TrackedRoot } from '../objectTable.ts'
import type { BuildClock, FieldBuildRecord } from './buildClock.ts'
import type { FieldBuilder, FieldCache } from './fieldCache.ts'
import type { KernelProgram } from './voxelKernel.ts'
import type { KernelLine } from './voxelLine.ts'

/**
 * THE LINE OF A PAGE'S RUN-TIME FIELD BUILDS (`runtimeFields.ts`): what its builds share, what one is, and how one ends.
 */

/** What a step's end is to whoever waits for it, whatever it was. */
export const ENDED = () => undefined

/** The two halves of a build that run off the page's thread, as `run` says and told what they took (the triangles are nine floats each);
 *  the requests the workers hold queued; how many builds they may measure whole at once while the device cannot — none by default. */
export interface RuntimeFieldTasks {
  plan(
    positions: Float32Array,
    doubleSided: boolean,
    run?: FieldTaskRun,
  ): Promise<PreparedField | undefined>
  finish(
    mesh: number,
    positions: Float32Array,
    doubleSided: boolean,
    measured: Measured,
    run?: FieldTaskRun,
  ): Promise<MeshField | undefined>
  waiting?(): number
  cpuRoom?(): number
}

/** The line's order while the session's first image is not shown (`sessionFields.ts`): the builds whose meshes its view's traces reach go
 *  ahead of the others, the first image waiting for those alone. */
export interface LineOrder {
  /** Whether the first image is not shown yet: once it is, the builds go in the order they were asked. */
  loading(): boolean
  /** Whether the view's traces reach the mesh of `tree` that `root` places. */
  reaches(root: TrackedRoot, tree: RayTracingTree): boolean
}

/** A build asked: its tree, the placement that asked it first — where the line weighs it while the first image is not shown —, the
 *  material's two-sidedness, where its field goes — `ended` told there for the placements that read it (`RuntimeFields.awaits`) —, its
 *  clock, its triangles and its plan once asked, its field's number once an assembly is asked, what withdraws the workers' whole measure
 *  of it and the device's, whether it ended, its end told; and where its triangles have a key (`fieldKeyOf`), that key, its build among
 *  the page's (`FieldCache.join`) and the session's other asks of them, which wait for it (`keptFields.ts`). */
export interface Build {
  readonly tree: RayTracingTree
  readonly root: TrackedRoot
  readonly doubleSided: boolean
  readonly into: { field?: MeshField; ended?: boolean }
  readonly clock: BuildClock
  positions?: Float32Array
  plan?: Promise<PreparedField | undefined>
  number?: number
  withdraw?: AbortController
  closed?: boolean
  readonly end: () => void
  key?: string
  builder?: FieldBuilder
  twins?: Build[]
}

/** What the builds of `createRuntimeFields` share. */
export interface Fields {
  readonly abort: AbortController
  readonly kernel: VoxelKernel & Partial<KernelProgram & KernelLine>
  readonly tasks: RuntimeFieldTasks
  readonly failed: (error: unknown) => void
  readonly built: () => void
  readonly timed?: (record: FieldBuildRecord) => void
  /** The page's fields built at run time, read as a build is asked and filled by its end (`keptFields.ts`), and the session's build
   *  of each key under way, which the session's other asks of it wait for. */
  readonly cache: FieldCache
  readonly byKey: Map<string, Build>
  /** The line's order while the first image is not shown; none keeps the order asked. */
  readonly order?: LineOrder
  /** The builds asked and not measured yet, in order, and whether the device goes through them; `resume` sets it going if not. */
  readonly line: Build[]
  measuring: boolean
  readonly resume: () => void
  /** The builds the workers measure whole, by when each lands, and in order, those the device takes again once its program is ready. */
  readonly cpu: Map<Build, Promise<void>>
  readonly raced: Build[]
  /** Wakes the device waiting for its program or the workers, with nothing else to take (`waitsFor`). */
  wake?: () => void
  /** Held once every build asked so far ended. */
  ended: Promise<unknown>
  /** The halves in the workers, each held till it lands, whatever it answers (`settled`). */
  readonly working: Set<Promise<void>>
  version: number
  /** The trees whose builds ended, in the order they ended, the first ending the build after `closedFrom`: what a reader of the
   *  fields places of them since a version it read (`RuntimeFields.endedSince`). */
  readonly closed: RayTracingTree[]
  closedFrom: number
  /** The builds asked and not ended (`building`). */
  queued: number
  /** The next field's number: below every compiled mesh's, which start at 0. */
  mesh: number
}

/** Whether the device takes a build without waiting for the kernel's program (`KernelProgram.ready`); a kernel that tells none, ever. */
export const ready = ({ kernel }: Fields) => kernel.ready?.() ?? true

/** `half`, held among the halves in the workers of `fields` till it lands. */
export function inWorkers<T>({ working }: Fields, half: Promise<T>) {
  const landed = half.then(ENDED, ENDED)
  working.add(landed)
  void landed.then(() => working.delete(landed))
  return half
}

/** The number of `build`'s field, taken by its first assembly asked. */
export const numberOf = (fields: Fields, build: Build) => (build.number ??= fields.mesh--)

/** The assembly of `build` asked at `began` landed, `run` telling the worker's own time — of the device's results, or of the workers'
 *  whole measure (`cpu`) —: told on its record where it is the first to land, which closes it. */
export function finished(build: Build, began: number, run: FieldTaskRun, cpu: boolean) {
  if (build.closed) return
  build.clock.record.finishMs = performance.now() - began
  build.clock.record.finishTaskMs = run.taskMs ?? NaN
  build.clock.record.cpu = cpu
}

/** The trees whose builds ended a reader may fall behind by at most: past them the oldest go, and a reader that missed them reads the
 *  roots again as a whole (`RuntimeFields.endedSince`). One reader, the scene's tracker, takes them each image it updates.
 *  @internal Read by runtimeFieldsEnded.test.ts. */
export const CLOSED_HELD = 256

/** `tree`'s build ended: noted for the reader, the oldest half let go past `CLOSED_HELD`. */
function noteClosed(fields: Fields, tree: RayTracingTree) {
  const { closed } = fields
  closed.push(tree)
  if (closed.length <= CLOSED_HELD) return
  const gone = closed.length >> 1
  closed.splice(0, gone)
  fields.closedFrom += gone
}

/** The trees whose builds ended after version `since` of `fields`, in the order they ended, none where it is not one the fields hold
 *  that far back; the fields let go of them all, their one reader asking from the version it now holds. */
export function endedSince(fields: Fields, since: number): readonly RayTracingTree[] | undefined {
  const { closed, closedFrom, version } = fields
  if (!(since >= closedFrom && since <= version)) return undefined
  const ended = closed.slice(since - closedFrom)
  closed.length = 0
  fields.closedFrom = version
  return ended
}

/** The reader of `fields` read every root at version `read`, placing each field built by then: the trees that ended up to it are let
 *  go, where they would be held — their meshes with them — till the next landing it reads. Makes nothing. */
export function readTo(fields: Fields, read: number) {
  const { closed } = fields
  const gone = Math.min(read - fields.closedFrom, closed.length)
  if (!(gone > 0)) return
  closed.copyWithin(0, gone)
  closed.length -= gone
  fields.closedFrom += gone
}

/** `build` ended with `field`, or none — once: its measures withdrawn, the page offered its field (`Build.builder`), none once the
 *  fields are let go, its record told, and its twins ended with it (`landKept`). */
export function close(fields: Fields, build: Build, field?: MeshField) {
  if (build.closed) return
  build.closed = true
  build.into.ended = true
  build.withdraw?.abort()
  build.builder?.offer(fields.abort.signal.aborted ? undefined : field)
  if (build.key && fields.byKey.get(build.key) === build) fields.byKey.delete(build.key)
  try {
    if (fields.abort.signal.aborted) return
    build.into.field = field
    fields.version++
    noteClosed(fields, build.tree)
    if (field) fields.built()
    build.clock.record.mesh = field?.mesh ?? NaN
    build.clock.record.totalMs = performance.now() - build.clock.asked
    fields.timed?.(build.clock.record)
  } finally {
    fields.queued--
    build.end()
  }
  for (const twin of build.twins ?? []) landKept(fields, twin, field)
}

/** `build` ended with `kept`, the field the page kept or built for its triangles — or the session's build of them gave —, numbered for
 *  these fields, or none, where it did not end before: out of the line, as a built one ends — told, its record saying whether a part of
 *  it ran (`FieldBuildRecord.cached`). */
export function landKept(fields: Fields, build: Build, kept?: MeshField) {
  if (build.closed) return
  const at = fields.line.indexOf(build)
  if (at >= 0) fields.line.splice(at, 1)
  build.clock.record.cached = !!kept && !build.plan
  build.clock.record.triangles = treeTriangles(build.tree)
  close(fields, build, kept && { ...kept, mesh: numberOf(fields, build) })
}
