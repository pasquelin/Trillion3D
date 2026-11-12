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
import type { RAGDOLL_ROLE } from './ragdollLayout.ts'
import type { RagdollTuningPatch } from './ragdollTuning.ts'

/** Three numbers: a point or a direction. */
export type RagdollVector = readonly number[]

/** What a part is in a body (`RAGDOLL_ROLE`'s names): the reflexes find the pelvis, the head, the
 *  hands and the feet by it. A tail's parts (`'tail'`), a wing's (`'wing'`) and an animal's front
 *  and hind legs' (`'foreLeg'`, `'hindLeg'`) — each limb a chain of parts of its role, from the
 *  body out — are read by no reflex: the asset compiler gives them their kind's joints. `'other'`
 *  for a part no role names (a cape, an animal's trunk): simulated, read by no reflex. */
export type RagdollRole = keyof typeof RAGDOLL_ROLE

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
  /** How far the part swings about `n = twistAxis × planeAxis` either way from its swing cone's
   *  middle, radians — its twist axis toward `planeAxis` —: the cone's half angle in that turn,
   *  its middle moved by `normalCentre`. From 0 to π. */
  readonly normalHalfCone: number
  /** How far the part swings about `planeAxis` either way from its swing cone's middle, radians —
   *  its twist axis toward `planeAxis × twistAxis` —: the cone's half angle in that turn, its
   *  middle moved by `planeCentre`. From 0 to π. */
  readonly planeHalfCone: number
  /** The least turn of the part about `twistAxis`, radians, counted from its swing cone's middle.
   *  From -π to π. */
  readonly twistMin: number
  /** The most turn of the part about `twistAxis`, radians, counted from its swing cone's middle;
   *  not below `twistMin`. From -π to π. */
  readonly twistMax: number
  /** Where the swing cone's middle stands from the rest pose, radians, its turn about
   *  `planeAxis` — the turn `planeHalfCone` swings about, its twist axis toward
   *  `planeAxis × twistAxis` —: the part at the cone's middle is the part at rest turned by
   *  `R(planeAxis, planeCentre) · R(n, normalCentre)`, `n = twistAxis × planeAxis`, the right turn
   *  first, in its bone frame at rest; its twist range is counted from there. A knee that bends
   *  140° one way and none the other is a cone of 70° whose middle is 70° into its bend, as
   *  Unreal's constraint offsets its frame (`AngularRotationOffset`). From -π to π, the cone
   *  within a half turn of the rest pose. @defaultValue 0 */
  readonly planeCentre?: number
  /** The swing cone's middle's turn about `n = twistAxis × planeAxis`, radians — the turn
   *  `normalHalfCone` swings about, its twist axis toward `planeAxis` —, applied before
   *  `planeCentre`'s (`R(planeAxis, planeCentre) · R(n, normalCentre)`). From -π to π, the cone
   *  within a half turn of the rest pose. @defaultValue 0 */
  readonly normalCentre?: number
  /** Its soft limit, Unreal's soft constraint: left out, the limits
   *  alone stop it, hard. */
  readonly soft?: RagdollSoftLimit
}

/** A joint's soft limit: within `margin` radians of its swing cone's edge or of a twist limit, a
 *  spring of `frequency` Hz and `damping` ratio — on what hangs from the joint — turns it back
 *  across that edge, so a limb slows into its limit rather than striking it. The limits
 *  themselves stay hard; a cone or a twist held locked (under half a degree) has none to soften. */
export interface RagdollSoftLimit {
  /** How far before its swing cone or a twist limit the spring begins, radians: above 0, up to
   *  π; one wider than half the joint's narrowest free range acts as that half. */
  readonly margin: number
  /** The spring's frequency, Hz: above 0, up to 30. */
  readonly frequency: number
  /** The spring's damping ratio, 1 critical: from 0 to 4. */
  readonly damping: number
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
  /** The capsule's radius in metres. */
  readonly radius: number
  /** Half the length of the capsule's cylinder, its caps excluded; 0 makes a sphere. */
  readonly halfHeight: number
  /** Its mass, in kilograms. */
  readonly mass: number
  /** The joint to its parent part; the root's is read by nothing. */
  readonly joint: RagdollJoint
}

/** A model's ragdoll: its parts, parents first, the root first of all, and what fits its
 *  behaviours to this body where it differs from the defaults (`RAGDOLL_TUNING`). */
export interface RagdollAsset {
  /** The body's parts, parents first, the root first of all. */
  readonly parts: readonly RagdollPart[]
  /** The changes to the default tuning this body needs, where it differs from the defaults. */
  readonly tuning?: RagdollTuningPatch
}
