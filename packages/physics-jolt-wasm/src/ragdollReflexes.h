// THE REFLEXES OF A RAGDOLL — a body that reacts as it falls instead of flopping — run as its
// controller (`RagdollController`, `ragdoll.h`) in every fixed step,
// before the bodies move: one phase at a time, each reflex a strength from 0 to 1, several blended.
// Unreal has no such thing; its PhysicalAnimation component is the drive they write into
// (`ragdollDrive.cpp`). Every value below is declared, or derived from the rig: its masses, its
// legs' and arms' lengths, its pendulum's height. Deterministic: the same commands and step give
// the same drive, bit for bit; nothing allocates past the make but a hand closing on a grip — its
// joint, and its place among what the rig carries (`ragdollGrab.cpp` grip) — and a pull's rope as
// it is tied (`ragdollActs.cpp` reel).
//
// CONTROL LAWS (c the centre of mass, v its velocity, g gravity, up against it, flat() the part of
// a vector across up, h the centre's height over the feet, ω = √(|g| / h)):
//
// 1. BALANCE (`ragdollBalance.cpp`), standing on simulated legs. The linear inverted pendulum and
//    its capture point (Pratt, Hof): ξ = flat(c) + flat(v) / ω. The ankles put the centre of
//    pressure at p = ξ + (ξ − r), r the animation's centre where the feet stand, held within the
//    support polygon of the planted feet (their footprints' hull, padded by their radius); past
//    it, the line of the ground's force goes on by d — the flywheel of Pratt et al. 2006 — while
//    the angular momentum about c that the trunk's bend about the hips (at `balance.hipSpeed`·
//    balance, `balance.hipSide` as far to its side, `balance.hipBack` back) and the arms' circling
//    (at the windmill's rate, about the axis it tips over and its way alone) take, read from the
//    parts' masses and shapes at the make, is not spent, Σ M·|g|·d·dt, d no more than the trunk's
//    torque charged for the stop that ends its turn, τ·(1 − e^(−ω·T)), T its bend's time, and the
//    arms' as they come up to speed (`WINDMILL_ACCEL`) give over M·|g|; ξ back within the feet, it
//    is given back as far as the soles can press it; the
//    ground then pushes the centre by a = ω²·(flat(c) − p − d), through a sole on it alone, which
//    drives ξ to r at the rate ω. The
//    animated pose is held around the real centre of mass — its parts' world holds aimed there
//    carry their weight and keep its shape but give the centre no horizontal force; off the
//    ground, what they change of its parts' momentum together is taken back from them all, its
//    centre's flight its own —, the legs
//    reach their planted ankles by two-bone IK (knees bending as the animation's) within
//    `balance.legReach` of their length — a ready stance's knees, some 23° bent —, the pelvis lowered
//    when they cannot; the hip strategy bends the trunk toward the fall by the share of the
//    trunk's momentum spent, its hips going back. A STEP (`ragdollStep.cpp`): when ξ has stood
//    outside the padded polygon by more than that momentum left brings back — the trunk stopped
//    again within the stance, the flywheel's capture — for the body's reaction time
//    (`body.reaction`; the next steps of a row at once), a sole down, the leg in the air of a body
//    on one foot, else the leg on ξ's side (else the farther one) swings its ankle to ξ plus its
//    own place under the animated pose, set on the ground found within a drop (`teeter.drop`) of
//    it, in `step.time`/ω seconds — one drawn back before an edge as much quicker as it is shorter, never
//    under `step.shortest` —, lifted `step.lift` of the leg by sin²(π s) — off the ground and onto it
//    from rest —, its target following ξ for the first `STEP_RETARGET` of the swing, and stands
//    where its foot came down on the ground — come down on none, it hangs; off the ground past
//    `HOP_TIME`, both do, coming to hang under the body over `HANG_TIME` —; a step longer than
//    `step.reach`·balance legs, `step.most` steps in a row, no foot down for longer than a fall of
//    `fall.land` lasts — from less it lands on its feet; never sooner than `UNSUPPORTED_TIME`,
//    and no later when a lift or its own grip holds it up, or it left the ground faster than such
//    a fall lands —, a step on its way or not, the trunk tilted past 60° or the pelvis dropped
//    `DROP_LOST` of a leg under its stance lose the balance: the holds let go and the body falls.
//    Its stance stands on the ground under its lowest planted sole (`Reflexes::level`), however
//    far under its animation that is — down a kerb, landed from a drop —, and on its feet there it
//    has not fallen. A fall the balance never saw — off, or on legs the animation moves — is one
//    too: the root dropped below half its standing height (`RAGDOLL_STATUS_FALLEN`).
// 2. BRACE (`ragdollBrace.cpp`), falling: the impact is predicted from the chest's ballistic path,
//    c(t) = c + v·t + g·t²/2 over `PREDICT_TIME`, cast through the scene in `PREDICT_CHORDS` chords
//    against what the ragdoll collides with; each hand reaches the impact point beside its shoulder,
//    led along the fall by the chest's height times the horizontal share of its velocity (where a
//    toppling body lands), by two-bone IK at most `ARM_REACH` of its arm, elbows out and back,
//    the shoulders' muscle `BRACE_ARM`·brace, the elbows' `BRACE_ELBOW`, softened to `ELBOW_SOFT`
//    once a hand touches or the impact is `BRACE_SOON` away, so they give and absorb it; once one
//    touches, each hand is pressed onto the ground where it stands, never reaching on for an impact
//    re-predicted ahead of the chest, out of its reach, its shoulder giving as its elbow does — there
//    when the chest lands —; a hand down carries its share of the body's weight, the body a plank
//    between the hands down and its legs' ends on the ground (all of it with none): its arm reaches
//    on through it to its length, its elbow and shoulder at most the torque that share makes about
//    them, the elbow's off the shoulder–hand line, the shoulder's across up — the weight held, a
//    harder blow given way to, the body never thrown back up —; every
//    part is simulated, at the fall's tone (`FALL_TONE` active, none limp). It is braced
//    (`RAGDOLL_STATUS_BRACED`) while a hand's tip is down on a surface, until none has been for
//    `BRACE_LOST` or it lies. A body hanging by a grip braces with no arm; a hand that aims, holds a weapon,
//    grips, reaches for a grip or is held by a joint the page made — cuffed, welded to what it
//    carries — keeps to it (`handFree`). Gone limp on its knees after a shot, it neither braces nor
//    holds a tone.
// 3. PROTECT HEAD (`ragdollBrace.cpp`): when the head's own predicted impact comes first (within
//    `HEAD_FIRST_SLACK` of the chest's, before `PROTECT_TIME`), or a reaction time
//    (`body.reaction`) after a hit lands on the head or neck and for `HEAD_HIT_TIME`, the hands go
//    beside the head on its impact side (`GUARD_AHEAD` past it), elbows out, blended with the
//    brace by protectHead — braced, its hands on the ground are its guard: a hit on the head alone
//    lifts them —, and the chin drops `CHIN` radians toward the chest. Standing, its arms
//    rise there from where the stance holds them over `GUARD_RISE`, and go back as long.
// 4. WRITHE, then RELAX (`ragdollLying.cpp`): lying — fallen and slower than `LAND_SPEED`, or still
//    (`fall.landStill`, its speed not rising) off its feet, across a wall or a rail however high:
//    fallen too —, each joint's target is its turn as it lay, θ(t) = `writhe.angle`·e(t)·sin(2π·
//    f_k·t + φ_k) about its bending axis, f_k from 1/`writhe.period` Hz up, e falling from 1 to 0
//    over `writhe.time`·writhe seconds, at `writhe.tone`·writhe muscle; then relaxed, `RELAX_TONE`,
//    each joint's target the turn it sinks into at each step: a limb let down is damped, never
//    pulled back up. At rest — every part slower than `REST_SPEED` and `REST_SPIN` for `REST_TIME`,
//    or put to sleep by a step — it tells it in that step, and whether it lies face down: its
//    pelvis's front, found from its rest pose (up across the hips' right), turned below the
//    horizon; its joints' targets are then the pose it rests in, the one it sleeps in once a step
//    puts it to sleep; moved again, faster than `STIR_FAST` times rest or for `REST_TIME`, it lies
//    anew from the pose it was moved from.
// 5. GET UP is the page's (`ragdollGetUp.ts`): rested, it is put on the matching get-up clip's
//    first frame where it lies — its model moved there, and down onto the ground it lies on —, or
//    stood where it lies, through `recover`.
// 6. STAGGER (`ragdollReflexes.cpp`): a hit — an impulse on a part, or a moving body striking one
//    with a blow J past m·`stagger.struck`·`stagger.speed` (`contacts.cpp`) — makes the part and
//    those hanging from it yield, y = stagger·min(1, |J| / (m·`stagger.speed`)) of their muscle and
//    hold, fading over `stagger.time`; its momentum moves the centre of mass, and the balance
//    steps to catch it or loses it, a hard hit only.
// 7. TEETER (`ragdollEdge.cpp`), balancing: a step's landing with no ground within a drop
//    (`teeter.drop`, of a leg) of its sole is past an edge, found between the stance and the
//    landing (two bisected lines, `EDGE_PROBES` casts each: along the step, then beside it for
//    the edge's own line — else along the step turned `EDGE_TURN` either way, its end over the
//    drop: a step along the edge crosses it aslant) and kept until the body stands steady
//    or its capture point has been back behind it, past its lean and its reach, for `TEETER_BACK`;
//    no sole lands past it — a shorter step, toward the edge or along it, is still taken while it
//    goes `EDGE_STEP` of a leg or sets a foot in the air down —, the animation's centre is leaned
//    `teeter.lean`·teeter of a leg back from it, and the balance holds on the feet it has — the
//    ground through its soles and the momentum its trunk and circling arms take, nothing more —
//    until the capture point is `teeter.reach`·teeter of a leg past them: then it is lost, over
//    the edge.
// 8. OVER A WALL (`ragdollWall.cpp`), as the balance is lost: casts along the fall,
//    `overWall.reach` of a leg, from `overWall.low` of a leg over the feet up to the pelvis, meet
//    a face whose top — cast down behind it — stands between that height and its centre of mass's,
//    what a body turns over; the trunk
//    bends `overWall.bend` over it, the knees tuck, and the whole body is turned about the wall's
//    top toward the rate the angular momentum its speed brought about it — its centre's speed times
//    its height over the top, its mass's — turns it at as its parts stand (folded, faster; never
//    more momentum than it came with), `overWall.spin` rad/s at most,
//    and kept at that speed along the fall by `overWall.push`·|g| at most — never faster than it
//    came —, folded and carried until its thighs are past the far edge (past the top and below
//    it), `overWall.time`, or it lies: met at a run it goes over, met slowly it drapes across.
// 9. WINDMILL (`ragdollWindmill.cpp`), falling with more than `STANDING_FALLS` times a standing
//    fall's time before the chest lands (√(2h/|g|), h the chest's standing height: 0.6 s for an
//    adult), or teetering: both arms circle about
//    the shoulders' axis the way the body spins about that axis, from where they stand, the
//    second `windmill.phase` behind the first, at `windmill.gain` times that spin held within
//    `windmill.slow` and `windmill.fast` rad/s, brought there from rest — and through rest to turn
//    the other way — at `WINDMILL_ACCEL`, the second arm falling behind the first no faster than
//    they turn, its whole phase once they turn at that rate: the
//    arms take angular momentum the trunk then lacks. Teetering, they circle the way it would tip
//    over the edge, whatever its sway, the circle coming over `CIRCLE_RISE` from the stance's own
//    arms, and going as long. A hand that aims, or is not free (`handFree`), keeps to it.
// 10. THE TARGETS the page sets (`ragdollLook.cpp`, `ragdollAim.cpp`, `ragdollGrab.cpp`): the head
//    turned toward a point as a neck turns it, aside at most `LOOK_MOST` radians from its animated
//    turn, up or down `look.pitch` of that; an arm reaching `AIM_REACH` of its length toward its own point — drawn
//    in for a point nearer than its hand, and
//    turned no further round than a shoulder points, never behind the back —, its hand turned so
//    its weapon's line of fire — else its own axis — passes through it, the weapon held as one
//    body with that hand, the other hand on its support, asked the same point or none;
//    a hand reaching for a point within `GRAB_REACH` of its arm — a point of the world, or of a
//    body —, its forearm and hand one bone, its end laid on the surface its way from the shoulder
//    meets of what it grabs — the body, else the static scenery its parts meet —, its cap slowed
//    onto it by its hold and resting there, pressing nothing in — its tip on the point where that
//    way meets nothing —, gripping once too slow to come `GRAB_NEAR` further in a reaction time and
//    its end touches what it grabs — the body wherever, else the static scenery within its hand's
//    length, its end's radius and `GRAB_NEAR` of the point; a point of the world in the open once
//    its tip is `GRAB_NEAR` of it —, by a joint where it touches that closes the hand on it, its
//    end then passing into what it grips, solved after the body's own joints (`HOLD_PRIORITY`) — a point joint on
//    what holds it in place (the world, a static or animated body, one a joint of the page holds,
//    a ragdoll's part, which its own joints move, or one heavier than the body), which it hangs
//    and swings from; fixed, its turn too, on a body that moves with it, which it carries, weighed
//    by what its grips bear of it —, the grip let go once its pull — held fast, its twist across
//    the hand's width too; none felt at strength 0 —, felt over a reaction time, passes its
//    strength, a grab asked anew of it on the body it grips within `GRAB_NEAR` of its grip keeping it; a gripping
//    arm is held by its muscles and the grip alone, posed toward where its hand is held — on a body
//    that moves with it, where its wrist stood as it closed, before its trunk — and bent by its
//    pull, a grip whose ends parted past twice `GRAB_NEAR` — paused, asleep, or one put elsewhere
//    at once — opened and reached for again rather than closed with a yank; a hand held
//    at a point reaches it anew from where the stance moves its shoulder, one stretched toward a
//    point out of its reach goes with the body. A side with no arm takes no aim nor grab.
// 11. A SHOT (`ragdollShot.cpp`), on a part its drive simulates — the parts a drive in the same
//    commands lets go of simulated at once —: the bullet's impulse, the stagger's yield, then
//    SNAP — a twitch of the joints from the struck part up to the pelvis (the pelvis struck: its
//    trunk's first joint), each turned about the axis across the bullet and its limb so the body
//    folds about the wound, the struck one's `SNAP_ANGLE`·snap at its peak `SNAP_TIME` after the
//    bullet, each next one less and the other way: falling, by their muscles, no momentum added;
//    standing, by the aims its holds reach —; SPIN — the body turned whole about up, as one piece
//    of its parts' masses and their own inertia, by half of `SPIN_GAIN`·spin of the bullet's
//    moment about its centre, at most `SPIN_MOST` rad/s, lent by the ground through a foot on it
//    — standing, its balance on or off, its stance turned so about its pelvis (a pelvis the
//    animation moves kept to it), its head and arms posed within it, its planted feet where they
//    stand, its holds carrying it, then turned back to the animation's
//    heading once given (`SPIN_OVER` spin times) at `shot.turnBack` rad/s at most —: in the air the
//    bullet's own push alone turns it —; GUTS — struck in the pelvis or the spine from the front, the trunk bent
//    `GUTS_BEND` and the pelvis lowered for `GUTS_TIME` —; KNEES —
//    `KNEES_AFTER` on, or as its balance is lost with a foot on the ground, active, its shins fold
//    back to the ground about its feet over `KNEEL_FOLD`, its thighs come over its knees leaned
//    back `KNEEL_SIT`, the ground's push through its feet and knees bringing its hips there, its
//    hips and knees holding its trunk up against the ground, stooped `KNEEL_STOOP` and by half a
//    gut shot's fold, its muscles firm, for `KNEEL_TIME`·knees, sagging; then it goes limp — nothing
//    poses it — and falls on —; LOOK — from the body's reaction, the page's look kept till then, the
//    head to the wound for `LOOK_WOUND`, then to where the bullet came from, that share of the way
//    (`look`) from the page's look where it has one, else from the animation's —; and the ARMS, from
//    the body's reaction for `HOLD_WOUND`, coming in and
//    going over a fraction of a second, falling yielding to the brace as the impact nears: a hand
//    on the wound (none for one on the back of the trunk), both out toward where it falls,
//    circling, or kept on their aim; a hand not free (`handFree`) keeps to what holds it. It lasts
//    as long as the reactions that are on, its kneel, and its stance's turn. A shot asking none —
//    every strength 0, arms that neither reach, brace nor circle — is a plain hit: no reflex runs
//    for it, and a shot it is taking goes on. A loose arm or a kneeling leg is posed afresh each
//    step from the animation's pose of it on its parent, a twitch coming on top, never kept.
// 12. THE ACTS the page asks (`ragdollActs.h`, where their laws are written) — a lean, a crouch, a
//    curl, a tremble, a force, a pull, a blast, a limb spared —: through the stance, the poses and
//    the drive above, each by its weight.
#pragma once

