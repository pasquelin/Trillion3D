/**
 * The ragdolls' word layouts, shared with
 * `packages/physics-jolt-wasm/drivers/jolt/ragdoll/ragdoll.cpp`; part of `PHYSICS_LAYOUT_VERSION`
 * (`../layout.ts`), which a change here bumps.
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
/**
 * A bit over RAGDOLL_DRIVE's mode: an animated ragdoll set on its ground — its kinematic parts on
 * the animation's pose raised as one by what the world's ground asks over the ground its clip was
 * made on (RAGDOLL_POSE's `ground`): a part the clip holds on or under that ground asks the world's
 * ground's height over it, whatever its capsule's depth; one over it, what lies under it —, and
 * written back, the page drawing its bodies
 * (`packages/physics-jolt-wasm/drivers/jolt/ragdoll/ragdollGrounded.cpp`).
 * A get-up's (`ragdollGetUp.ts`): on flat ground with its model on it, its clip plays where its
 * author put it.
 */
export const RAGDOLL_GROUNDED = 256

/** What a part is in a body (`RagdollRole`), by number: the module's reflexes find the pelvis,
 *  the legs, the arms and the head by it (`ragdollReflexes.cpp`); a tail's, a wing's and an
 *  animal's legs' parts none of them reads. `other` the last. */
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
  tail: 11,
  wing: 12,
  foreLeg: 13,
  hindLeg: 14,
  other: 15,
} as const

/**
 * Words of RAGDOLL before its parts: `op, id, part count, filter, status` — the ragdoll's id (a
 * slot and its generation, as a vehicle's), the filter its parts are made with (`FILTER_WORDS`),
 * and the status it had (`RAGDOLL_STATUS`; 0 for a first make): made again where its bodies stood,
 * one that lay at rest — rested, or fallen and asleep — lies on at rest, its bodies asleep, its
 * fall's bits kept, nothing told again. Made again from a ragdoll the same commands let go of (a
 * part's `was`), the status that ragdoll had at its last step serves in its place.
 */
export const RAGDOLL_WORDS = 5
/**
 * Words of one part of RAGDOLL: `engine id, parent part (NO_INDEX for the root), mass, radius, half
 * height, centre x, y, z, rotation x, y, z, w` — its body slot and its capsule in its bone's frame
 * —, then its joint as two frames, `position, twist axis, plane axis`: in its parent part's frame,
 * the axes turned to the middle of its swing cone (`RagdollJoint.planeCentre`, `normalCentre`),
 * then in its own, the asset's; `normal half cone, plane half cone, twist min, twist max`; then its
 * frame at rest — its bone's below the bones' top parent, at the root's world scale, turned as that
 * parent stands in the world: its up the world's — (`px, py, pz, qx, qy, qz, qw`), its frame now
 * in the world, and where the animation holds it there — its target until a RAGDOLL_POSE: its frame
 * now, but for a ragdoll made again where its bodies stood —; then its role (`RAGDOLL_ROLE`, a
 * word) and its side (-1 left, 0 middle, 1 right), then its joint's soft limit, `margin, frequency,
 * damping` (`RagdollJoint.soft`; a margin of 0: none); then the engine id of the body it goes on
 * from — its bone's in the ragdoll the same commands let go of to make this one again where its
 * bodies stood (`setAsset`): its motion, and that ragdoll's mode, status and reflexes' phase, carried
 * on —, `NO_INDEX` for none: a first make, a bone that ragdoll had no body at, a part torn off — made
 * whole again, it moves as its parent does there; then its flesh's own mass, kg — the asset's, where
 * `mass` is what it is simulated at, held near its parent's along its chain (`partMasses`) —: what its
 * bone's thickness is read by (`fracture.density`). A part's frame is its bone's without its scale;
 * lengths in metres, angles in radians.
 */
export const RAGDOLL_PART_WORDS = 62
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
  target: 48,
  role: 55,
  side: 56,
  soft: 57,
  was: 60,
  flesh: 61,
} as const

/**
 * Words of RAGDOLL_DRIVE before its parts: `op, id, mode, part count`, then the strengths of the
 * reflexes the module runs (`RAGDOLL_REFLEX`, floats from 0 to 1) and its damping
 * (`RAGDOLL_DAMPING_AT`, four floats: `linear, angular, tumble, tumbleAbove`); then per part
 * `RAGDOLL_DRIVE_PART_WORDS` floats: `muscle, hold, kinematic` — its joint motor's strength (0:
 * none), its hold toward its target in the world (0 to 1), and whether the animation moves it (1)
 * rather than the simulation (0). What the page asks; the module's controller turns it into each
 * step's drive: the pose follower, or the reflexes when one of them is above 0.
 */
