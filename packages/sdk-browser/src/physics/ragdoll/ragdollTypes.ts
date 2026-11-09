/**
 * THE RAGDOLL OF A MODEL, as a page and the editor hold it (`model.ragdoll()`): types alone, its
 * code a family of its own fetched on first use (`ragdollCode.ts`), so a page with no ragdoll
 * downloads none of it.
 */
import type { CollisionOptions } from '../../../../sdk-core/src/physics/collisionChannels.ts'
import type {
  RagdollAsset,
  RagdollPart,
  RagdollRole,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import type { RagdollMode } from '../../../../sdk-core/src/physics/ragdoll/ragdollSpec.ts'
import type { ColorInput } from '../../../../sdk-core/src/world/math/color.ts'
import type { XYZLike } from '../../../../sdk-core/src/world/math/likes.ts'
import type { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import type { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { LoadedModel } from '../../session/world/models/loadedModel.ts'

/** What a ragdoll tells (`Ragdoll.on`): its root dropped below half its standing height under
 *  where the animation holds it (`'fallen'`); every part came to rest while simulated
 *  (`'settled'`). */
export type RagdollEvent = 'fallen' | 'settled'

/** The colours of a ragdoll's guides. */
export interface RagdollHelperColours {
  /** The capsules, orange by default. @defaultValue "#ff8800" */
  capsule?: ColorInput
  /** The joints' cones, sky blue by default. @defaultValue "#00ccff" */
  joint?: ColorInput
}

/** How a ragdoll is made (`model.ragdoll(asset, options)`). */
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
  /** The rank of the bone it moves (`ModelBone.index`). */
  readonly bone: number
  readonly role: RagdollRole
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
 * A model's ragdoll: one capsule body a part (`RagdollAsset`), one swing-twist joint between a
 * part and its parent, in the world's physics while the model is in a world whose physics runs.
 * Its bones are posed through the model's own nodes, as a clip poses them: a clip keeps playing
 * under it, and what it draws is the clip's pose blended with the simulation, part by part.
 */
export interface Ragdoll {
  readonly model: LoadedModel
  /** The parts it is made of (`setPart` replaces one). */
  readonly asset: RagdollAsset
  /** `'animated'`: kinematic, its parts follow the animation and push what they meet; `'active'`:
   *  driven toward the animation by its muscles and its `hold`, it reacts to hits and still looks
   *  animated; `'limp'`: a plain ragdoll. @defaultValue "animated" */
  mode: RagdollMode
  /** Every part's muscle at once, a multiple of each one's `strength` (Unreal's physical
   *  animation strength multiplier). From 0 to 4. @defaultValue 1 */
  strength: number
  /** In `'active'`, how firmly its parts are held at the animation's place in the world: 1 stands
   *  as animated (Unreal's world-space physical animation); 0 leaves the muscles alone, which keep
   *  its shape but not its balance. From 0 to 1. @defaultValue 1 */
  hold: number
  /** Its parts, by rank. */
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
  /** Lets go: `'limp'`, its muscles slack, every part drawn as its blend asks. */
  fall(): void
  /** Back to the animation over `seconds` (`'animated'`): the pose drawn now blends into the
   *  animation's, eased, and is the animation's exactly at the end. Where the model stands: a page
   *  getting up where the body lies moves its model there first (`parts[0].position`).
   *  @defaultValue 0.5 */
  recover(seconds?: number): void
  /** Whether it has fallen (`'fallen'`), until it stands within a quarter of its height again or is
   *  `'animated'`. */
  readonly fallen: boolean
  /** Whether every part rests (`'settled'`), until one moves again. */
  readonly settled: boolean
  /** Whether the physics' level of detail let it go (`world.budget.physics.ragdolls`, beyond
   *  `world.physics.simulationRange`): an `'active'` one is then moved by the animation, a
   *  `'limp'` one lies still, asleep, until it is among the nearest again. */
  readonly demoted: boolean
  /** Hears `event`; returns what stops it. */
  on(event: RagdollEvent, listener: () => void): () => void
  /** Replaces the fields `part` gives of part `index` and makes the ragdoll again where it stands
   *  — the Physics Asset editor's live edit. Throws `RangeError` as `model.ragdoll` does. */
  setPart(index: number, part: Partial<RagdollPart>): void
  /** Leaves the physics, its bones given back to the animation; it is never made again. */
  dispose(): void
}