#include "ragdollActs.h"

#include <Jolt/Jolt.h>

#include <Jolt/Math/Quat.h>
#include <Jolt/Physics/Body/BodyID.h>
#include <Jolt/Physics/Constraints/TwoBodyConstraint.h>

#include <cstdint>

namespace trillion {

struct Rig;

/// What the reflexes drive: a body standing on its feet (balance, stagger), falling (brace,
/// protect the head), lying (writhe) and at rest (relaxed: it may get up).
enum class Phase : uint8_t { Standing, Falling, Lying, Rested };

/// A leg by part rank: its thigh, its calf and its foot (-1: none); the lengths from the hip to
/// the knee and from the knee to the ankle (the calf's far end); whether it stands, and where its
/// ankle and its foot's turn stand then — the swinging leg's ankle where its step aims it at this
/// step —, the height its sole's lowest point was planted at, and whether it was planted or let go
/// of at this step (its aims start where they are then aimed: `stand`); whether its sole is on the
/// ground at this step. Let go of — off the ground, or come down on none —: where its ankle stood
/// then, from the body's own centre (`Reflexes::own`), and how far it has come from there to
/// hanging under the body, from 0 to 1.
struct Leg {
  int thigh = -1, calf = -1, foot = -1;
  float upper = 0, lower = 0;
  bool planted = false, down = false, anchored = false;
  JPH::Vec3 ankle = JPH::Vec3::sZero();
  JPH::Quat footTurn = JPH::Quat::sIdentity();
  float plantLow = 0;
  JPH::Vec3 loose = JPH::Vec3::sZero();
  float hang = 1;
  /// The way the animation bends its knee at this step, off its line from the hip to the ankle, and
  /// whether it bends at all — past 1 % of the leg (`balance`): the way the stance bends its knee.
  JPH::Vec3 kneeWay = JPH::Vec3::sZero();
  bool kneeBent = false;
  /// The ground proved under each end of its sole (`standsOn`, `ragdollStep.cpp` provedGround):
  /// where the end stood, the world's static epoch then (`World::staticEpoch`; 0: never), and
  /// whether one static piece stood under the whole square about it — a planted sole's end near
  /// there stands on it with no cast. Kept as the sole is read (`mutable`).
  mutable JPH::Vec3 provedAt[2] = {JPH::Vec3::sZero(), JPH::Vec3::sZero()};
  mutable uint32_t provedEpoch[2] = {0, 0};
  mutable bool proved[2] = {false, false};
};

/// An arm by part rank: its upper arm, its forearm, its hand (-1: none), and their lengths from the
/// shoulder to the elbow and from the elbow to the wrist — its hand's joint, else its forearm's
/// far end.
struct Arm {
  int upper = -1, lower = -1, hand = -1;
  float upperLength = 0, lowerLength = 0;
  /// From the wrist to the hand's tip (0: no hand); the elbow's hinge in the upper arm's frame, and
  /// whether the elbow bends one way alone about it (`mapArm`).
  float handLength = 0;
  JPH::Vec3 hinge = JPH::Vec3::sAxisX();
  bool oneWay = false;
};

/// What a hand aims with (RAGDOLL_WEAPON): the body it holds (invalid: its bare arm), and in that
/// body's frame the point its line of fire leaves from, the line's way, and where the other hand
/// holds it (`supported`).
struct Weapon {
  JPH::BodyID body;
  JPH::Vec3 muzzle = JPH::Vec3::sZero(), direction = JPH::Vec3::sAxisZ(), support = JPH::Vec3::sZero();
  bool supported = false;
};

/// What the page asks a ragdoll's head and hands to reach (RAGDOLL_TARGET), hands by `RagdollHand`
/// bits, left then right where each has its own.
struct Targets {
  /// Whether its head looks at `look`, a point of the world; the turn its head has reached, in
  /// the frame it would have with no look, moved toward the look at the head's speed: radians aside
  /// about its up, then up about its turned right (`ragdollLook.cpp`).
  bool looks = false;
  JPH::Vec3 look = JPH::Vec3::sZero();
  float lookYaw = 0, lookPitch = 0;
  /// Whether its head is still turned by a look: turned back, both angles are exactly 0.
  bool lookTurned() const { return lookYaw != 0 || lookPitch != 0; }
  /// The hands that aim, and the point of the world each aims at; what each aims with; whether each
  /// arm is on its way, the way it points from its shoulder, swept toward its aim — or toward what
  /// it reaches for (`sweepArm`) —, and the speed its sweep has come up to, rad/s.
  uint32_t aims = 0;
  JPH::Vec3 aim[2] = {JPH::Vec3::sZero(), JPH::Vec3::sZero()};
  Weapon weapons[2];
  bool aiming[2] = {false, false};
  JPH::Vec3 aimWay[2] = {JPH::Vec3::sAxisZ(), JPH::Vec3::sAxisZ()};
  float aimSpeed[2] = {0, 0};
  /// The hands that grab; for each, the body its point is on (invalid: the world), the point in
  /// that body's frame, the pull that opens its grip, newtons (0: none does), how far its arm
  /// bends once it grips, its grip once it touched — on that body, or on the static body it touched
  /// at a point of the world —, the pull on that grip — held fast, its twist
  /// too —, newtons, felt over the body's reaction time (`holdGrip`), its wrist as it gripped, from
  /// its shoulder in its trunk's frame: where the arm holds a body that moves with it; and whether
  /// its point stood beyond its reach at the last step: its arm, stretched toward it, goes with the
  /// body, held at no point (`handHeld`); and how far off the surface it reaches for its end is held
  /// on its way there, metres (`grabStep`).
  uint32_t grabs = 0;
  JPH::BodyID grabBody[2];
  JPH::Vec3 grab[2] = {JPH::Vec3::sZero(), JPH::Vec3::sZero()};
  float grabStrength[2] = {0, 0}, pull[2] = {0, 0};
  JPH::Ref<JPH::TwoBodyConstraint> grip[2];
  float strain[2] = {0, 0};
  JPH::Vec3 gripped[2] = {JPH::Vec3::sZero(), JPH::Vec3::sZero()};
  bool far[2] = {false, false};
  float hover[2] = {0, 0};
  /// Whether each reaching hand's end touched nothing it grabs as it last asked the scene, and where
  /// its end's centre and the goal its end is laid toward stood then: still there, it asks nothing
  /// (`ragdollGrab.cpp` closeOn).
  bool missed[2] = {false, false};
  JPH::Vec3 missedEnd[2] = {JPH::Vec3::sZero(), JPH::Vec3::sZero()};
  JPH::Vec3 missedGoal[2] = {JPH::Vec3::sZero(), JPH::Vec3::sZero()};
  /// The step a hand last reached for its grab's point within its reach, gripping nothing yet
  /// (`World::step`; 0 none): a grip on its way, told at that step (`handStatus`).
  uint32_t reachedAt = 0;
  /// Whether the head and the arms have reached what they were asked: nothing left to drive
  /// while the body sleeps.
  bool settled = true;
};

/// A shot (RAGDOLL_SHOT) and what is left of its reactions.
struct Shot {
  /// Seconds since the bullet landed (-1: none on its way), the part struck, the wound in that
  /// part's frame, and the way back to where the bullet came from, in the world.
  float time = -1;
  int part = 0;
  JPH::Vec3 wound = JPH::Vec3::sZero(), from = JPH::Vec3::sAxisZ();
  /// The part whose joint the snap twitches first: the one struck, or its trunk's first joint for
  /// the root struck (-1: none).
  int twitchFrom = 0;
  /// Each reaction's strength (`RAGDOLL_SHOT`), what the arms do (`RagdollShotArms`), and
  /// whether it struck the belly from the front.
  float snap = 0, spin = 0, guts = 0, knees = 0, look = 0;
  uint32_t arms = 0;
  bool gut = false;
  /// The spin still to give about up, rad/s, and how far it has turned a standing body's stance,
  /// radians.
  float spinLeft = 0, turned = 0;
  /// Seconds since it began to kneel (-1: not) and since its knees landed (-1: not yet), whether
  /// it has knelt for this shot, and whether it has gone limp on its knees (nothing poses it);
  /// where it kneels: its front as its knees gave, across up, and the height of the ground under
  /// its soles.
  float kneel = -1, held = -1;
  bool knelt = false, limp = false;
  JPH::Vec3 kneelFront = JPH::Vec3::sAxisZ();
  float ground = 0;
  /// The arm whose hand goes to the wound (-1: none).
  int hand = -1;
};

/// A ragdoll's reflexes: their strengths, the body they read (found by role and side at the make),
/// and their state.
struct Reflexes {
  /// Each reflex the module runs, from 0 (off) to 1 (RAGDOLL_DRIVE's `RAGDOLL_REFLEX`).
  float balance = 0, brace = 0, protectHead = 0, writhe = 0, stagger = 0;
  float teeter = 0, overWall = 0, windmill = 0;
  /// The body: its pelvis, chest and head parts (the nearest role when one lacks), its legs and
  /// arms, left then right; its total mass; its front and right in the pelvis's own frame.
  int pelvis = 0, chest = 0, head = -1;
  Leg legs[2];
  Arm arms[2];
  float mass = 0;
  JPH::Vec3 front = JPH::Vec3::sAxisZ(), right = JPH::Vec3::sAxisX();
  /// The head's front in its own frame; the chest's height above the lowest part at rest.
  JPH::Vec3 face = JPH::Vec3::sAxisZ();
  float chestHeight = 0;
  /// What turning takes of the body's angular momentum about its centre, per rad/s, kg·m²
  /// (`mapMoments`): its trunk bent about the hips, and both arms circling about the shoulders.
  float trunkInertia = 0, armsInertia = 0;
  /// How far the animation holds its soles over the ground it stands on, metres: the least seen
  /// as a standing foot was planted (-1: none yet). A step lands its foot as far over the ground.
  float clear = -1;
  /// The phase, the seconds spent in it and since the ragdoll was made, and the status bits the
  /// reflexes add (`RagdollStatus`).
  Phase phase = Phase::Standing;
  float time = 0, clock = 0;
  uint32_t bits = 0;
  /// The step on its way: the swinging leg (-1: none), its seconds and span, the ankle's start and
  /// target; the steps in a row, the seconds stood steady and with no foot down; the last leg that
  /// swung; the seconds its capture point has stood past its feet with no step begun.
  int swing = -1, steps = 0, last = -1;
  float swingTime = 0, swingSpan = 0, steady = 0, unsupported = 0, reacting = 0;
  /// Whether it balances at this step with no sole down: its holds then keep its shape and leave
  /// its centre its own (`applyDrive`); whether its balance held at this step: on its own feet it
  /// has not fallen, however far under its animation it stands (`measureStatus`).
  bool aloft = false, balanced = false;
  /// How far over where its animation stands — its lower sole — the ground under its lowest
  /// planted sole is, along up (under it: negative): its stance stands there, and its steps look
  /// for their ground from there — down a kerb, landed from a drop, up a stair.
  float level = 0;
  JPH::Vec3 swingFrom = JPH::Vec3::sZero(), swingTo = JPH::Vec3::sZero();
  /// The centre of mass and its velocity at this step (`measureParts`), the bodies it carries
  /// counted, and its mass with them; its parts' own centre and velocity; its spin about that
  /// centre, rad/s, as last read (`bodySpin`).
  JPH::Vec3 centre = JPH::Vec3::sZero(), velocity = JPH::Vec3::sZero();
  JPH::Vec3 own = JPH::Vec3::sZero(), ownVelocity = JPH::Vec3::sZero(), spin = JPH::Vec3::sZero();
  float loaded = 0;
  /// The fall's predicted impacts, the chest's and the head's (point, seconds; -1 none), the
  /// seconds it has moved slower than it lands at (`ragdollBrace.cpp` fall), and its centre's speed
  /// at its last step of the fall, m/s.
  JPH::Vec3 impact = JPH::Vec3::sZero(), headImpact = JPH::Vec3::sZero();
  float impactTime = -1, headTime = -1, slow = 0, lastSpeed = 0;
  /// A hit on the head: the seconds its guard has left — it comes up once they are down to
  /// `HEAD_HIT_TIME`, a reaction after the hit —, the way the hit came from, and how far a standing
  /// body's guard is up, from 0 to 1.
  float headHit = 0, guard = 0;
  JPH::Vec3 hitFrom = JPH::Vec3::sZero();
  /// Braced: the seconds since a hand was last down.
  float unbraced = 0;
  /// Lying: the seconds every part has rested, and the seconds one has moved since.
  float still = 0, stirred = 0;
  /// Whether the last step's holds reached the aims: this step's start where they stood.
  bool aimedLast = false;
  /// What a reaction asks of the stance this step: the trunk folded forward, radians, and the
  /// pelvis lowered, metres.
  float fold = 0, crouch = 0;
  /// The trunk's bend by the hips now, its axis times its angle in the world (`balance`); the
  /// angular momentum its trunk's bend and its arms' circling have taken about its centre, N·m·s,
  /// along the way it carried the ground's force past its soles (`balance`); whether a head or an
  /// arm was posed anew over the stance this step (`stand`).
  JPH::Vec3 hips = JPH::Vec3::sZero(), taken = JPH::Vec3::sZero();
  bool reposed = false;
  /// Teetering: whether an edge is known, a point of it and the way out over it, across up; the
  /// seconds its weight has stood back from it; how far its arms' circling is up, from 0 to 1.
  bool edged = false;
  JPH::Vec3 edge = JPH::Vec3::sZero(), edgeOut = JPH::Vec3::sZero();
  float backed = 0, circle = 0;
  /// Going over a wall: the seconds since it was met (-1: none), a point of its top's near edge
  /// and the way over it, across up; the speed it met it at, m/s, and the angular momentum that
  /// speed brings it about the top, per kilogram, m²/s.
  float wallTime = -1;
  JPH::Vec3 wallTop = JPH::Vec3::sZero(), wallWay = JPH::Vec3::sZero();
  float wallSpeed = 0, wallMoment = 0;
  /// The windmill: the first arm's angle about the shoulders' axis, the way it last turned, its
  /// rate, rad/s, signed by its way, how far the second arm runs behind the first, radians, and
  /// whether they circle at this step and did at the one before.
  float windmillAngle = 0, windmillWay = 1, windmillRate = 0, windmillLag = 0;
  bool circling = false, circled = false;
  /// What the page asks its head and hands to reach, the shot it reacts to, and what it is asked
  /// to do beyond its reflexes (`ragdollActs.h`).
  Targets targets;
  Shot shot;
  Acts acts;
};

/// Whether a ragdoll in `mode` (`RagdollMode`) runs its reflexes: an active one any, a limp one its
/// fall's (brace, protect the head, writhe, windmill, over a wall), a grab and a shot's.
bool reflexesRun(const Reflexes &r, uint32_t mode);
/// Sets `rig`'s controller for what its reflexes, its targets and its shot ask now.
void chooseController(Rig &rig);
/// Where each part of `rig` stands now (`RagdollPartState::now` and on), its centre of mass, its
/// velocity; once a step (`Rig::measured`, `Rig::asleep`).
void measureParts(Rig &rig);
/// `rig`'s spin about its own centre of mass at this step, rad/s, each part a point there: what a
/// tumble's damping and the windmill read, worked out when first asked (`Rig::spun`).
JPH::Vec3 bodySpin(Rig &rig);
/// Whether `rig`'s reflexes have nothing to drive this step: every part asleep at the last step,
/// standing steady, rested or hanging by its grips, no step, stagger nor head guard on its way,
/// nothing asked anew.
/// Its controller then runs not at all, as the pose follower skips an idle rig.
bool reflexesAtRest(const Rig &rig);
/// The reflexes' controller (`RagdollController`).
void reflexControl(Rig &rig, float dt);
/// Reads the body the reflexes drive from the RAGDOLL at `w` (`settle`'s rig, its masses evened).
void mapReflexBody(Rig &rig, const uint32_t *w);
/// Takes the strengths of RAGDOLL_DRIVE `w` for a ragdoll whose mode was `was`, its phase started
/// again when the animation took it or lets it go, and sets its controller; asleep, it is paused,
/// its controller and phase kept for the mode it wakes in.
void setReflexes(Rig &rig, const uint32_t *w, uint32_t was);
/// A ragdoll put on its targets at once: standing again where it is put.
void resetReflexes(Rig &rig);

// The phases (`ragdollBalance.cpp`, `ragdollBrace.cpp`, `ragdollLying.cpp`).
/// Reads what turning takes of the body's angular momentum about its centre (`Reflexes::
/// trunkInertia`, `armsInertia`) from the RAGDOLL at `w`'s rest pose, its limbs and front found.
void mapMoments(Rig &rig, const uint32_t *w);
void stand(Rig &rig, float dt);
void fall(Rig &rig, float dt);
/// Lying, every part asleep or not (`asleep`); its start, where the fall came to rest.
void lie(Rig &rig, float dt, bool asleep);
void beginLying(Rig &rig);
/// Lying, its writhe over, and put to sleep by the step: at rest in that step. At rest already and
/// put to sleep by it: its muscles keep the pose it sleeps in.
void restAsleep(Rig &rig);
/// Made again where it lay at rest — `status`, the status it had, rested, or fallen and asleep —:
/// at rest in the pose it is made in, told so and whether it lies face down as that pose does, its
/// balance's loss kept, its writhe over, its bodies left asleep (`Rig::lies`); for any other
/// status, nothing.
void lieAtRest(Rig &rig, uint32_t status);
/// The balance is lost: the fall begins.
void loseBalance(Rig &rig);
/// Seconds the arms guard the head after a hit on it.
constexpr float HEAD_HIT_TIME = 0.8f;
/// Standing, a hit on the head lifts the arms beside it, aimed, over a step of `dt`: up a reaction
/// after the hit, down once its time is over, never whole in a step (`ragdollBrace.cpp`).
void guardStanding(Rig &rig, float dt);
/// Bows the head forward by `angle`, radians: its motor target, and its aim about its joint, turned
/// about the body's right in its own frame, its muscle at least `muscle` of the page's
/// (`ragdollBrace.cpp`).
void bowHead(Rig &rig, float angle, float muscle);

/// How a reflex poses a limb: by the aims a standing body's holds reach, or by its joints' motor
/// targets from where its parts stand now, as a falling body's.
enum class Pose : uint8_t { Aimed, Loose };

// Teeter (`ragdollEdge.cpp`).
/// Whether `landing`, where a step of `leg` from `from` would put its ankle, stands its sole past the
/// edge known: then drawn back to keep it whole before it, the body teetering, `worth` whether a
/// step there still goes somewhere — or sets a foot in the air down.
bool drawnBack(Rig &rig, const Leg &leg, JPH::Vec3 from, JPH::Vec3 &landing, JPH::Vec3 up, bool &worth);
/// How far past its ankle at `landing` `leg`'s sole reaches along its step from `from`, across up:
/// where ground is looked for too, a sole standing whole before a drop — none (zero) with the
/// teeter off, an edge known (`drawnBack` keeps it before that one) or a step in place.
JPH::Vec3 soleAhead(const Rig &rig, const Leg &leg, JPH::Vec3 from, JPH::Vec3 landing, JPH::Vec3 up);
/// Whether `landing`, where a step of `leg` from `from` would put its ankle, is past a drop's edge:
/// over no ground within a drop — or, landed on some, its sole's far end `ahead` of it
/// (`soleAhead`; zero: the ankle itself) over none —, the edge found under the soles — from the
/// foot the body stands on when `from` is over the drop too — and kept, the landing drawn back
/// before it (`drawnBack`); false with the teeter off, and for a landed sole the edge leaves whole
/// on the ground.
bool pastEdge(Rig &rig, const Leg &leg, JPH::Vec3 from, JPH::Vec3 &landing, JPH::Vec3 up, JPH::Vec3 ahead, bool &worth);
/// How far the balance's reference is leaned back from the edge it teeters at, across up.
JPH::Vec3 teeterLean(const Rig &rig);
/// Whether a body teetering may hold on with its capture point `out` metres past its feet.
bool teeterHolds(const Rig &rig, float out);
/// Forgets the edge: it stands steady, or fell.
void endTeeter(Rig &rig);

// Over a wall (`ragdollWall.cpp`).
/// Looks for a low wall in the way of the fall that begins; met, the body goes over it.
void meetWall(Rig &rig);
/// Ends the way over the wall: over it, out of time, or lying.
void endWall(Reflexes &r);
/// A falling body going over the wall it met, for a step of `dt`; false once it is past it.
bool overWall(Rig &rig, float dt);

// The windmill (`ragdollWindmill.cpp`).
/// The fastest the circling's rate changes, rad/s²: arms at rest come to a turn a second in a sixth
/// of a second, and go through rest as long to turn the other way — never reversed in a step. What
/// the arms take as they come up to speed is a balance's lever too (`ragdollBalance.cpp`).
constexpr float WINDMILL_ACCEL = 40.0f;
/// Whether the fall leaves the arms time to circle: no impact within a standing fall's time.
bool windmillTime(const Rig &rig);
/// Circles both arms by `weight` for a step of `dt`, posed as `pose`.
void windmillArms(Rig &rig, float weight, float dt, Pose pose);
/// The circle an arm turns on: the shoulders' axis and the way of the circle's top across it, as a
/// pose reads them; how far from its shoulder the hand goes round, metres, and the circle's tilt
/// out from the shoulders' plane: its share in that plane, and across it.
struct Circle {
  JPH::Vec3 axis, raised;
  float reach, inPlane, outward;
};
/// The circle of `rig`'s arms as `pose` reads its trunk, `reach` metres wide, tilted `spread` out.
Circle circleOf(const Rig &rig, float reach, float spread, Pose pose);
/// Poses arm `s` on `circle` at `angle` about its axis, its elbow out; aimed, by `share` of the way
/// from where the stance holds its hand: a weak circle is small, and none jumps there.
void circleArm(Rig &rig, int s, const Circle &circle, float angle, float share, Pose pose);

// The targets (`ragdollLook.cpp`, `ragdollAim.cpp`, `ragdollGrab.cpp`, `ragdollTargets.cpp`).
/// Takes a RAGDOLL_TARGET or a RAGDOLL_WEAPON at `w` for `rig`; a side with no arm takes no aim
/// nor grab.
void setTarget(Rig &rig, const uint32_t *w);
void setWeapon(Rig &rig, const uint32_t *w);
/// Whether `rig`'s targets ask its controller to run in its mode.
bool targetsRun(const Rig &rig);
/// Turns the head toward `point` by `weight` (0: back to where it was), a step of `dt` at the
/// head's speed; whether it has reached it.
bool lookAt(Rig &rig, JPH::Vec3 point, float weight, float dt, Pose pose);
/// Poses the head and the arms for the page's look and aim, and notes whether they reached them
/// (`Targets::settled`); a shot's look, while it lasts, comes first (`poseShot`).
void poseTargets(Rig &rig, float dt, Pose pose);
/// Sweeps the way arm `s`'s wrist points from its shoulder toward `want` over a step of `dt`, from
/// where the arm points as it starts — its wrist from its shoulder, both where they stand —, its
/// speed coming up to the arm's (`aim.speed`) over `aim.rise` and slowing as fast to stop there
/// (`Targets::aimWay`); whether it is there. One sweep an arm: its aim's, or its reach for what it
/// grabs, each going on from where the other left it.
bool sweepArm(Rig &rig, int s, JPH::Vec3 want, float dt);
/// Points arm `s` at `point`, its weapon's line through it, a step of `dt` at the arm's speed —
/// drawn in for a point nearer than its hand, no further round than its shoulder points —, `up`
/// against gravity; whether it has reached it.
bool aimArm(Rig &rig, int s, JPH::Vec3 point, JPH::Vec3 up, float dt, Pose pose);
/// Reaches for what the hands grab, grips what they touch and lets go of what pulls too hard, for
/// a step of `dt`, a gripping arm held by its muscles alone toward where its hand is held; whether
/// a hand grips.
bool grabStep(Rig &rig, float dt, Pose pose);
/// The status bits of `rig`'s hands: each one's that grips, `RAGDOLL_STATUS_GRIPPING` with either,
/// and `RAGDOLL_STATUS_REACHING` with a hand that reached at this step for a point within its
/// reach, gripping nothing yet.
uint32_t handStatus(const Rig &rig);
/// Whether arm `s`'s hand is held at a point of the world: reaching for what it grabs within its
/// reach, or gripping what does not move with it — the world, a static or animated body, one
/// anchored, a ragdoll's part or one heavier than the body.
bool handHeld(const Rig &rig, int s);
/// Lets go of the grabs and the grips of the hands `hands` (`RagdollHand` bits): what they held
/// moves on its own again, asleep or not.
void releaseGrips(Rig &rig, uint32_t hands);
/// Opens the grips of the hands `hands`, their grabs kept — reached for anew —: what they held moves
/// on its own again, asleep or not, but a part of a ragdoll the level of detail pauses.
void openGrips(Rig &rig, uint32_t hands);
/// Has the contacts of arm `s`'s forearm and hand found anew: what its end grips it passes into,
/// what it lets go of it meets again (`ragdollHolds`).
void meetAnew(Rig &rig, int s);
/// What `rig` bears of `body`, of `mass` kg, which it carries (`Rig::carried`): all of it, held by
/// a joint of the page; held fast by its hands, what their grips bore of it at the last step along
/// `up` — none of a crate its stand still carries —, over `weight`, a kilogram's weight over a step
/// (N·s; none: all of it), at most its mass.
float carriedLoad(const Rig &rig, JPH::BodyID body, float mass, JPH::Vec3 up, float weight);
/// Whether a hand of `rig` reaches for a point on a body that moves: awake, it may come in reach.
bool grabMoves(const Rig &rig);
/// Whether `rig` hangs by its grips: a hand grips, and none holds fast what moves with it.
bool hangs(const Rig &rig);
/// Pauses `rig`'s grips with it under the level of detail (`paused`) — what they hold fast asleep
/// with it —, or takes them up again; so are the page's joints on its parts and the other
/// ragdolls' grips on them (`pauseJointsOn`): Jolt would wake a part through any of them. A grip on
/// a part of a ragdoll paused waits so too.
void pauseGrips(Rig &rig, bool paused);
/// Reads anew whether a ragdoll holds or grips a body (`ragdollsHold`), and whether it grabs, holds
/// or carries one: once none does, a contact and a body's leaving ask nothing of the ragdolls.
void noteHeld();
/// Counts a ragdoll's hand holding `body` — a weapon, a grip — on its slot (`Slot::held`), or
/// counts it off (`on` false): a contact of a body no hand holds asks no ragdoll, and one held is
/// kept watch of as it leaves the world. The world (an invalid id) is no slot's.
void countHeld(JPH::BodyID body, bool on);
/// Has `rig`'s controller chosen anew and run at the next step, whatever rest it was at; with none
/// left, its holds and kinematic parts go back from the reflexes' aims to the animation's targets.
void wakeRig(Rig &rig);
/// Wakes `rig`'s bodies, where its drive simulates them, and its controller (`wakeRig`): what is
/// asked of a body at rest — an act, a tuning — it answers in this very step.
void rouseRig(Rig &rig);
/// The arm's bit of `RagdollHand`: 0 the left, 1 the right.
constexpr uint32_t handBit(int s) { return s ? 2u : 1u; }

// A shot (`ragdollShot.cpp`).
/// Takes the RAGDOLL_SHOT at `w` for `rig`, on a part its drive simulates (none animated, none
/// asleep): the bullet's impulse, then its reactions begun.
void takeShot(Rig &rig, const uint32_t *w);
/// The shot's reactions over a step of `dt`: the snap given back, the spin, and its time moved on.
void shotStep(Rig &rig, float dt);
/// Poses the shot body's trunk, head and arms, as `pose`.
void poseShot(Rig &rig, float dt, Pose pose);
/// Reaches arm `s`'s hand for `wound`, a point of its own body, by `weight`: its elbow down, out
/// and ahead of the trunk, as a hand comes to the body's front from below — to its other side as
/// well, the trunk not in the way. `up` is the world's (`upward`). A shot's hand on its wound; a
/// hand asked to a part (`act('clutch')`).
void reachWound(Rig &rig, int s, JPH::Vec3 wound, float weight, JPH::Vec3 up, Pose pose);
/// Whether the balance just lost drops the shot body to its knees; then it kneels.
bool beginKneel(Rig &rig);
/// On its knees for a step of `dt`; false once it falls on, or is let go of (no longer active).
bool kneel(Rig &rig, float dt);

}  // namespace trillion
