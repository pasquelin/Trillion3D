import {
  RAY_TRACING_RECORD_WORDS,
  type RayTracing,
} from '../../../../../sdk-core/src/lighting/rayTracingFile.ts'
import {
  geometryWordsOf,
  treesWithin,
  withRuntimeTrees,
  type RuntimeTree,
} from '../../../../../sdk-core/src/lighting/rayTracingRuntime.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { createPlacedTrees, placesTree, type TracedRoot } from './runtimeTrees.ts'
import { surfacesRevision } from '../../../geometry/pages/surfaceWrites.ts'
import { ledgerRoom } from '../../../gpu/core/deviceLedger.ts'
import { storageBufferCap } from '../../../session/memory/pools.ts'
import { sceneTraceWords, tracesOf } from './sceneTraceResources.ts'

/**
 * THE SCENE THE RAYS ARE CAST THROUGH, with the meshes a world cut at run time in it: the structure the compiler wrote
 * (`WebgpuPagesRuntime.context.rayTracing`, none for a scene made in place, and none until an image asks for it: `askRayTracing`) and, after it, the tree of each run-time primitive the cut
 * places (`ClusterRoot.rayTracing`, built where the mesh is cut), each flagged as the material of the first root that places it
 * (`RAY_TRACING_FLAG_*`: double-sided, masked, translucent — a frosted surface not, `castsFrosted`). The same object while the primitives are the same, so that a scene trace made
 * for it is kept (`ensureSceneTrace`). The trees that deform bring words of their own to the trace's one table (`RayTracing.deformations`):
 * where they, or the triangles they bring, would not bind on the device, those past the room are left out and said (`sceneWithin`), never the rays of the scene; where the memory
 * budget refuses a trace of them, they are left out together (`rigidAlone`, `refusedTrees.ts`).
 */

/** What the scene held when it was last asked: the file it was joined to, the trees, and the structure made of them; and what its
 *  trees and their flags were read at — the cut's list of roots and how many, the compactions of their ranks (`ranksEpoch`: a list
 *  compacted in place holds other roots at the same count), the roots let go for good (`rootsLeft`, whose surface goes), the
 *  surfaces' writes (`surfacesRevision`). Asked again at the same, nothing a tree or its flags come from moved: the roots are not
 *  walked, nothing is made. */
interface Held {
  readonly file: RayTracing | undefined
  /** The trees held, each with the numbers and the flags it was written with. */
  readonly trees: readonly RuntimeTree[]
  readonly made: RayTracing | undefined
  /** The trees left out for want of room in the table, and the words their choice left the deformations. */
  readonly leftOut: ReadonlySet<object> | undefined
  readonly room: number
  /** Where the memory budget left every tree that deforms out (`rigidAlone`), the bytes a trace must find free to hold them, and those of the
   *  trace without them. */
  readonly refused?: { readonly theirs: number; readonly rigid: number }
  /** What reads the trees of the cut's roots, those that may read otherwise alone. */
  readonly treesOf: ReturnType<typeof createPlacedTrees>
  roots: readonly unknown[]
  count: number
  epoch: number
  left: number
  surfaces: number
}
/** The scene of the rays of each cut, by its layout: written here and where the memory budget refuses it (`refusedTrees.ts`). */
export const scenesHeld = new WeakMap<object, Held>()

type Layout = Pick<WebgpuPagesRuntime, 'layout'>['layout']

/** Whether `before` was read at what `layout` holds now. */
const readAt = (before: Held, layout: Layout) =>
  before.roots === layout.selectionRoots &&
  before.count === layout.selectionRoots.length &&
  before.epoch === layout.ranksEpoch &&
  before.left === layout.rootsLeft &&
  before.surfaces === surfacesRevision()

/** `record` read at what `layout` holds now. */
function noteRead(record: Held, layout: Layout) {
  record.roots = layout.selectionRoots
  record.count = layout.selectionRoots.length
  record.epoch = layout.ranksEpoch
  record.left = layout.rootsLeft
  record.surfaces = surfacesRevision()
}

/**
 * The first image whose rays want the file asks for it (`EngineContext.rayTracingFile`); it joins the scene when read, and a held image is
 * drawn again to carry it. A read that fails is told as the strands' is (`../../../modules/hair/frame.ts`) and never asked again: the rays stay the
 * distance field's, the session goes on, and the scene is one without the file, which a held image shows too.
 */
