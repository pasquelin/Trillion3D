import { length3 } from '../../../../../math/src/vector/vector.ts'
import { halfCeilBits } from '../../../../../math/src/float/half.ts'
import { wgslConst, wgslFn } from '../../../../../math/src/wgsl/decl.ts'
import { wgslF32 } from '../../../../../math/src/wgsl/number.ts'
import { REACH_UNBOUNDED } from './placementTree.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { rootWritten } from '../../selection/rootsRevision.ts'
import type { ClusterRoot, PageRec } from '../../selection/types.ts'
import { MARK_BITS } from '../../../visibility/shader/castingMark.ts'
import { SPRITE_UNCULLED } from '../../../visibility/shader/spriteWgsl.ts'

/** THE MARK WORD A ROOT SENDS THE GPU CUT (`markWorld`): its `mark` with its deformation `reach`
 *  in the high sixteen bits — the smallest half float at or above it (`halfCeilBits`): a reach the
 *  GPU cut reads never below the one the CPU cut grows by —, as the cut reads it (`reachOf`). Every
 *  sender builds it here: a word without the reach would shrink a deformed root's bounds on the
 *  GPU. */
export const rootMark = ({ mark = 0, reach = 0 }: { mark?: number; reach?: number }) =>
  ((mark & 0xffff) | (halfCeilBits(reach) << 16)) >>> 0

/** The selection a root's mark word is sent to (`GpuSelection.markWorld`). */
type MarkSink = { markWorld(rank: number, mark: number): void }

/** THE ONE WRITER OF A ROOT'S REACH (`ClusterRoot.reach`), the sum of what its deformation moves a
 *  vertex (`deformReach`, `holdReach`), what its surfaces' offsets may (`offsetReach`,
 *  `holdOffsetReach`) and how far a sprite's quad turns past its bounds (`turnReach`,
 *  `holdTurnReach`): root `rank` reaches that far from where its pages are bounded, which the CPU
 *  cut reads there and the GPU cut in its mark word (`rootMark`), sent again only when it changes.
 *  Returns whether it changed. */
function sendReach(selection: MarkSink | undefined, rank: number, root: ClusterRoot<PageRec>) {
  const total = (root.deformReach ?? 0) + (root.offsetReach ?? 0) + (root.turnReach ?? 0)
  if (total === (root.reach ?? 0)) return false
  root.reach = total
  if (rank >= 0) rootWritten(rank)
  selection?.markWorld(rank, rootMark(root))
  return true
}

/**
 * @internal Read by `spriteReach.test.ts` beside its use here.
 * HOW FAR A SPRITE'S QUAD TURNS, BY AXIS OF ITS OWN SPACE: every raster turns it to face the camera
 * (`SPRITE_WGSL`), its corners at most `radius` from its origin in its plane, scaled by the lengths
 * of the world's first two axes — a ball about its origin in the world of `radius` times the
 * larger. Read back in its own space, that ball reaches along axis `a` its radius times row `a` of
 * the world's inverse: `out[a]`, written and answered. Infinite along every axis for a world with no
 * inverse, which no box holds. `world` is column-major, its linear part read alone; nothing here
 * allocates — a moved sprite asks this each time it moves.
 */
export function spriteTurnExtents(world: ArrayLike<number>, radius: number, out: Float64Array) {
  const ax = world[0]!,
    ay = world[1]!,
    az = world[2]!
  const bx = world[4]!,
    by = world[5]!,
    bz = world[6]!
  const cx = world[8]!,
    cy = world[9]!,
    cz = world[10]!
  // The inverse's rows are the crosses of the other two axes over the determinant: b × c, c × a,
  // a × b.
  const r0x = by * cz - bz * cy,
    r0y = bz * cx - bx * cz,
    r0z = bx * cy - by * cx
  const det = Math.abs(ax * r0x + ay * r0y + az * r0z)
  if (!(det > 0)) return out.fill(Infinity)
  const far = (radius * Math.max(length3(ax, ay, az), length3(bx, by, bz))) / det
  out[0] = far * length3(r0x, r0y, r0z)
  out[1] = far * length3(cy * az - cz * ay, cz * ax - cx * az, cx * ay - cy * ax)
  out[2] = far * length3(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx)
  return out
}

/** The extents `spriteTurnExtents` writes, held between calls. */
const extents = new Float64Array(3)

/**
 * @internal Read by `spriteReach.test.ts` beside its use here.
 * THE REACH OF A SPRITE'S TURN, the one number a root's mark carries (`rootMark`), which every cut,
 * the tree's leaves and the ray query grow its bounds by on every side: the least that takes the
 * cube of `radius` its pages are bounded by (`drawnSprite`) over every axis's extent
 * (`spriteTurnExtents`). 0 at a uniform scale, whose ball the cube holds; one number, so an axis
 * the cube already holds grows with the others — the transparent list grows its boxes by axis
 * (`spriteTurnBox`).
 */
export function spriteTurnReach(world: ArrayLike<number>, radius: number) {
  spriteTurnExtents(world, radius, extents)
  return Math.max(0, extents[0]! - radius, extents[1]! - radius, extents[2]! - radius)
}

