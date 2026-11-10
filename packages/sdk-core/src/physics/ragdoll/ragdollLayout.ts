/**
 * The ragdolls' word layouts, shared with `packages/physics-jolt-wasm/src/ragdoll.cpp`; part of
 * `PHYSICS_LAYOUT_VERSION` (`../layout.ts`), which a change here bumps.
 *
 * A ragdoll's parts are bodies: each holds a body slot of the page (its engine id), so its
 * contacts, the scene queries and the budget name it as any body's; a REMOVE of any part takes the
 * whole ragdoll out, its other slots then waiting for their own REMOVE as a refused body's do.
 */

/**
 * How a ragdoll moves (RAGDOLL_DRIVE): its parts follow the animation, kinematic; they are driven
 * toward it by their joints' motors and a hold in the world, simulated; they are a plain ragdoll;
 * or they lie still and asleep (a limp ragdoll the page's level of detail let go of).
 */
export const RAGDOLL_MODE = { animated: 0, active: 1, limp: 2, asleep: 3 } as const

/** What a part is in a body (`RagdollRole`), by number: the module's reflexes find the pelvis,
 *  the legs, the arms and the head by it (`ragdollReflexes.cpp`). */
export const RAGDOLL_ROLE = {
  pelvis: 0,
  spine: 1,
  chest: 2,
  neck: 3,
  head: 4,
  upperArm: 5,
  lowerArm: 6,
  hand: 7,
  thigh: 8,
  calf: 9,
  foot: 10,
  other: 11,
} as const

/**
 * Words of RAGDOLL before its parts: `op, id, part count, filter, owner` — the ragdoll's id (a slot
 * and its generation, as a vehicle's), the filter its parts are made with (`FILTER_WORDS`), and
 * the collision group of its model, never `NO_INDEX`: no part meets a static body of that group
 * (ADD's `owner`), the skin at rest an older cook held as its model's ground.
 */
export const RAGDOLL_WORDS = 5
/**
 * Words of one part of RAGDOLL: `engine id, parent part (NO_INDEX for the root), mass, radius, half
 * height, centre x, y, z, rotation x, y, z, w` — its body slot and its capsule in its bone's frame
 * —, then its joint as two frames, `position, twist axis, plane axis` in its parent part's frame
 * and the same in its own, `normal half cone, plane half cone, twist min, twist max`, then its
 * frame at rest in the model (`px, py, pz, qx, qy, qz, qw`) and its frame now in the world, then
 * its role (`RAGDOLL_ROLE`, a word) and its side (-1 left, 0 middle, 1 right). A part's frame is
 * its bone's without its scale; lengths in metres, angles in radians.
 */
export const RAGDOLL_PART_WORDS = 50
/** The word each field of a RAGDOLL part is at: `capsule` its radius, then its half height, centre
 *  and rotation; each joint frame its position, then its two axes. */
export const RAGDOLL_PART_AT = {
  engine: 0,
  parent: 1,
  mass: 2,
  capsule: 3,
  jointOnParent: 12,
  jointOnPart: 21,
  limits: 30,
  rest: 34,
  now: 41,
  role: 48,
  side: 49,
} as const

/**
 * Words of RAGDOLL_DRIVE before its parts: `op, id, mode, part count`, then the strengths of the
 * reflexes the module runs (`RAGDOLL_REFLEX`, floats from 0 to 1); then per part
 * `RAGDOLL_DRIVE_PART_WORDS` floats: `muscle, hold, kinematic` — its joint motor's strength (0:
 * none), its hold toward its target in the world (0 to 1), and whether the animation moves it (1)
 * rather than the simulation (0). What the page asks; the module's controller turns it into each
 * step's drive: the pose follower, or the reflexes when one of them is above 0.
 */
export const RAGDOLL_DRIVE_WORDS = 9
/** The word each reflex's strength is at in RAGDOLL_DRIVE, past its head's four: the get-up is
 *  the page's (`ragdollGetUp.ts`), the others the module's (`ragdollReflexes.h`). */
export const RAGDOLL_REFLEX = {
  balance: 4,
  brace: 5,
  protectHead: 6,
  writhe: 7,
  stagger: 8,
} as const
/** The reflexes' floats in RAGDOLL_DRIVE, between its head's four words and its parts. */
export const RAGDOLL_REFLEX_FLOATS = RAGDOLL_DRIVE_WORDS - RAGDOLL_REFLEX.balance
export const RAGDOLL_DRIVE_PART_WORDS = 3

/**
 * Words of RAGDOLL_POSE before its parts: `op, id, part count, steps`; then per part its target,
 * the animated frame in the world (`PART_POSE_WORDS`), reached evenly over the next `steps` fixed
 * steps (the frame's own, at least 1).
 */
export const RAGDOLL_POSE_WORDS = 4
/** Words of a part's frame in a pose or a state: `x, y, z, qx, qy, qz, qw`. */
export const PART_POSE_WORDS = 7

/**
 * The ragdolls' state after a step (`jolt_ragdolls`): per ragdoll `id, part count, status`, then
 * each part's frame in the world (`PART_POSE_WORDS`). A ragdoll the animation moves is never
 * written; a simulated one while it moves, and as it comes to rest.
 */
export const RAGDOLL_STATE_WORDS = 3
/** The bits of a ragdoll state's `status`: every part asleep; its root fallen below half its
 *  standing height under where the animation holds it; then the reflexes' — stepping to catch its
 *  balance (from its first step until it stands still again), its balance lost (until the
 *  animation takes it back), a hand braced on the ground in its fall, at rest after its fall
 *  (relaxed: it may get up), and lying face down then. */
export const RAGDOLL_STATUS = {
  asleep: 1,
  fallen: 2,
  stumbling: 4,
  lost: 8,
  braced: 16,
  rested: 32,
  faceDown: 64,
} as const
