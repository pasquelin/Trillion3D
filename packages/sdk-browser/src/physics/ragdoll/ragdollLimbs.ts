/**
 * A ragdoll's limbs through a get-up's blend (`ragdollPose.ts` blendTargets). The blend turns each
 * bone between where its body lay and where its clip holds it in its parent's frame, on its shorter
 * arc, composed down the body: a hand, swung by every turn above it, sweeps an arc nothing keeps
 * out of the ground — both ends of its way clear of it, half way it may point straight down through
 * the floor. Nor does the module raise it: a part held under its clip's floor is read as the clip's
 * own planting (`ownDepth`, `ragdollGrounded.cpp`).
 *
 * So each point of a limb (`limbsOf`) but its root has a floor: the blend of the heights of where
 * it lay and where its clip holds it — no ground read. Where it lay is kept in the frame its pose
 * is drawn under, the world of the bones' top parent (`ragdollPose.ts` `world`), as the blend keeps
 * its snapshot: that pose follows the model as it stands each frame — let down, carried, turned in
 * its blend, borne by a lift —, and so does where it lay; kept in the world, it would stay behind,
 * each limb swung by as far as the model went. Brought into the world at each call, its heights are
 * read there: a tilted model's floors hold too. A point the blend sends under its floor is swung
 * onto it about the point above it (`swing`), the link between them turned whole with all it
 * carries, and each point below then to the higher of its floor and the height the blend drew it
 * at (`keepOver`): an elbow lifted, its hand left where the blend planted it. Nothing is solved: a
 * link keeps its length, and a point swings on its own level way from its pivot, pushed away from
 * the body's centre by as far as the swing moves its height — the way of a link straight under its
 * pivot, which has none of its own, and of an arm swung in the plane across its spine, which goes
 * round its shoulder toward its head instead of leaping from one side to the other. Each swing is
 * none at its floor: the limb takes and leaves the blend's pose without a jump, and nothing is
 * kept from a frame to the next. A part torn off is a body of its own (`heldOf`). Nothing a frame
 * allocates.
 */
import { rotateByQuaternion } from '../../../../math/src/quaternion/quaternion.ts'
import { clamp, lerp } from '../../../../math/src/scalar/reals.ts'
import {
  addScaledVector3,
  addVector3,
  distanceVector3,
  dotVector3,
  length2,
  lengthVector3,
  subVector3,
} from '../../../../math/src/vector/vector.ts'
import { pointInto, pointOutOf, turnAbout, type Frame } from './ragdollFrames.ts'
import { bitAt } from './ragdollParts.ts'
import type { RagdollRig } from './ragdollRig.ts'

/** A limb of a rig (`limbsOf`), a chain of parts from its top: their ranks, their bones, the bone
 *  each one's hangs from, and the bones each one carries, its own first — its link, turned whole —;
 *  its last part's capsule tip in that part's frame, at the rig's scale (`tipOf`); where each of
 *  its points but its root lay (`layLimbs`), in the frame of the bones' top parent its pose is
 *  drawn under — the blend draws its snapshot there, under the model as it stands now, and where it
 *  lay goes with it —; and the height asked of each of those points through a call (`keepOver`). */
export interface Limb {
  readonly ranks: Int32Array
  readonly bones: Int32Array
  readonly hung: Int32Array
  readonly links: readonly Int32Array[]
  readonly tip: Float64Array
  readonly laid: readonly Float64Array[]
  readonly asked: Float64Array
}

/** Under this share of what it is measured against a length is none: what it points is rounding. */
const TINY = 1e-9

type AssetPart = RagdollRig['asset']['parts'][number]

/** Scratch: a vector; a point and the one above it; where its clip holds a point; where one is
 *  swung to; the unit level way from the body's centre to the limb's root; that centre. */
const moved = new Float64Array(3),
  below = new Float64Array(3),
  above = new Float64Array(3),
  held = new Float64Array(3),
  put = new Float64Array(3),
  away = new Float64Array(3),
  centre = new Float64Array(3)

/** The bones `bone` carries, itself first, in the rig's order — its parents first, so each one's
 *  parent is read before it. */
function carried(parentAt: Int32Array, bone: number) {
  const under = new Uint8Array(parentAt.length)
  const list: number[] = []
  for (let c = bone; c < parentAt.length; c++) {
    if (c !== bone && (parentAt[c] < 0 || !under[parentAt[c]])) continue
    under[c] = 1
    list.push(c)
  }
  return Int32Array.from(list)
}

/** The tip of `part`'s capsule farther from its joint, along its line, in its frame, at `scale`:
 *  a hand's end, a foot's, a forearm's with no hand of its own. */
function tipOf({ center, rotation, halfHeight, radius }: AssetPart, scale: number) {
  rotateByQuaternion(moved, rotation, 0, halfHeight + radius, 0)
  const sign = dotVector3(center, moved) < 0 ? -1 : 1
  return Float64Array.from(center, (v, i) => (v + sign * moved[i]) * scale)
}