export const RAGDOLL_DRIVE_WORDS = 16
/** The word each reflex's strength is at in RAGDOLL_DRIVE, past its head's four: the get-up is
 *  the page's (`ragdollGetUp.ts`), the others the module's (`ragdollReflexes.h`). */
export const RAGDOLL_REFLEX = {
  balance: 4,
  brace: 5,
  protectHead: 6,
  writhe: 7,
  stagger: 8,
  teeter: 9,
  overWall: 10,
  windmill: 11,
} as const
/** The word RAGDOLL_DRIVE's damping starts at: `linear, angular` (each part's body, 1/s),
 *  `tumble` (the whole body's spin about its centre of mass, 1/s) and `tumbleAbove` (rad/s). */
export const RAGDOLL_DAMPING_AT = 12
/** RAGDOLL_DRIVE's floats between its head's four words and its parts: the reflexes, then the
 *  damping. */
export const RAGDOLL_DRIVE_FLOATS = RAGDOLL_DRIVE_WORDS - RAGDOLL_REFLEX.balance
export const RAGDOLL_DRIVE_PART_WORDS = 3

/**
 * Words of RAGDOLL_POSE before its parts: `op, id, part count, steps, ground`; then per part its
 * target, the animated frame in the world (`PART_POSE_WORDS`), reached evenly over the next `steps`
 * fixed steps (the frame's own, at least 1). `ground`, a float: the height along up of the ground
 * the pose's clip was made on, metres — the plane through its model's origin, where its author
 * stood it —, which a ragdoll set on its ground reads from that pose on (`RAGDOLL_GROUNDED`):
 * `RAGDOLL_NO_GROUND`, or any value that is no number of metres, for none.
 */
export const RAGDOLL_POSE_WORDS = 5
/** RAGDOLL_POSE's `ground` for a pose with no ground of its own: a plane under every part, which
 *  none is held under — set on its ground, each part is asked on the world's ground whole. */
export const RAGDOLL_NO_GROUND = -Infinity
/** Words of a part's frame in a pose or a state: `x, y, z, qx, qy, qz, qw`. */
export const PART_POSE_WORDS = 7

/**
 * The ragdolls' state after a step (`jolt_ragdolls`): per ragdoll `id, part count, status,
 * broken, torn` — the parts whose joint is broken (`RAGDOLL_TUNING.fracture`), then the parts torn
 * off (`RAGDOLL_TUNING.tear`), each a bit a part by its rank, its first 32 —, then each part's
 * frame in the world (`PART_POSE_WORDS`), a part torn off's its own body's. A ragdoll the
 * animation moves is never written but for one with a part torn off, which lies where it went: its
 * status then `torn` (and `asleep` once its bodies sleep) alone; a simulated one while it moves,
 * and as it comes to rest.
 */
export const RAGDOLL_STATE_WORDS = 5
/** The bits of a ragdoll state's `status`: every part asleep; fallen — its root below half its
 *  standing height under where the animation holds it (not on its knees after a shot), or lying
 *  after its fall, on the ground or still off its feet across what bears it — until it is back
 *  within a quarter of that height, no longer lying; then the reflexes' — stepping to catch its
 *  balance (from its first step until it stands still again), its balance lost (until the
 *  animation takes it back), a hand braced on the ground in its fall, at rest after its fall
 *  (relaxed: it may get up), and lying face down then; held back at a drop's edge (while it is),
 *  going over a low wall (from the wall met until it is past it), a hand gripping what `grab`
 *  reached for (while one does), and down on its knees after a shot (until it falls on or
 *  stands) —; then the left hand gripping and the right hand gripping, each while its own grip
 *  holds, and a hand reaching for a grab's point within its reach, gripping nothing yet, at the
 *  step the state is written after: a grip on its way; then an act shaping its motion
 *  (`RAGDOLL_ACT`: a lean held, a flinch until it is over), the body floating — nothing weighing on
 *  it —, hanging: off its feet, borne by its grips, by what lifts it — a lift's rope, a belt's
 *  straps —, or letting itself down into a seat until it is in it; pulled: a rope of a yank,
 *  a drag or a lift tied to a part of it, while that rope holds; broken: a joint of it
 *  broken (`RAGDOLL_TUNING.fracture`), until it is whole again; passive: a body with nothing to
 *  stand on — no thigh and calf on a side: a quadruped, a bird, a tail —, which never balances nor
 *  gets up, each other law asking for the parts it drives (`ragdollReflexes.h` law 13); and carried:
 *  asked `act('carried')`, borne off its feet by what carries it — another's hand, a strap, a
 *  stretcher that moves —, while it is: never fallen then (`ragdollActs.h` law 15); seated: asked
 *  `act('ride')`, its pelvis in its seat, while it is: never fallen nor hanging then (law 17); torn: a part of it torn off for good (`RAGDOLL_TUNING.tear`). */
