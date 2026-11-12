/**
 * THE CLASS MOVES A SESSION HAS IN FLIGHT (`classMove.ts`): for each source joining again in
 * another class, the class and surface it was asked in, whether its source left meanwhile, and the
 * generation its join collected — what the step that lands it reads (`classMoveSettle.ts`). Kept
 * beside the session, never on it: a session no material ever moved holds none, and one look tells
 * so.
 */
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { DrawSource } from '../../geometry/selection/drawSource.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import type { BlendCopy } from '../../geometry/cluster/blendCopyContract.ts'
import type { PlacementRows } from '../rows/rows.ts'
import { sourceSurface, type PageSurface } from '../../geometry/pages/surface.ts'
import { pagesBlend, rootBlends } from '../../geometry/selection/collectBlend.ts'
import { rootRankOfRow } from '../update.ts'

/** The class a source asks: drawn blended or not, and the surface it wears — what a blended
 *  generation's copies are made with. */
type ClassWant = { blend: boolean; surface: PageSurface }

/** What a class move's join collected: its roots, one per row of `rows`, and its copies. */
export type Generation = {
  roots: ClusterRoot<PageRec>[]
  copies: readonly BlendCopy[]
  rows: PlacementRows
}

/** One source's class move in flight: what it was asked (`want`), whether the source left the
 *  session meanwhile (`left`), what its join collected, and the ask that moves it again where the
 *  last write wants another class (`again`). */
export type ClassMove = {
  want: ClassWant
  left: boolean
  generation?: Generation
  again(): void
}

const moves = new WeakMap<WebgpuPagesRuntime, Map<DrawSource, ClassMove>>()

/** The moves `rt` has in flight, the table made at the first. */
export function classMovesOf(rt: WebgpuPagesRuntime) {
  let held = moves.get(rt)
  if (!held) moves.set(rt, (held = new Map()))
  return held
}

/** The moves `rt` has in flight, none for a session no material moved. */
export const pendingClassMoves = (rt: WebgpuPagesRuntime) => moves.get(rt)

/** The class `source` asks now: blended where its primitive or the surface it wears draws so
 *  (`pagesBlend`); none for a source whose primitive the session does not hold. */
export function wantOf(rt: WebgpuPagesRuntime, source: DrawSource): ClassWant | undefined {
  const primitive = rt.setup.collector.primitiveOf({
    meshes: source.mesh,
    primitives: source.primitives,
  })
  if (!primitive) return undefined
  const surface = sourceSurface(source)
  return { blend: pagesBlend(primitive, surface), surface }
}

/** Whether two asks are one: the same class, and a blended one the same surface, which its
 *  copies wear — an opaque generation reads its surface off its records wherever it changes. */
export const sameWant = (held: ClassWant, asked: ClassWant | undefined) =>
  !!asked && held.blend === asked.blend && (!held.blend || held.surface === asked.surface)

/** Whether `root`'s generation draws as `asked`: its class, and the surface it was collected
 *  with (`ClusterRoot.worn`). */
export const drawsAsWanted = (root: ClusterRoot<PageRec>, asked: ClassWant | undefined) =>
  sameWant({ blend: rootBlends(root), surface: root.worn!.surface }, asked)

/** The live root of `rows`' first row: the generation the session draws its source in now — a
 *  retired one reads no row (`ClusterRoot.retired`) —; none before its source joined. */
export function liveRoot(rt: WebgpuPagesRuntime, rows: PlacementRows) {
  const roots = rt.layout.selectionRoots
  return roots[rootRankOfRow(roots, rows, 0)] as ClusterRoot<PageRec> | undefined
}

/** Says by name, on the engine's diagnostic channel, that `source` keeps the pass it draws in:
 *  the session refused it the other, for `reason`. */
export function tellClassKept(rt: WebgpuPagesRuntime, source: DrawSource, reason: string) {
  rt.diag.engineDiagnostic(
    'material-class-move',
    'A material moved between the opaque and blended passes: these drawables keep their pass',
    { mesh: source.mesh, primitive: source.primitives ?? 0, reason },
  )
}