/** The limbs of `rig`, each a chain: a part nothing hangs from and each part above it that carries
 *  one alone, up to one whose parent carries several — a chest, a pelvis: the trunk's, which the
 *  blend moves — or has none; a head on a chest is one alone. Its points, from its top: that
 *  part's joint, its root; each next part's joint; its last part's capsule tip (`tipOf`) — a
 *  hand's, a foot's, a forearm's with no hand —, each part the link to the next. */
export function limbsOf(rig: RagdollRig): readonly Limb[] {
  const { partAt, parentAt } = rig,
    { parts } = rig.asset
  const carries = new Int32Array(parts.length)
  for (const { parent } of parts) if (parent >= 0) carries[parent]++
  const limbs: Limb[] = []
  for (let leaf = 0; leaf < parts.length; leaf++) {
    if (carries[leaf] !== 0) continue
    const chain = [leaf]
    for (let up = parts[leaf].parent; up >= 0 && carries[up] === 1; up = parts[up].parent)
      chain.unshift(up)
    const bones = Int32Array.from(chain, (k) => partAt[k])
    limbs.push({
      ranks: Int32Array.from(chain),
      bones,
      hung: bones.map((c) => parentAt[c]),
      links: Array.from(bones, (c) => carried(parentAt, c)),
      tip: tipOf(parts[leaf], rig.scale),
      laid: Array.from(chain, () => new Float64Array(3)),
      asked: new Float64Array(chain.length),
    })
  }
  return limbs
}

/** Into `out`, point `i` of `limb` in `frames` (by bone of the rig): its part's joint, or past its
 *  last part that part's capsule tip. A part torn off (`torn`, a bit a part by its rank) is drawn
 *  where its body went: its joint is read from the link above, in the frame of the bone it hangs
 *  from, where `clip` (by bone) holds it there. */
function pointOf(
  limb: Limb,
  i: number,
  frames: readonly Frame[],
  clip: readonly Frame[],
  torn: number,
  out: Float64Array,
) {
  const { ranks, bones, hung, tip } = limb
  if (i === bones.length) {
    const { p, q } = frames[bones[i - 1]]
    rotateByQuaternion(out, q, tip[0], tip[1], tip[2])
    return void addVector3(out, out, p)
  }
  if (!bitAt(torn, ranks[i])) return void out.set(frames[bones[i]].p)
  pointInto(out, clip[hung[i]], clip[bones[i]].p)
  pointOutOf(out, frames[hung[i]], out)
}

/** How many of `limb`'s points past its root are held, its parts `torn` off (a bit a part by its
 *  rank): all, down to its tip; or down to the joint its first part torn off hung from — the far
 *  end of the link above, which still carries the body's —; none, its top torn off. A part torn
 *  off is a body of its own (`ragdollTear.cpp`): the link above turns its bones with it, a target
 *  nothing reads — the module drives none, the page draws it from its body. */
function heldOf({ ranks }: Limb, torn: number) {
  for (let i = 0; i < ranks.length; i++) if (bitAt(torn, ranks[i])) return i
  return ranks.length
}

/** Each of `limbs` as it lies in `frames` (by bone; the pose a draw leaves under `top`, the world
 *  of the bones' top parent, its parts `torn` off where their bodies went, `clip` the animation's):
 *  where each of its points but its root lies (`pointOf`), in `top`'s frame — the one end of their
 *  floors through a blend from there, which draws that pose under `top` as it stands each frame. */
export function layLimbs(
  limbs: readonly Limb[],
  frames: readonly Frame[],
  clip: readonly Frame[],
  top: Frame,
  torn: number,
) {
  for (let l = 0; l < limbs.length; l++) {
    const limb = limbs[l]
    for (let i = 1; i <= limb.ranks.length; i++) {
      pointOf(limb, i, frames, clip, torn, below)
      pointInto(limb.laid[i - 1], top, below)
    }
  }
}

/** Into `centre`, the body's centre in `frames` (by bone of `rig`): where its parts' joints stand,
 *  each weighed by its part's mass as the module runs it (`RagdollRig.masses`) — but those torn off
 *  (`torn`, a bit a part by its rank), which weigh nothing of the body's (`ragdollTear.cpp`). */
function centreOf({ partAt, masses }: RagdollRig, frames: readonly Frame[], torn: number) {
  centre.fill(0)
  let total = 0
  for (let k = 0; k < partAt.length; k++) {
    if (bitAt(torn, k)) continue
    const { p } = frames[partAt[k]],
      mass = masses[k]
    addScaledVector3(centre, p, mass)
    total += mass
  }
  for (let i = 0; i < 3; i++) centre[i] /= total
}

/** Into `away`, the unit level way from the body's centre to the limb's `root`: none for a root
 *  straight over or under that centre — within `TINY` of `length` —, which points no way. */