export const RAGDOLL_STATUS = {
  asleep: 1,
  fallen: 2,
  stumbling: 4,
  lost: 8,
  braced: 16,
  rested: 32,
  faceDown: 64,
  teetering: 128,
  overWall: 256,
  gripping: 512,
  kneeling: 1024,
  leftGripping: 2048,
  rightGripping: 4096,
  reaching: 8192,
  acting: 16384,
  floating: 32768,
  hanging: 65536,
  pulled: 131072,
  broken: 262144,
  passive: 524288,
  carried: 1048576,
  seated: 2097152,
  torn: 4194304,
} as const

/**
 * RAGDOLL_TARGET, what a ragdoll's head or hands are asked to reach: `op, id, kind, hands, body,
 * x, y, z, strength, pull` — `kind` one of `RAGDOLL_TARGET`; `hands` the bits of `RAGDOLL_HAND`
 * (`on` unset lets the target go, of the hands named for a grab); `body` the engine id of the body
 * a grab's point is on (`NO_INDEX`: the world's), the point `x, y, z` in the world as the command
 * is taken — in that body's frame with `local` —, carried by that body after; `strength` the pull,
 * newtons, past which a grip lets go (0: none set — the hand holds what `RAGDOLL_TUNING.grip` lets
 * it), and `pull` how far the gripping arms bend to lift
 * the body, 0 to 1. A grab asked of a hand gripping that body within `grab.near` of its grip keeps
 * it, the strength and pull asked taken. A look reads the point alone; an aim the hands and the
 * point.
 */
export const RAGDOLL_TARGET_WORDS = 10
export const RAGDOLL_TARGET = { look: 0, aim: 1, grab: 2 } as const
/** The bits of RAGDOLL_TARGET's `hands`: the left one, the right one, whether the target is set
 *  (unset: let go), and whether a grab's point is in the frame of the body it names. */
export const RAGDOLL_HAND = { left: 1, right: 2, on: 4, local: 8 } as const

/**
 * RAGDOLL_WEAPON, what a hand aims with: `op, id, side, body, muzzle x, y, z, direction x, y, z,
 * support x, y, z, supported` — `side` 0 the left hand, 1 the right; `body` the engine id of the
 * body it holds, jointed to the hand by the page (`NO_INDEX`: none, the bare arm aims); in that
 * body's frame, the point its line of fire leaves from, the line's direction, and where the other
 * hand holds it when `supported` is 1.
 */
export const RAGDOLL_WEAPON_WORDS = 14

/**
 * RAGDOLL_SHOT, a bullet: `op, id, part, point x, y, z, impulse x, y, z, snap, spin, guts, knees,
 * look, arms` — the part struck by its rank, the point and the impulse (N·s) in the world, then
 * each reaction's strength from 0 to 1 (`RAGDOLL_SHOT`), and what the arms do
 * (`RAGDOLL_SHOT_ARMS`, a word).
 */
export const RAGDOLL_SHOT_WORDS = 15
export const RAGDOLL_SHOT_ARMS = { none: 0, wound: 1, brace: 2, windmill: 3, aim: 4 } as const

/**
 * RAGDOLL_TUNE, what fits a ragdoll's behaviours to its body: `op, id, count, 0`, then `count`
 * floats — every value of `RAGDOLL_TUNING` (`ragdollTuning.ts`) in its order, each length in
 * metres for this body (`scaledTuning`). Until one comes a ragdoll runs on the module's own table,
 * the defaults scaled for `RAGDOLL_REFERENCE_BODY`; a count that is not the table's is refused.
 */
export const RAGDOLL_TUNE_WORDS = 4

/**
 * RAGDOLL_LIMITS, each joint's limits of a made ragdoll set in place on its live joint — a
 * behaviour's change of them (`perform('limits')`, `'softLimits'`) —: `op, id, part count, 0`,
 * then per part its four limits and its soft limit as RAGDOLL gives them (`normal half cone, plane
 * half cone, twist min, twist max, margin, frequency, damping`; the root's read by none).
 * Its joints' frames and their cones' middles are kept, and its bodies, their motion and its grips; no
 * body is woken: a body at rest stays at rest, the limits holding once it wakes.
 * A count that is not the ragdoll's is refused.
 */
export const RAGDOLL_LIMITS_WORDS = 4
export const RAGDOLL_LIMITS_PART_WORDS = 7

