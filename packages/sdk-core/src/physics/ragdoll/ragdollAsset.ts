/**
 * A RAGDOLL'S PARTS, as a compiled model carries them — Unreal's Physics Asset: a capsule for each
 * bone that counts, the joint to its parent part with its limits, its mass, and its role in a body,
 * which the reflexes read (pelvis, spine, head, arms, legs). The compiler fits them to the skin
 * (`packages/asset-compiler-rust`); a page or the editor may write its own; the physics builds Jolt's
 * ragdoll from them (`JPH::RagdollSettings`, one swing-twist constraint a joint).
 *
 * Frames: a part's capsule and joint stand in its bone's frame at rest (`ModelBone`, the rest pose
 * the model's skeleton keeps), in metres; angles in radians. That frame is the bone's position and
 * turn in the model at rest without its scale, in metres at model scale 1; the model's own scale
 * applies on top. The contract the compiler writes and the physics reads: both sides change it
 * together.
 *
 * Its types are JSON's, as a file holds them — a role a string, a side a number, a vector a list of
 * numbers —, so an asset read from a file or copied through JSON (`JSON.parse(JSON.stringify(asset))`)
 * is one as it stands: the engine checks every value before it makes or swaps a ragdoll
 * (`checkRagdollAsset`, `ragdoll.check`), never the type system, as Unreal's Physics Asset editor
 * validates the bodies it loads.
 */

/** Three numbers: a point or a direction. */
export type RagdollVector = readonly number[]

/** What a part is in a body: the reflexes find the pelvis, the head, the hands and the feet by it.
 *  `'other'` for a part no role names (a tail, a cape): simulated, read by no reflex. */
export type RagdollRole =
  | 'pelvis'
  | 'spine'
  | 'chest'
  | 'neck'
  | 'head'
  | 'upperArm'
  | 'lowerArm'
  | 'hand'
  | 'thigh'
  | 'calf'
  | 'foot'
  | 'other'

/** The joint that holds a part to its parent part: a swing-twist joint, as Unreal's constraint
 *  and Jolt's `SwingTwistConstraint` are. Twist turns the part about `twistAxis`, within
 *  [`twistMin`, `twistMax`]; swing tilts the twist axis within an elliptic cone, `planeHalfCone`
 *  about `planeAxis` and `normalHalfCone` about the axis normal to both. */
export interface RagdollJoint {
  /** Where the joint stands, in the part's bone frame at rest: usually the bone's own origin. */
  readonly position: RagdollVector
  /** The axis the part twists about, unit length, in the part's bone frame at rest. */
  readonly twistAxis: RagdollVector
  /** A unit axis normal to `twistAxis`, in the part's bone frame at rest. */
  readonly planeAxis: RagdollVector
  readonly normalHalfCone: number
  readonly planeHalfCone: number
  readonly twistMin: number
  readonly twistMax: number
}

/** One body of a ragdoll: a capsule moving with one bone of the model's skeleton. */
export interface RagdollPart {
  /** The skeleton rank of the bone it moves (`ModelBone.index`): what it is bound by when it names
   *  none (`boneName`). */
  readonly bone: number
  /** The name of the bone it moves: what it is bound by on any skeleton, whatever rank the bone
   *  has there — a file saved again ranks its nodes anew —, as Unreal's body names its bone
   *  (`BoneName`). Left out, `bone` alone binds it. */
  readonly boneName?: string
  /** The part it hangs from, by its rank in `parts`, always before it; -1 for the root. */
  readonly parent: number
  /** What it is in a body: a `RagdollRole`'s name. */
  readonly role: string
  /** -1 on the body's left, 1 on its right, 0 on its middle. */
  readonly side: number
  /** The capsule's centre, in the bone's frame at rest. */
  readonly center: RagdollVector
  /** The capsule's turn in the bone's frame at rest, a unit quaternion (x, y, z, w): its axis is
   *  the turned y. */
  readonly rotation: readonly number[]
  readonly radius: number
  /** Half the length of the capsule's cylinder, its caps excluded; 0 makes a sphere. */
  readonly halfHeight: number
  /** Its mass, in kilograms. */
  readonly mass: number
  /** The joint to its parent part; the root's is read by nothing. */
  readonly joint: RagdollJoint
}

/** A model's ragdoll: its parts, parents first, the root first of all. */
export interface RagdollAsset {
  readonly parts: readonly RagdollPart[]
}