function awayFromCentre(root: Float64Array, length: number) {
  const x = root[0] - centre[0],
    z = root[2] - centre[2],
    far = length2(x, z)
  away.fill(0)
  if (!(far > TINY * length)) return
  away[0] = x / far
  away[2] = z / far
}

/** Into `put`, `point` swung about `pivot` to stand at `height`: as far from `pivot`, at the
 *  elevation that sets it there — straight over or under `pivot`, the nearest it comes, for a
 *  height past that distance —, on its own level way from `pivot` pushed along `away` by `push`,
 *  how far the swing moves its height. Asked its own height, it stays: no push, its own way and
 *  its own elevation. A point straight over or under `pivot` has no way of its own: the push's is
 *  its way. Pushed exactly onto `pivot`'s upright — its own level way toward the body's centre, as
 *  long as the push —, it keeps its own. Whether it is put: with no way at all — straight over or
 *  under `pivot`, nothing pushing it — it has none to swing out to. */
function swing(pivot: Float64Array, point: Float64Array, height: number) {
  const length = lengthVector3(subVector3(moved, point, pivot))
  if (!(length > 0)) return false
  const rise = clamp((height - pivot[1]) / length, -1, 1)
  const out = length * Math.sqrt(1 - rise * rise),
    push = Math.abs(length * rise - moved[1])
  let x = moved[0] + push * away[0],
    z = moved[2] + push * away[2],
    level = length2(x, z)
  if (!(level > TINY * length)) {
    x = moved[0]
    z = moved[2]
    level = length2(x, z)
  }
  const off = level > TINY * length
  if (!off && out > TINY * length) return false
  const share = off ? out / level : 0
  put[0] = pivot[0] + x * share
  put[1] = pivot[1] + length * rise
  put[2] = pivot[2] + z * share
  return true
}

/** `limb` of `rig` in `frames` (by bone, the blend's pose at `weight` of where it lay, its parts
 *  `torn` off) kept over its floors as far as it is held (`heldOf`): each the blend at `weight` of
 *  the height of where it lay, brought out of `top`'s frame as it stands now, and where `clip` (by
 *  bone) holds it. Each point is asked the higher of its floor and the height the blend drew it at,
 *  read before anything moves; none under, the limb is the blend's. Else, down the chain, a point
 *  off the height asked — sent under, or moved by a swing above — is swung there about the point
 *  above it (`swing`), its link turned with all it carries (`turnAbout`). Floors of two real poses
 *  of the same links, each lies within its link's reach of the one above, as the blend's points
 *  do: a pivot on its floor or over reaches the height asked; one sunk deeper leaves its point
 *  short, straight over or under it — each swing's elevation clamped. The body's centre is read
 *  once a call (`limbsOver`), by the first limb sent under: whether it is read (`centred`). */
function keepOver(
  limb: Limb,
  rig: RagdollRig,
  frames: readonly Frame[],
  clip: readonly Frame[],
  top: Frame,
  weight: number,
  torn: number,
  centred: boolean,
) {
  const { laid, asked, links } = limb,
    last = heldOf(limb, torn)
  let under = false
  for (let i = 1; i <= last; i++) {
    pointOf(limb, i, clip, clip, 0, held)
    pointOutOf(moved, top, laid[i - 1])
    const floor = lerp(held[1], moved[1], weight)
    pointOf(limb, i, frames, clip, torn, below)
    under ||= below[1] < floor
    asked[i - 1] = Math.max(below[1], floor)
  }
  if (!under) return centred
  if (!centred) centreOf(rig, frames, torn)
  for (let i = 1; i <= last; i++) {
    pointOf(limb, i - 1, frames, clip, torn, above)
    pointOf(limb, i, frames, clip, torn, below)
    if (i === 1) awayFromCentre(above, distanceVector3(below, above))
    if (below[1] !== asked[i - 1] && swing(above, below, asked[i - 1]))
      turnAbout(frames, links[i - 1], above, below, put)
  }
  return true
}

/** Each of `limbs` of `rig` in `frames` (by bone of the rig: the pose a get-up's blend draws under
 *  `top`, the world of the bones' top parent, at `weight` of where it lay, `layLimbs`) kept over
 *  its floors on its way to where `clip` (by bone) holds it (`keepOver`), its parts `torn` off (a
 *  bit a part by its rank) held down to the last part above its first torn off (`heldOf`). The
 *  body's centre is read from the blend's pose, once, before any limb is moved. */
export function limbsOver(
  limbs: readonly Limb[],
  rig: RagdollRig,
  frames: readonly Frame[],
  clip: readonly Frame[],
  top: Frame,
  weight: number,
  torn: number,
) {
  let centred = false
  for (let l = 0; l < limbs.length; l++)
    centred = keepOver(limbs[l], rig, frames, clip, top, weight, torn, centred)
}
