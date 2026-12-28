import {
  RAY_TRACING_FLAG_MASKED,
  RAY_TRACING_FLAG_SKY,
  RAY_TRACING_FLAG_TRANSLUCENT,
  RAY_TRACING_FLAG_TWO_SIDED,
} from '../../../../../sdk-core/src/contracts/rayTracingAbi.ts'
import type { RayTracing } from '../../../../../sdk-core/src/lighting/rayTracingFile.ts'
import {
  withRuntimeTrees,
  type RuntimeTree,
} from '../../../../../sdk-core/src/lighting/rayTracingRuntime.ts'
import type { RayTracingTree } from '../../../../../sdk-core/src/lighting/rayTracingTree.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { castsFrosted } from '../../../materials/surface/transparentShadow.ts'
import { surfacesRevision } from '../../../geometry/pages/surfaceWrites.ts'

/**
 * THE SCENE THE RAYS ARE CAST THROUGH, with the meshes a world cut at run time in it: the structure the compiler wrote
 * (`WebgpuPagesRuntime.context.rayTracing`, none for a scene made in place, and none until an image asks for it: `askRayTracing`) and, after it, the tree of each run-time primitive the cut
 * places (`ClusterRoot.rayTracing`, built where the mesh is cut), each flagged as the material of the first root that places it
 * (`RAY_TRACING_FLAG_*`: double-sided, masked, translucent — a frosted surface not, `castsFrosted`). The same object while the primitives are the same, so that a scene trace made
 * for it is kept (`ensureSceneTrace`).
 */

/** The roots of the cut, as `layout.selectionRoots` lists them, that place a run-time primitive with a tree. */
interface TracedRoot {
  readonly mesh?: number
  readonly primitive?: number
  readonly rayTracing?: RayTracingTree
  readonly worn?: {
    readonly surface: {
      readonly side: string
      readonly alphaTest: number
      readonly transparent: boolean
      readonly sky?: boolean
      readonly transmission?: number
      readonly roughness?: number
    }
  }
}

/** The flags a run-time primitive's record takes from the materials of the roots that place it: double-sided or masked where one is, translucent where all are, a sky material where all wear one. */
function flagsOf(wearing: readonly TracedRoot[]) {
  const surfaces = wearing.map((root) => root.worn?.surface)
  const any = (has: (surface: NonNullable<(typeof surfaces)[number]>) => boolean) =>
    surfaces.some((surface) => !!surface && has(surface))
  // A frosted surface stops a shadow ray as it casts into the maps (`castsFrosted`).
  const translucent =
    surfaces.length > 0 &&
    surfaces.every((surface) => surface?.transparent && !castsFrosted(surface))
  const sky = surfaces.length > 0 && surfaces.every((surface) => surface?.sky === true)
  return (
    (sky ? RAY_TRACING_FLAG_SKY : 0) |
    (any((surface) => surface.side === 'double') ? RAY_TRACING_FLAG_TWO_SIDED : 0) |
    (any((surface) => surface.alphaTest > 0) ? RAY_TRACING_FLAG_MASKED : 0) |
    (translucent ? RAY_TRACING_FLAG_TRANSLUCENT : 0)
  )
}

/** What the scene held when it was last asked: the file it was joined to, the trees, and the structure made of them; and what its
 *  trees and their flags were read at — the cut's list of roots and how many, the compactions of their ranks (`ranksEpoch`: a list
 *  compacted in place holds other roots at the same count), the roots let go for good (`rootsLeft`, whose surface goes), the
 *  surfaces' writes (`surfacesRevision`). Asked again at the same, nothing a tree or its flags come from moved: the roots are not
 *  walked, nothing is made. */
interface Held {
  readonly file: RayTracing | undefined
  /** The trees held and the flags each was written with. */
  readonly trees: readonly Pick<RuntimeTree, 'tree' | 'flags'>[]
  readonly made: RayTracing | undefined
  roots: readonly unknown[]
  count: number
  epoch: number
  left: number
  surfaces: number
}
const held = new WeakMap<object, Held>()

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

/** Whether the root places a run-time primitive with a tree, one that deforms among them: the trace moves its triangles by the
 *  placement's pose (`sceneTraceDeformWgsl.ts`). */
const placesTree = (root: TracedRoot) =>
  !!root.rayTracing && root.mesh !== undefined && root.primitive !== undefined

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

/** The trees of a cut whose roots place none: read only, never kept. */
const NO_TREES: readonly RuntimeTree[] = []

/** The trees of the run-time primitives the roots `roots` place, each once, with the numbers a root names its primitive by. */
function treesOf(roots: readonly TracedRoot[]): readonly RuntimeTree[] {
  let placed: Map<RayTracingTree, TracedRoot[]> | undefined
  for (const root of roots) {
    if (!placesTree(root)) continue
    placed ??= new Map()
    const wearing = placed.get(root.rayTracing!)
    if (wearing) wearing.push(root)
    else placed.set(root.rayTracing!, [root])
  }
  if (!placed) return NO_TREES
  return Array.from(placed, ([tree, wearing]): RuntimeTree => ({
    mesh: wearing[0].mesh!,
    primitive: wearing[0].primitive!,
    flags: flagsOf(wearing),
    tree,
  }))
}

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

/** Whether `held` holds `trees`, each with its flags. A loop of its own: a closure in `rayTracingOf` that read one of its locals would make
 *  its context at every call, the held path's too. */
function sameTrees(held: Held['trees'], trees: readonly RuntimeTree[]) {
  if (held.length !== trees.length) return false
  for (let k = 0; k < trees.length; k++)
    if (held[k]!.tree !== trees[k]!.tree || held[k]!.flags !== trees[k]!.flags) return false
  return true
}

/** The structure the rays of `rt` are cast through (see above): none for a scene with neither, and none while its file is not read, the
 *  run-time trees waiting for it, so that no trace is made to be thrown away when it lands. */
export function rayTracingOf(
  rt: Pick<WebgpuPagesRuntime, 'context' | 'layout'>,
): RayTracing | undefined {
  const file = rt.context.rayTracing
  if (rt.context.rayTracingFile && !file) return undefined
  const { layout } = rt
  const before = held.get(layout)
  if (before && before.file === file && readAt(before, layout)) return before.made
  const trees = treesOf(layout.selectionRoots as readonly TracedRoot[])
  if (before && before.file === file && sameTrees(before.trees, trees))
    return (noteRead(before, layout), before.made)
  const made = withRuntimeTrees(file, trees)
  const kept = trees.map(({ tree, flags }) => ({ tree, flags }))
  const record: Held = {
    file,
    trees: kept,
    made,
    roots: layout.selectionRoots,
    count: 0,
    epoch: 0,
    left: 0,
    surfaces: 0,
  }
  noteRead(record, layout)
  held.set(layout, record)
  return made
}