/** The cube's half-width of the sprite bounded by `box` (six bounds flat, from `at`): its farthest
 *  bound from its origin. */
const cubeRadius = (box: ArrayLike<number>, at: number) => {
  let radius = 0
  for (let k = 0; k < 6; k++) radius = Math.max(radius, Math.abs(box[at + k]!))
  return radius
}

/** `box` (six bounds flat, from `at`), a sprite's cube, grown in place along each axis to hold its
 *  quad however it turns at `world` (`spriteTurnExtents`): no farther than the cube where it holds. */
export function spriteTurnBox(world: ArrayLike<number>, box: Float64Array, at = 0) {
  spriteTurnExtents(world, cubeRadius(box, at), extents)
  for (let a = 0; a < 3; a++) {
    box[at + a] = Math.min(box[at + a]!, -extents[a]!)
    box[at + 3 + a] = Math.max(box[at + 3 + a]!, extents[a]!)
  }
  return box
}

/** @internal Read by `spriteReach.test.ts` beside its use here.
 *  The turn reach of `root` at its world (`spriteTurnReach`): a sprite that shrinks with distance's,
 *  its radius its local cube's half-width; none for one kept on screen — no box bounds it, and no cut
 *  culls it (`SPRITE_UNCULLED`) — nor for any other root. */
export function turnReachOf(root: ClusterRoot<PageRec>) {
  const mark = root.mark ?? 0,
    box = root.localBox
  if (!(mark & MARK_BITS.sprite) || mark & SPRITE_UNCULLED || !box) return 0
  return spriteTurnReach(root.world.elements, cubeRadius(box, 0))
}

/** Root `rank`'s turn reach at its world as it stands (`turnReachOf`), sent to `selection` with its
 *  mark when the sum moved (`sendReach`): at its collection — no selection yet, its mark packed with
 *  it —, and each time its world moves. */
export function holdTurnReach(root: ClusterRoot<PageRec>, selection?: MarkSink, rank = -1) {
  root.turnReach = turnReachOf(root)
  return sendReach(selection, rank, root)
}

/** A reach that is not a number bounds nothing: unbounded, as the GPU's cap reads it
 *  (`casterReachWgsl`), so that it is one value to send and compare, not one that differs from
 *  itself each frame. */
const boundedReach = (reach: number) => (Number.isNaN(reach) ? Infinity : reach)

/** Root `rank`'s deformation moves a vertex up to `reach` this frame (`sendReach`). */
export function holdReach(rt: WebgpuPagesRuntime, rank: number, reach: number) {
  const root = rt.layout.selectionRoots[rank],
    held = boundedReach(reach)
  // The shadows' words of the placement hold the deformation's part alone (`rootWords.ts`), for the
  // maps that do not grow its bounds by the offsets' (`pagedShadowOffsetGrows`).
  if (root.deformReach !== held) rt.lights.mobility.touch(rank)
  root.deformReach = held
  return sendReach(rt.run.gpuSelection, rank, root)
}

/** Root `rank`'s offsets move a vertex up to `reach` (`sendReach`), in its units. */
export function holdOffsetReach(rt: WebgpuPagesRuntime, rank: number, reach: number) {
  const root = rt.layout.selectionRoots[rank]
  root.offsetReach = boundedReach(reach)
  return sendReach(rt.run.gpuSelection, rank, root)
}

/** Whether root `rank`'s offsets are held to move a vertex up to `reach` (`holdOffsetReach`). */
export const holdsOffsetReach = ({ offsetReach }: ClusterRoot<PageRec>, reach: number) =>
  offsetReach === boundedReach(reach)

/** The reach a mark word carries (`rootMark`), read in WGSL: infinite past every finite one. */
export const markReachWgsl = wgslFn(
  'markReach',
  [],
  'fn markReach(mark:u32)->f32{return unpack2x16float(mark).y;}',
)

/** A box that bounds nothing finite reaches every page: as large an extent as f32 clip math
 *  keeps. */
export const UNBOUNDED_EXTENT = 1e15

/** `UNBOUNDED_EXTENT` as a WGSL constant of the same name. */
export const UNBOUNDED_EXTENT_WGSL = wgslConst(
  'UNBOUNDED_EXTENT',
  [],
  `const UNBOUNDED_EXTENT:f32=${wgslF32(UNBOUNDED_EXTENT)};`,
)

/** A reach that bounds nothing (infinite, or not a number) as large as f32 clip math keeps
 *  (`UNBOUNDED_EXTENT`): the casters' and the descent's boxes of a placement are the same finite
 *  ones. */
export const casterReachWgsl = wgslFn(
  'casterReach',
  [UNBOUNDED_EXTENT_WGSL],
  'fn casterReach(reach:f32)->f32{return select(UNBOUNDED_EXTENT,reach,reach<UNBOUNDED_EXTENT);}',
)

/** Whether a mark word's reach is past every finite one (`REACH_UNBOUNDED`), read in WGSL. */
export const reachUnboundedWgsl = wgslFn(
  'reachUnbounded',
  [],
  `fn reachUnbounded(mark:u32)->bool{return (mark>>16u)>=${REACH_UNBOUNDED}u;}`,
)
