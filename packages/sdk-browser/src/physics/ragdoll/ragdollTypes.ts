/**
 * THE RAGDOLL OF A SKELETON, as a page and the editor hold it (`ragdoll.make()`, `model.ragdoll()`):
 * types alone, its code a family of its own fetched on first use (`ragdollCode.ts`), so a page with
 * no ragdoll downloads none of it.
 */
import type { CollisionOptions } from '../../../../sdk-core/src/physics/collisionChannels.ts'
import type {
  RagdollAsset,
  RagdollRole,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import type {
  RAGDOLL_EVENTS,
  RagdollMode,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollSpec.ts'
import type { Clip } from '../../../../sdk-core/src/world/animation/clip.ts'
import type { ColorInput } from '../../../../sdk-core/src/world/math/color.ts'
import type { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import type { Group, Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { XYZLike } from '../../../../sdk-core/src/world/math/likes.ts'
import type { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import type { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'

/** What a ragdoll tells (`Ragdoll.on`): a step taken to catch its balance (`'stumbled'`, once a
 *  stagger), its balance lost (`'lostBalance'`), a hand braced on the ground in its fall
 *  (`'braced'`), its root dropped below half its standing height under where the animation holds
 *  it (`'fallen'`), every part at rest while simulated (`'settled'`), and up again after its
 *  get-up (`'gotUp'`). */
export type RagdollEvent = (typeof RAGDOLL_EVENTS)[number]

/**
 * A ragdoll's reflexes, as NaturalMotion's Euphoria gives a body: each a strength from 0 (off) to
 * 1, several at once, run by the physics each step (`RAGDOLL_SCHEMA.reflexes` says each control
 * law). All at 0, a ragdoll is driven as plainly as before them, at the same cost.
 */
export interface RagdollReflexes {
  /** `'active'`: keeps its centre of mass over its feet — ankles, hips, then a step to where its
   *  momentum carries it —; past what a step catches, it loses its balance and falls. Its legs
   *  simulated (a blend above 0). @defaultValue 1 */
  balance: number
  /** Falling: reaches its hands for where it will strike, elbows soft. @defaultValue 1 */
  brace: number
  /** Falling head first, or hit on the head — by `hit`, or by a moving body striking it —: arms
   *  beside the head, chin down. @defaultValue 1 */
  protectHead: number
  /** Lying after its fall: weak motion about where it fell for up to three seconds, then it
   *  relaxes. @defaultValue 0.5 */
  writhe: number
  /** `'active'`, at rest after a fall of its own: gets up — sooner the stronger — through
   *  `getUpClips`, else in place, and is `'active'` again. @defaultValue 1 */
  getUp: number
  /** A hit makes the part struck and those hanging from it yield, and the balance steps to catch
   *  the push; a hard hit alone fells it. A moving body or vehicle striking a part is a hit too,
   *  once its blow would move what it struck at 0.5 m/s. @defaultValue 1 */
  stagger: number
}

/** The clips a ragdoll gets up by (`Ragdoll.getUpClips`), each played once from its first frame,
 *  which lies as the body does: from lying on its back, and from lying on its front. */
export interface RagdollGetUpClips {
  faceUp?: Clip
  faceDown?: Clip
}

/** The colours of a ragdoll's guides. */
export interface RagdollHelperColours {
  /** The capsules, orange by default. @defaultValue "#ff8800" */
  capsule?: ColorInput
  /** The joints' cones, sky blue by default. @defaultValue "#00ccff" */
  joint?: ColorInput
  /** The capsule or cone shown selected (`RagdollGuides.select`): Unreal's editor selection
   *  colour by default. @defaultValue "#18a0fb" */
  selected?: ColorInput
  /** The capsule or cone under the pointer (`RagdollGuides.hover`), not selected: the yellow of a
   *  hovered handle by default. @defaultValue "#ffff00" */
  hovered?: ColorInput
}

/** What a ragdoll's guides are made of: a part's capsule — its body —, or the cone of its joint to
 *  its parent part — its constraint. */
export type RagdollPickKind = 'capsule' | 'cone'

/** A part of a ragdoll's guides a ray met (`RagdollGuides.pick`), or the one shown selected or
 *  hovered. */
export interface RagdollPick {
  /** The part's rank in the asset. */
  readonly part: number
  /** Its capsule, or its joint's cone. */
  readonly kind: RagdollPickKind
  /** How far along the ray it was met, metres. */
  readonly distance: number
}

/** A ragdoll's guides (`helper.ragdoll`): the group the page adds to its scene, placed at each
 *  `update()` where the parts stand, picked and lit as the Physics Asset editor's are. */
export type RagdollGuides = Group & {
  /** Places each capsule and cone where its part stands now; a ragdoll's guides made again first
   *  when its asset changed (`setAsset`), its selection and hover kept where their parts are. */
  update(): void
  /** The capsule or cone `ray` (world) meets first — each capsule met exactly, a cone by its drawn
   *  surface, open at its base, a hidden one passed by —, as Unreal picks a body or a constraint by its hit
   *  proxy; `null` for none, and until the ragdoll family has arrived. */
  pick(ray: Ray): RagdollPick | null
  /** Shows `pick`'s capsule or cone selected (`colours.selected`), the one before given its colour
   *  back; `null` selects none. */
  select(pick: Pick<RagdollPick, 'part' | 'kind'> | null): void
  /** Shows `pick`'s capsule or cone under the pointer (`colours.hovered`) unless it is the one
   *  selected; `null` hovers none. */
  hover(pick: Pick<RagdollPick, 'part' | 'kind'> | null): void
}

/** How a ragdoll is made (`ragdoll.make(root, asset, options)`, `model.ragdoll(asset, options)`). */
export interface RagdollOptions {
  /** What its parts are to the other bodies and the scene queries; the `Ragdoll` profile by
   *  default: the physics body channel, the pawn and the visibility channel ignored, as Unreal's
   *  Ragdoll profile. @defaultValue {"profile": "Ragdoll"} */
  collision?: CollisionOptions
}

/** One part of a ragdoll: what drives it and how much of it is drawn, and where it stands. */
export interface RagdollPartControl {
  /** Its rank in `ragdoll.parts` and the asset's. */
  readonly index: number
  /** The rank of the bone it moves (`ModelBone.index`, `Skeleton.ranks`). */
  readonly bone: number
  /** What it is in the body: its part's role, as the asset's check took it. */
  readonly role: RagdollRole
  /** Its part's side: -1 on the body's left, 1 on its right, 0 on its middle. */
  readonly side: -1 | 0 | 1
  /** Its muscle in `'active'`: its joint's motor toward the animated pose — 1 holds its limb out
   *  against three times its weight —, and its share of the ragdoll's `hold`; 0 lets it hang.
   *  From 0 to 4. @defaultValue 1 */
  strength: number
  /** How much of its simulation is drawn, from 0 (the animation alone, exactly) to 1 (its body
   *  alone): Unreal's physics blend weight. In `'active'`, a part of blend 0 is moved by the
   *  animation, kinematic, and holds its children, which alone react to a hit — Unreal's bodies
   *  simulated below a bone. @defaultValue 1 */
  blend: number
  /** Where its body stands in the world now, at the frame's time — the animation's place for an
   *  `'animated'` ragdoll —: its bone's frame without its scale. Read only, rewritten each frame.
   */
  readonly position: Readonly<Vector3>
  readonly quaternion: Readonly<Quaternion>
}

/**
 * A skeleton's ragdoll: one capsule body a part (`RagdollAsset`), one swing-twist joint between a
 * part and its parent, in the world's physics while its root is in a world whose physics runs.
 * Its bones are posed through their own nodes, as a clip poses them: a clip keeps playing under
 * it, and what it draws is the clip's pose blended with the simulation, part by part; every
 * skinned mesh they bend follows on the GPU.
 */
export interface Ragdoll {
  /** The node it was made on: a compiled model, or the root of skinned meshes
   *  (`ragdoll.make`). Its contacts and the scene queries name it. */
  readonly model: Object3D
  /** The parts it is made of (`setAsset` swaps them), bound to its skeleton: each one's `bone` the
   *  rank there of the bone it names (`boneName`), or the one it gave. */
  readonly asset: RagdollAsset
  /** `'animated'`: kinematic, its parts follow the animation and push what they meet; `'active'`:
   *  driven toward the animation by its muscles and its `hold`, it reacts to hits and still looks
   *  animated; `'limp'`: a plain ragdoll. Set `'animated'` from another, it is back on the
   *  animation at once — its bodies put on the animated pose, still, its bones the animation's,
   *  neither fallen nor settled, a paused world's included —, as the Physics Asset editor's
   *  simulation stops (`recover` eases it back instead). @defaultValue "animated" */
  mode: RagdollMode
  /** Every part's muscle at once, a multiple of each one's `strength` (Unreal's physical
   *  animation strength multiplier). From 0 to 4. @defaultValue 1 */
  strength: number
  /** In `'active'`, how firmly its parts are held at the animation's place in the world: 1 stands
   *  as animated (Unreal's world-space physical animation); 0 leaves the muscles alone, which keep
   *  its shape but not its balance. Its `balance` reflex on, they are held about its own centre of
   *  mass instead, its feet carrying it. From 0 to 1. @defaultValue 1 */
  hold: number
  /** Its reflexes, live: `ragdoll.reflexes.balance = 0.5`; set whole, the fields given replace
   *  theirs (`ragdoll.reflexes = { getUp: 0 }`). Each from 0 to 1, a `RangeError` past it. */
  get reflexes(): RagdollReflexes
  set reflexes(values: Partial<RagdollReflexes>)
  /** The clips its get-up plays, by the side it lies on; `null`, or a side without one, gets up
   *  in place, its drawn pose blended into its animation. @defaultValue null */
  getUpClips: RagdollGetUpClips | null
  /** Its parts, by rank: made again by `setAsset`. */
  readonly parts: readonly RagdollPartControl[]
  /** The part of rank `index`, or the first of `role` on `side` (any side when left out); throws
   *  `RangeError` for none. */
  part(index: number): RagdollPartControl
  part(role: RagdollRole, side?: -1 | 0 | 1): RagdollPartControl
  /** `part` and every part that hangs from it (Unreal's `SetAllBodiesBelow…`), it first. */
  below(part: number | RagdollPartControl, includeSelf?: boolean): RagdollPartControl[]
  /** Pushes the part nearest `point` (world) by `impulse` (N·s, world) at that point; returns that
   *  part. A part moved by the animation takes none: an `'animated'` ragdoll is set `'active'` or
   *  `'limp'` first. */
  hit(point: XYZLike, impulse: XYZLike): RagdollPartControl
  /** Lets go: `'limp'`, its muscles slack, every part drawn as its blend asks — but for its fall's
   *  reflexes (`brace`, `protectHead`, `writhe`), which set to 0 leave a plain ragdoll. It stays
   *  down: only an `'active'` one gets up. */
  fall(): void
  /** Back to the animation over `seconds` (`'animated'`): the pose drawn now blends into the
   *  animation's, eased, and is the animation's exactly at the end. Where the model stands: a page
   *  getting up where the body lies moves its model there first (`parts[0].position`).
   *  @defaultValue 0.5 */
  recover(seconds?: number): void
  /** Whether it has fallen (`'fallen'`), until it stands within a quarter of its height again or is
   *  `'animated'`. */
  readonly fallen: boolean
  /** Whether every part rests (`'settled'`), until one moves again or it gets up. */
  readonly settled: boolean
  /** Whether the physics' level of detail let it go (`world.budget.physics.ragdolls`, beyond
   *  `world.physics.simulationRange`): an `'active'` one is then moved by the animation, a
   *  `'limp'` one lies still, asleep, until it is among the nearest again. */
  readonly demoted: boolean
  /** Hears `event`; returns what stops it. */
  on(event: RagdollEvent, listener: () => void): () => void
  /** Swaps its whole asset and makes it again where it stands — the Physics Asset editor's live
   *  edit, one call an undoable edit: its bodies and joints made again, each part on a bone a part
   *  moved before keeping that part's frame, strength and blend, a part on another bone hanging
   *  from the part above it as the animation holds it, and its mode, strength and hold kept.
   *  Throws `RangeError` as `ragdoll.make` does, the ragdoll left as it was. */
  setAsset(asset: RagdollAsset): void
  /** Leaves the physics, its bones given back to the animation; it is never made again. */
  dispose(): void
}
