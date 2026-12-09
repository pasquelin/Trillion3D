/**
 * THE CLASS MOVES A SESSION HAS IN FLIGHT (`classMove.ts`): for each source joining again in
 * another class, the class and surface it was asked in, whether its source left meanwhile, and the
 * generation its join collected — what the step that lands it reads (`classMoveSettle.ts`); and the
 * sources a write reached while their first join was on its way, asked again once they joined
 * (`askAtLanding`). Kept beside the session, never on it: a session no material ever moved holds
 * no move, and one look tells so; one that joins sources holds the set of those on their way.
 */
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { DrawSource } from '../../geometry/selection/drawSource.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import type { BlendCopy } from '../../geometry/cluster/blendCopyContract.ts'
import type { PlacementRows } from '../rows/rows.ts'
import { sourceSurface, type PageSurface } from '../../geometry/pages/surface.ts'
import { pagesBlend, rootBlends } from '../../geometry/selection/collectBlend.ts'
import { rootRankOfRow } from '../update.ts'
import { entryOf } from '../../../../math/src/sequence/counts.ts'

/** The class a source asks: drawn blended or not, and the surface it wears — what a blended
 *  generation's copies are made with. */
export type ClassWant = { blend: boolean; surface: PageSurface }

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
const newMoves = () => new Map<DrawSource, ClassMove>()

/** The moves `rt` has in flight, the table made at the first. */
export const classMovesOf = (rt: WebgpuPagesRuntime) => entryOf(moves, rt, newMoves)

/** The moves `rt` has in flight, none for a session no material moved. */
export const pendingClassMoves = (rt: WebgpuPagesRuntime) => moves.get(rt)

/** The primitive the session holds under `source`'s ranks in its manifest — the one its pages are
 *  collected from —, none where it holds none yet. */
export const sourcePrimitive = (rt: WebgpuPagesRuntime, source: DrawSource) =>
  rt.setup.collector.primitiveOf({ meshes: source.mesh, primitives: source.primitives })

/** The class `source` asks now: blended where its primitive or the surface it wears draws so
 *  (`pagesBlend`); none for a source whose primitive the session does not hold. */
export function wantOf(rt: WebgpuPagesRuntime, source: DrawSource): ClassWant | undefined {
  const primitive = sourcePrimitive(rt, source)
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

/** `source`'s rows are read by blend items while the generation it draws in blends
 *  (`PlacementRows.blended`), and by none once it draws in another class. */
export function followBlendedRows(rt: WebgpuPagesRuntime, source: DrawSource) {
  const rows = source.rows
  if (!rows) return
  const live = liveRoot(rt, rows)
  if (live && rootBlends(live)) rows.blended = true
  else delete rows.blended
}

/** The sources whose first join is on its way (`addWebgpuPlacements`): a write reaches them as it
 *  reaches those the session draws. Made at a session's first join. */
const joining = new WeakMap<WebgpuPagesRuntime, Set<DrawSource>>()
const newJoining = () => new Set<DrawSource>()

/** The sources of `rt` whose first join is on its way, the set made at the first. */
export const joiningOf = (rt: WebgpuPagesRuntime) => entryOf(joining, rt, newJoining)

/** The sources of `rt` whose first join is on its way, none for a session no source joined. */
export const sourcesJoining = (rt: WebgpuPagesRuntime): Iterable<DrawSource> =>
  joining.get(rt) ?? []

/** The sources a write reached before their roots joined — their records may be collected in the
 *  class they wore before it —, each with the ask that moves it once they did. */
const asks = new WeakMap<WebgpuPagesRuntime, Map<DrawSource, () => void>>()
const newAsks = () => new Map<DrawSource, () => void>()

/** `source` is asked again (`ask`) in the step its roots join (`askLanded`). */
export function askAtLanding(rt: WebgpuPagesRuntime, source: DrawSource, ask: () => void) {
  entryOf(asks, rt, newAsks).set(source, ask)
}

/** `source` left, or its join was refused: no ask of it waits any more. */
export const forgetLandingAsk = (rt: WebgpuPagesRuntime, source: DrawSource) =>
  void asks.get(rt)?.delete(source)

/** The step that joins roots (`../webgpuGrownCut.ts`): each source a write reached before its
 *  roots joined, drawn now, is asked again where the last write wants it. None, in one look, while
 *  no write met a join. */
export function askLanded(rt: WebgpuPagesRuntime) {
  const held = asks.get(rt)
  if (!held?.size) return
  for (const [source, ask] of held) {
    if (!source.rows || !liveRoot(rt, source.rows)) continue
    held.delete(source)
    ask()
  }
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