export function askRayTracing(rt: Pick<WebgpuPagesRuntime, 'context' | 'run' | 'diag' | 'signal'>) {
  const { context } = rt
  context.rayTracingRead ??= context
    .rayTracingFile?.()
    .then(
      (file) => void (context.rayTracing = file),
      (error: unknown) => {
        context.rayTracingFile = undefined
        rt.diag.diagnosticFailure('ray-tracing-load-failed', error)
      },
    )
    .then(() => {
      if (!rt.signal.aborted) rt.run.gate.resourcesChanged(CAUSE.rayTracing)
    })
}

/** The read an image asked for that has not landed, which never fails (`askRayTracing` tells it); none otherwise. */
export const rayTracingLanding = ({ context }: Pick<WebgpuPagesRuntime, 'context'>) =>
  context.rayTracingFile && !context.rayTracing ? context.rayTracingRead : undefined

/** What `hasRayTracing` read of a list of the cut's roots: how many of them, whether one places a tree, and the compactions of their
 *  ranks it was read at (the layout's `ranksEpoch`). A list is appended to (`webgpuGrownCut.ts`), made anew (`layout.ts`) or compacted
 *  in place, its roots moved down over those let go, which moves the epoch (`compactSession.ts`, a grown cut appended in the same
 *  step); a root's tree is its own from its making: the roots read are walked again only once a compaction moved them — a session
 *  asked at each image (a quiet view's path tracer, the cache's lighting) walked every root each time. */
const rootsRead = new WeakMap<
  readonly TracedRoot[],
  { read: number; places: boolean; epoch: number }
>()

/** Whether one of the cut's roots places a run-time primitive with a tree, reading only the roots appended since its list was last
 *  read, every root again where a compaction moved them since. */
function rootsPlaceTree({ selectionRoots, ranksEpoch }: Layout) {
  const roots = selectionRoots as readonly TracedRoot[]
  let known = rootsRead.get(roots)
  if (!known) rootsRead.set(roots, (known = { read: 0, places: false, epoch: ranksEpoch }))
  if (known.epoch !== ranksEpoch) {
    known.read = 0
    known.places = false
    known.epoch = ranksEpoch
  }
  for (; !known.places && known.read < roots.length; known.read++)
    known.places = placesTree(roots[known.read])
  return known.places
}

/** Whether the scene has acceleration structures, read yet or not. */
export const hasRayTracing = ({
  context,
  layout,
}: Pick<WebgpuPagesRuntime, 'context' | 'layout'>) =>
  !!context.rayTracingFile || rootsPlaceTree(layout)

/** Whether the scene's acceleration structures are held at no cost of a read: the compiled file already read, or, with no file to read, a
 *  run-time primitive placed with its tree. A rule that casts rays through the triangles only where they cost no download reads this, and
 *  never asks for the file (`askRayTracing`): the page or the level chose whether to read it. */
export const rayTracingHeld = ({
  context,
  layout,
}: Pick<WebgpuPagesRuntime, 'context' | 'layout'>) =>
  context.rayTracing !== undefined || (!context.rayTracingFile && rootsPlaceTree(layout))

/** Whether `held` holds `trees`, each with its numbers and its flags. A loop of its own: a closure in `rayTracingOf` that read one of its locals would make
 *  its context at every call, the held path's too. */
function sameTrees(held: Held['trees'], trees: readonly RuntimeTree[]) {
  if (held.length !== trees.length) return false
  for (let k = 0; k < trees.length; k++) {
    const { tree, flags, mesh, primitive } = held[k]!,
      now = trees[k]!
    if (
      tree !== now.tree ||
      flags !== now.flags ||
      mesh !== now.mesh ||
      primitive !== now.primitive
    )
      return false
  }
  return true
}

/** What the scene of the rays is read from, and the device its table must bind on, where it is known. */
export type SceneOfRays = Pick<WebgpuPagesRuntime, 'context' | 'layout'> &
  Partial<Pick<WebgpuPagesRuntime, 'gpu' | 'run' | 'vis' | 'diag'>>

/** The part the deformations take at most of what a binding leaves them past the rest of the table: what is left is the poses' (`imagePoses.ts`). */
const TABLE_SHARE = 7 / 8

/** The words the deformations of a scene of rays `made` may take in its table on `rt`'s device. */
function deformationRoom({ gpu, layout, run, vis }: SceneOfRays, made: RayTracing | undefined) {
  const { length } = layout.selectionRoots
  const rest = made
    ? sceneTraceWords(made, length, run?.gpuSelection, 0, vis?.drawsCopies).table -
      (made.deformations?.length ?? 0)
    : 0
  return Math.max(0, storageBufferCap(gpu?.device?.limits) / 4 - rest) * TABLE_SHARE
}