/**
 * RAGDOLL_ACT, what a ragdoll is asked to do beyond its reflexes (`Ragdoll.act`): `op, id, act,
 * flags, body, part, x, y, z, weight, value` — `act` one of `RAGDOLL_ACT`; `flags` the bits of
 * `RAGDOLL_ACT_FLAG` (`on` unset lets the act go); `body` the engine id of the body it is about
 * (`NO_INDEX`: none) — what it leans toward, is pulled by —; `part` the rank of the part a force or
 * a pull is on (`NO_INDEX`: none); `x, y, z` a way across the world, or with `point` a point of it
 * — with a `body`, in that body's frame from its origin, carried by it —; `weight` how much
 * of it, from 0 to 1; and `value` the act's own number (`RAGDOLL_ACTS`), a length or a speed in
 * metres. An act the module's table lacks, or a part the ragdoll lacks, is refused.
 */
export const RAGDOLL_ACT_WORDS = 11
/** The acts by number, in the module's order (`ragdollActs.h`): an act is added at the end, as
 *  many as are needed (the module's `ActBits` grows a word every 64). */
export const RAGDOLL_ACT = {
  lean: 0,
  hipsLean: 1,
  forceLean: 2,
  crouch: 3,
  curl: 4,
  pedal: 5,
  circleArms: 6,
  shiver: 7,
  spasm: 8,
  flail: 9,
  sway: 10,
  flinch: 11,
  dodge: 12,
  force: 13,
  yank: 14,
  drag: 15,
  lift: 16,
  blast: 17,
  stream: 18,
  weightless: 19,
  recoil: 20,
  health: 21,
  avoid: 22,
  injuredArm: 23,
  injuredLeg: 24,
  fatigue: 25,
  giveWay: 26,
  friction: 27,
  afloat: 28,
  guard: 29,
  clutch: 30,
  strike: 31,
  oneLeg: 32,
  hop: 33,
  staggerWalk: 34,
  beam: 35,
  dangle: 36,
  mantle: 37,
  ladder: 38,
  wallSlide: 39,
  wallPush: 40,
  rise: 41,
  crawl: 42,
  carry: 43,
  pushPull: 44,
  throwObject: 45,
  catchObject: 46,
  swing: 47,
  carried: 48,
  holdHands: 49,
  carryBody: 50,
  grabAndThrow: 51,
  crowd: 52,
  swim: 53,
  bounce: 54,
  ride: 55,
  belt: 56,
} as const
/** The bits of RAGDOLL_ACT's `flags`: whether the act is set (unset: let go); the left side, the
 *  right one; whether `x, y, z` is a point rather than a way; whether its way is its own,
 *  changing by itself; and whether it is on its part's twin too, the same part of the other
 *  side. */
export const RAGDOLL_ACT_FLAG = {
  on: 1,
  left: 2,
  right: 4,
  point: 8,
  random: 16,
  twin: 32,
} as const

/**
 * RAGDOLL_JOINT_POSE, the pose a page asks of one part over what drives it
 * (`RagdollPartControl.pose`): `op, id, part, plane, normal, twist` — the part by its rank (never
 * the root, which no joint holds), then its turn about its joint's own axes, radians: about its
 * plane axis and about its normal (`twistAxis × planeAxis`) — one swing, their turns its
 * components —, and about its twist axis, as Jolt splits a joint's turn (`swing · twist`); all
 * three 0, none. Written when it changes, and anew for a ragdoll made again; a part the ragdoll
 * lacks is refused.
 */
export const RAGDOLL_JOINT_POSE_WORDS = 6

/**
 * RAGDOLL_COLLISION, what a made ragdoll's parts collide with, set in place while it lives
 * (`Ragdoll.collision`, `RagdollPartControl.collision`, `Ragdoll.selfCollision`,
 * `Ragdoll.struckBy`, `Ragdoll.on('struck')`): `op, id, part count, flags, struck by low, struck by
 * high`, then per part the id of its filter (`FILTER_WORDS`, defined before) — `flags` the bits of
 * `RAGDOLL_COLLISION_FLAG`; `struck by` the channels (a mask, two words, the low
 * first) whose moving bodies' blows its reflexes answer as hits (`contacts.cpp`). A part whose
 * filter changed is woken, and every body about it, from the next step on. A count that is not the
 * ragdoll's, or a filter not defined, is refused.
 */
export const RAGDOLL_COLLISION_WORDS = 6
/** The bits of RAGDOLL_COLLISION's `flags`: `self` keeps the parts of it apart that its make keeps
 *  apart (each from its parent and from those it overlaps at rest) and lets the others meet — unset,
 *  none of them meet —; `struck` writes each blow its reflexes answer as an event (`EVENT.struck`):
 *  unset, a ragdoll none listens to writes none. As made: `self` alone. */
export const RAGDOLL_COLLISION_FLAG = { self: 1, struck: 2 } as const