/** Whether the choice of the trees of `before` still holds: its deformations fit where the table grew, and those left out have no more room than
 *  they were refused, in the table as in the memory budget. A scene that deforms nothing asks nothing. */
function choiceHolds(rt: SceneOfRays, { made, leftOut, room, refused }: Held) {
  if (refused) {
    const traces = tracesOf(made),
      free = ledgerRoom(rt.gpu?.device)
    // Where none stands, the rest was refused too, or let go: the whole is asked.
    return free < (traces ? traces * refused.theirs : refused.theirs + refused.rigid)
  }
  const words = made?.deformations?.length ?? 0
  if (!words && !leftOut) return true
  const now = deformationRoom(rt, made)
  return words <= now && (!leftOut || now <= room)
}

/** The words the geometry buffer of `made` leaves on `rt`'s device to its trees that deform, among `trees`: below what they take where it would not bind. */
function geometryRoom(
  { gpu, layout }: SceneOfRays,
  made: RayTracing,
  trees: readonly RuntimeTree[],
) {
  let taken = 0
  for (const { tree } of trees) if (tree.deformation) taken += geometryWordsOf(tree)
  const { geometry } = sceneTraceWords(made, layout.selectionRoots.length)
  const room = storageBufferCap(gpu?.device?.limits) / 4 - geometry + taken
  return { room, fits: taken <= room }
}

/** Says that the rays meet `kept` alone of `trees`. */
export const sayLeftOut = (
  { diag }: SceneOfRays,
  kept: readonly RuntimeTree[],
  trees: readonly RuntimeTree[],
) =>
  diag?.engineDiagnostic(
    'traced-deformations-room',
    'The deformed meshes pass the room of the buffers of the rays: the last ones are left out of the rays',
    { kept: kept.length, asked: trees.length },
  )

/** `file` with `trees`, those that deform and pass the room of the table or of the geometry left out (`treesWithin`), and said. */
function sceneWithin(rt: SceneOfRays, file: RayTracing | undefined, trees: readonly RuntimeTree[]) {
  const whole = withRuntimeTrees(file, trees),
    room = whole?.deformations ? deformationRoom(rt, whole) : 0
  if (!whole?.deformations) return { made: whole, room }
  const geometry = geometryRoom(rt, whole, trees)
  if (whole.deformations.length <= room && geometry.fits) return { made: whole, room }
  const records = whole.records.length / RAY_TRACING_RECORD_WORDS,
    kept = treesWithin(trees, room - records, geometry.room)
  sayLeftOut(rt, kept, trees)
  const made = withRuntimeTrees(file, kept),
    held = new Set(kept)
  const leftOut = new Set<object>(trees.filter((tree) => !held.has(tree)).map(({ tree }) => tree))
  // Where the geometry alone left them out, more room in the table brings none back.
  const byTable = whole.deformations.length > room
  return { made, leftOut, room: byTable ? deformationRoom(rt, made) : Infinity }
}

/** The scene of the rays of the cut of `layout` as last asked: what an image reads past its first ask, so that it casts through one scene. */
export const sceneHeldOf = (layout: Layout) => scenesHeld.get(layout)?.made

/** The trees of the cut of `layout` the rays leave out, for want of room; none where they hold every one. */
export const leftOutOf = (layout: Layout) => scenesHeld.get(layout)?.leftOut

/** The structure the rays of `rt` are cast through (see above): none for a scene with neither, and none while its file is not read, the
 *  run-time trees waiting for it, so that no trace is made to be thrown away when it lands. */
export function rayTracingOf(rt: SceneOfRays): RayTracing | undefined {
  const file = rt.context.rayTracing
  if (rt.context.rayTracingFile && !file) return undefined
  const { layout } = rt
  const before = scenesHeld.get(layout)
  const holds = !!before && before.file === file && choiceHolds(rt, before)
  if (holds && readAt(before, layout)) return before.made
  const treesOf = before?.treesOf ?? createPlacedTrees(),
    roots = layout.selectionRoots as readonly TracedRoot[]
  const trees = treesOf(roots, layout.ranksEpoch, surfacesRevision())
  if (holds && sameTrees(before.trees, trees)) return (noteRead(before, layout), before.made)
  const { made, leftOut, room } = sceneWithin(rt, file, trees)
  const record: Held = {
    file,
    trees,
    treesOf,
    made,
    leftOut,
    room,
    roots: layout.selectionRoots,
    count: 0,
    epoch: 0,
    left: 0,
    surfaces: 0,
  }
  noteRead(record, layout)
  scenesHeld.set(layout, record)
  return made
}
