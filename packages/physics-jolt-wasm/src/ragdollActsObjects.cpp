// The acts of a ragdoll with an object in its hands (`ragdollActs.h`, law 12): carrying it, pushing
// or pulling it, throwing it, catching it, swinging it — each through the grab's own grips
// (`ragdollGrab.cpp`), the arm that holds it moved by where its wrist holds it before its trunk
// (`holdWristAt`) — a throw's and a swing's driven by its joints alone (`driveArm`), a catch's
// swept as an aim's (`sweepArm`) —, and the stance's crouch, fold, lean and walk. Word layouts:
// `packages/sdk-core/src/physics/ragdoll/ragdollLayout.ts`.
#include "ragdollArms.h"
#include "ragdollStep.h"

#include <Jolt/Physics/Body/BodyLock.h>

#include <cmath>

using namespace JPH;

namespace trillion {

namespace {

/// What the acts read of an object: its centre of mass, its velocity, its mass, the gravity on it,
/// its bounds in the world and its frame.
struct Object {
  Vec3 centre = Vec3::sZero(), velocity = Vec3::sZero(), gravity = Vec3::sZero();
  float mass = 0;
  AABox bounds;
  RMat44 frame = RMat44::sIdentity();
};

/// Reads the object `id` into `o`; false for none, gone, or one nothing moves.
bool objectOf(BodyID id, Object &o) {
  if (id.IsInvalid()) return false;
  BodyLockRead lock(world().system->GetBodyLockInterfaceNoLock(), id);
  if (!lock.Succeeded() || !lock.GetBody().IsDynamic()) return false;
  const Body &body = lock.GetBody();
  const MotionProperties &motion = *body.GetMotionPropertiesUnchecked();
  o.centre = Vec3(body.GetCenterOfMassPosition());
  o.velocity = body.GetLinearVelocity();
  o.gravity = world().system->GetGravity() * motion.GetGravityFactor();
  o.mass = 1 / motion.GetInverseMass();
  o.bounds = body.GetWorldSpaceBounds();
  o.frame = body.GetWorldTransform();
  return true;
}

/// The share of object `id`'s mass `rig`'s centre counts as its own: what its holds on it weigh of
/// it there (`Carried::load`, `measureParts`) over that mass, at most all; none for none, gone, or
/// one nothing moves (`objectOf`) — its mass alone read of it.
float countedOf(const Rig &rig, BodyID id) {
  if (id.IsInvalid()) return 0;
  BodyLockRead lock(world().system->GetBodyLockInterfaceNoLock(), id);
  if (!lock.Succeeded() || !lock.GetBody().IsDynamic()) return 0;
  float load = 0;
  for (const Carried &carried : rig.carried)
    if (carried.body == id) load += carried.load;
  return Clamp(load / (1 / lock.GetBody().GetMotionPropertiesUnchecked()->GetInverseMass()), 0.0f, 1.0f);
}

/// How far `bounds` reach from their middle along `way` (its length 1).
float halfAlong(const AABox &bounds, Vec3 way) {
  Vec3 half = bounds.GetExtent();
  return std::abs(way.GetX()) * half.GetX() + std::abs(way.GetY()) * half.GetY() + std::abs(way.GetZ()) * half.GetZ();
}

/// Whether hand `s` holds `id` fast.
bool holds(const Rig &rig, int s, BodyID id) { return !id.IsInvalid() && heldFast(rig, s) == id; }

/// What `rig`'s hands `hands` (`handBit`s) bore across `up` of what they grip at the last step, a step
/// of `dt`, N: what each grip gave what it holds, that thing gave the hand back.
Vec3 gripsBear(const Rig &rig, uint32_t hands, Vec3 up, float dt) { return flat(gripsPull(rig.reflexes.targets, hands), up) / dt; }

/// The hands that hold `id` fast (`handBit`s).
uint32_t handsOn(const Rig &rig, BodyID id) {
  return handsWhere([&](int s) { return holds(rig, s, id); });
}

/// The hands that hold something fast (`handBit`s).
uint32_t fastHands(const Rig &rig) {
  return handsWhere([&](int s) { return !heldFast(rig, s).IsInvalid(); });
}

/// `point`, of the world, in the frame of the object `o`.
Vec3 inFrame(const Object &o, Vec3 point) { return Vec3(o.frame.InversedRotationTranslation() * RVec3(point)); }

}  // namespace

// Shared with the acts with another body (`ragdollActsBodies.cpp`), declared — and written of — in
// `ragdollActs.h`.

bool reachesFor(const Rig &rig, int s, BodyID id) {
  const Targets &t = rig.reflexes.targets;
  return (t.grabs & handBit(s)) && t.grabBody[s] == id;
}

namespace {

/// The hands that reach for, or grip, body `id` (`reachesFor`, `handBit`s).
uint32_t handsFor(const Rig &rig, BodyID id) {
  return handsWhere([&](int s) { return reachesFor(rig, s, id); });
}

/// Whether hand `s` reaches for, or grips, body `id` for an act that bears it (`takeHold`,
/// `Targets::carries`).
bool bearsFor(const Rig &rig, int s, BodyID id) { return reachesFor(rig, s, id) && (rig.reflexes.targets.carries & handBit(s)); }

}  // namespace

void takeHold(Rig &rig, int s, BodyID id, Vec3 local, bool bears) {
  Targets &t = rig.reflexes.targets;
  bool mine = reachesFor(rig, s, id);
  if (mine && (!bears || bearsFor(rig, s, id))) return;
  // The page's own grab of it, taken up to bear it, is the act's from now on: no page's strength nor
  // pull; closed on it by a point it hangs by, it closes on it again, as an act's grip holds.
  if (mine && (!t.grip[s] || t.fast[s])) {
    t.grabStrength[s] = t.pull[s] = 0;
    t.carries = uint8_t(t.carries | handBit(s));
    return;
  }
  releaseGrips(rig, handBit(s));
  grabAt(rig, s, id, local);
  t.grabStrength[s] = t.pull[s] = 0;
  if (bears) t.carries = uint8_t(t.carries | handBit(s));
}

void walk(Rig &rig, Vec3 lead, float w, Vec3 up) {
  Acts &a = rig.reflexes.acts;
  // Led no farther than its legs carry their feet through its stride (`walkCarried`).
  float far = lead.Length(), most = walkCarried(rig, up);
  bringOver(a.feet, flat(rig.reflexes.centre, up) + (far > most ? lead * (most / far) : lead), w);
  a.feet.upright = true;
  a.drawn = true;
}

namespace {

/// How near what it walks to `rig`'s walk stops it, `arm` its arms' mean length (`meanArm`):
/// `carry.near` of `carry.walk` of that — nearer than it walks from, however both are set.
float walkStop(const Rig &rig, float arm) { return rig.tuned[TUNE_CARRY_NEAR] * rig.tuned[TUNE_CARRY_WALK] * arm; }

/// Walks `rig` along `off` across up, `far` long — from its centre to where it walks to —, `arm`
/// its arms' mean length (`meanArm`), led on to where its walk stops (`walkStop`): as `walkTo`
/// walks it, and `walkOn` on in.
void walkOff(Rig &rig, Vec3 off, float far, float arm, float w, Vec3 up) {
  walk(rig, off / std::max(far, 1e-6f) * std::min(rig.tuned[TUNE_GAIT_LEAD], far - walkStop(rig, arm)), w, up);
}

}  // namespace

void walkOn(Rig &rig, Vec3 to, float w, Vec3 up) {
  const Targets &t = rig.reflexes.targets;
  if (!t.far[0] && !t.far[1]) return;
  Vec3 off = flat(to - rig.reflexes.own, up);
  float far = off.Length(), arm = meanArm(rig.reflexes);
  // Nearer than its walk stops, it stands: backing off brings no place nearer its shoulders.
  if (far > walkStop(rig, arm)) walkOff(rig, off, far, arm, w, up);
}

bool walkTo(Rig &rig, Vec3 to, float w, Vec3 up) {
  Vec3 off = flat(to - rig.reflexes.own, up);
  float far = off.Length(), arm = meanArm(rig.reflexes), walks = rig.tuned[TUNE_CARRY_WALK];
  if (far <= walks * arm) return false;
  walkOff(rig, off, far, arm, w, up);
  return true;
}

float leadFor(const Rig &rig, float speed, Vec3 up) { return speed / omegaNow(rig, up); }

float leadAgainst(const Rig &rig, float speed, float bears, float most, Vec3 up) {
  return leadFor(rig, speed, up) * std::max(0.0f, 1 - bears / std::max(most, 1e-3f));
}

namespace {

/// Brings arm `s`'s wrist to `goal`, its elbow out as a gripping arm's (`elbowPole`, `up` against
/// gravity), on its feet: what it holds fast with it (`holdWristAt`, posed by its grip's own arm),
/// its muscles at least `muscle` of the page's; else the arm posed there (`handTo`).
void bringWrist(Rig &rig, int s, Vec3 goal, Vec3 up, float muscle) {
  if (heldFast(rig, s).IsInvalid())
    return handTo(rig, s, goal, elbowPole(rig, s, Pose::Aimed, up), 1, Pose::Aimed, muscle, muscle, rig.tuned[TUNE_AIM_STRAIGHT]);
  holdWristAt(rig, s, goal, Pose::Aimed);
  toneArm(rig, rig.reflexes.arms[s], muscle, muscle);
}

/// The side `act` asks among `hands` (`handBit`s): the one it names, else the right, else the left;
/// -1 with none.
int sideAmong(const Act &act, uint32_t hands) {
  int named = namedSide(act);
  if (named >= 0 && (hands & handBit(named))) return named;
  return (hands & handBit(1)) ? 1 : (hands & handBit(0)) ? 0 : -1;
}

// A THROW AND A SWING: one blow, driven by the arm's joints.

/// Where a throw or a swing stands at `t`, its wind-up `wind` long (`BlowStage`): winding up;
/// driven, till its drive is over (`Drive::done`); after it — following through, or coming back.
BlowStage blowAt(const Drive &d, float t, float wind) { return t < wind ? WINDING : d.done ? AFTER : DRIVEN; }

/// How far round its trunk and its weight stand at `t`, from back (-1) to through (1) (`blowTurn`):
/// turned back over its wind-up `wind`; through as its arm drives, ahead of it — wholly by
/// `throwing.twistLead` of its wrist's way (`Drive::reached`) —; back over `after` from where its
/// drive left them.
float turnAt(const Rig &rig, const Drive &d, float t, float wind, float after) {
  BlowStage stage = blowAt(d, t, wind);
  if (stage == WINDING) return blowTurn(WINDING, t / wind, 0);
  float through = blowTurn(DRIVEN, d.reached / rig.tuned[TUNE_THROWING_TWIST_LEAD], 0);
  return stage == DRIVEN ? through : blowTurn(AFTER, (t - d.at) / after, through);
}

/// The middle of the wrists of `rig`'s hands `hands` (`handBit`s) where they stand now.
Vec3 wristsOf(const Rig &rig, uint32_t hands) {
  Vec3 middle = Vec3::sZero();
  int count = 0;
  for (int s = 0; s < 2; ++s) {
    if (!(hands & handBit(s))) continue;
    middle += wristNow(rig, rig.reflexes.arms[s]);
    ++count;
  }
  return middle / float(std::max(count, 1));
}

/// Its drive begun, each driving arm's elbow and wrist read as they stand cocked (`Drive::cocked`):
/// what each holds till its turn comes (`driveArm`).
void cock(const Rig &rig, Drive &d) {
  for (int s = 0; s < 2; ++s) {
    if (!(d.hands & handBit(s))) continue;
    const Arm &arm = rig.reflexes.arms[s];
    const RagdollPartState &upper = rig.parts[arm.upper], &lower = rig.parts[arm.lower];
    d.cocked[s][0] = (upper.nowTurn.Conjugated() * lower.nowTurn).Normalized();
    if (arm.hand >= 0) d.cocked[s][1] = (lower.nowTurn.Conjugated() * rig.parts[arm.hand].nowTurn).Normalized();
  }
  d.driven = true;
}

/// Drives arm `s` (`Acts::posed`) toward its wrist at `goal`, its elbow out as a gripping arm's
/// (`elbowPole`, `up` against gravity), its hand pointed along `along` — a throw's wrist snapped
/// along it, a swing's uncocked in line with its arm —, by its joints alone, a whip: its shoulder at
/// once, its elbow from `throwing.elbowFrom` of the drive's way (`Drive::reached`), its wrist from
/// `throwing.wristFrom`, each held as it stood cocked till then (`cock`); no hold on it
/// (`looseArm`), its muscles at `muscle` of the page's, as strong as its body leaves them
/// (`Acts::strength`): what its joints' motors turn is all that moves its hand, and what it holds.
void driveArm(Rig &rig, int s, Vec3 goal, Vec3 up, Vec3 along, const Drive &d, float muscle) {
  const Arm &arm = rig.reflexes.arms[s];
  armTo(rig, arm, goal, elbowPole(rig, s, Pose::Aimed, up), Pose::Aimed, rig.tuned[TUNE_AIM_STRAIGHT]);
  RagdollPartState &upper = rig.parts[arm.upper], &lower = rig.parts[arm.lower];
  Quat straight = lower.aimTurn;
  float elbowFrom = rig.tuned[TUNE_THROWING_ELBOW_FROM], wristFrom = rig.tuned[TUNE_THROWING_WRIST_FROM];
  float elbow = smooth((d.reached - elbowFrom) / (1 - elbowFrom)), wrist = smooth((d.reached - wristFrom) / (1 - wristFrom));
  aimAt(lower, aimedAt(upper, lower.onParent), (upper.aimTurn * d.cocked[s][0]).SLERP(straight, elbow).Normalized());
  if (arm.hand >= 0) {
    RagdollPartState &hand = rig.parts[arm.hand];
    Quat snapped = pointed(hand, (lower.aimTurn * straight.Conjugated() * hand.aimTurn).Normalized(), along);
    aimAt(hand, aimedAt(lower, hand.onParent), (lower.aimTurn * d.cocked[s][1]).SLERP(snapped, wrist).Normalized());
    tone(hand, muscle);
  }
  looseArm(rig, arm);
  toneArm(rig, arm, muscle, muscle);
  Acts &a = rig.reflexes.acts;
  a.posed = uint8_t(a.posed | handBit(s));
}

// CARRY.

/// A carry's stages (`stageOf`): its hands taken to the object and the body come down to them;
/// lifting it; holding it; letting it down; let go of it — set down, or too heavy.
enum LiftStage : int { REACHING, LIFTING, HOLDING, SETTING, LET_GO };

/// Where hand `s` takes `o`: on its side across `right`, `carry.hold` of its height under its top.
Vec3 sideOfObject(const Rig &rig, const Object &o, int s, Vec3 right, Vec3 up) {
  float high = halfAlong(o.bounds, up);
  return o.bounds.GetCenter() + up * (high * (1 - 2 * rig.tuned[TUNE_CARRY_HOLD])) +
         right * (signOf(s) * halfAlong(o.bounds, right));
}

}  // namespace

// Shared with the acts with another body (`ragdollActsBodies.cpp`), declared in `ragdollActs.h`.
Bow comeDown(const Rig &rig, float mass, float high, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  const RagdollPartState &left = rig.parts[r.arms[0].upper], &right = rig.parts[r.arms[1].upper], &pelvis = rig.parts[r.pelvis];
  float squat = rig.tuned[TUNE_CARRY_SQUAT], stooped = rig.tuned[TUNE_CARRY_STOOP];
  float shoulders = 0.5f * (clipAt(left, left.joint) + clipAt(right, right.joint)).Dot(up);
  float trunk = std::max(shoulders - clipAt(pelvis, pelvis.centre).Dot(up), 1e-3f);
  float drop = std::max(0.0f, shoulders + r.level - high - rig.tuned[TUNE_CARRY_REACH]);
  float heavy = smooth(mass / std::max(rig.tuned[TUNE_CARRY_HEAVY] * r.mass, 1e-3f));
  float stoop = std::min(stooped, std::acos(Clamp(1 - (drop - std::min(drop * heavy, squat)) / trunk, -1.0f, 1.0f)));
  return {Clamp(drop - trunk * (1 - std::cos(stoop)), 0.0f, squat), stoop};
}

void bowBy(Rig &rig, Bow bow, float share, float w) {
  Reflexes &r = rig.reflexes;
  r.crouch += bow.crouch * share * w;
  r.fold += bow.stoop * share * w;
}

Bow takeDown(Rig &rig, const Act &act, float mass, float high, float w, Vec3 up) {
  Bow bow = comeDown(rig, mass, high, up);
  float down = smooth(sinceStage(act) / rig.tuned[TUNE_CARRY_LIFT]);
  bow = {bow.crouch * down, bow.stoop * down};
  bowBy(rig, bow, 1, w);
  return bow;
}

void riseBy(const Rig &rig, float &risen, float dt) { risen = std::min(1.0f, risen + dt / rig.tuned[TUNE_CARRY_LIFT]); }

bool liftStrains(const Rig &rig, uint32_t hands, float lag, float dt, float &strained, Vec3 up) {
  const Targets &t = rig.reflexes.targets;
  float borne = 0, most = 0;
  for (int s = 0; s < 2; ++s)
    if (hands & handBit(s)) borne += t.borne[s], most += bearsAtMost(rig, s, up);
  bool strains = borne >= rig.tuned[TUNE_CARRY_STRAIN_SHARE] * most && lag > rig.tuned[TUNE_CARRY_LAG];
  strained = strains ? strained + dt : 0.0f;
  return strains;
}

namespace {

/// Where `rig` holds what it carries, reaching `depth` from its middle toward its front: before its
/// chest as `pose` reads it, `carry.gap` off its front, at `high` over its soles.
Vec3 carryPlace(const Rig &rig, float depth, float high, Vec3 up, Pose pose) {
  const RagdollPartState &chest = rig.parts[rig.reflexes.chest];
  Vec3 front = frontOf(rig, up), centre = centreAs(chest, pose);
  float off = chest.radius + depth + rig.tuned[TUNE_CARRY_GAP];
  return flat(centre, up) + front * off + up * (feetHeight(rig, up) + high);
}

/// REACHING: out of reach it walks to the object; its hands taken to its sides, it comes down to
/// them over `carry.lift` (`takeDown`); both holding it, it lifts it from as far down as it came.
void reachToCarry(Rig &rig, Act &act, const Object &o, float w, Vec3 up) {
  Reflexes &r = rig.reflexes;
  Lift &l = r.acts.handled.lift;
  if (walkTo(rig, o.bounds.GetCenter(), w, up)) return toStage(act, REACHING);
  Vec3 right = rightOf(rig, up);
  for (int s = 0; s < 2; ++s)
    if (!bearsFor(rig, s, act.body)) takeHold(rig, s, act.body, inFrame(o, sideOfObject(rig, o, s, right, up)), true);
  l.bow = takeDown(rig, act, o.mass, sideOfObject(rig, o, 0, right, up).Dot(up), w, up);
  if (handsOn(rig, act.body) != BOTH_HANDS) return;
  toStage(act, LIFTING);
  l.risen = l.strained = 0;
  l.from = o.centre.Dot(up);
  for (int s = 0; s < 2; ++s) l.closed[s] = r.targets.gripped[s];
}

/// LIFTING, HOLDING and SETTING's stance: what it came down by, less as its lift has come; and the
/// strain of a lift too heavy (`liftStrains`): its lift stops, and `carry.strain` so it lets go.
void liftOn(Rig &rig, Act &act, const Object &o, float w, float dt, Vec3 up) {
  Reflexes &r = rig.reflexes;
  Lift &l = r.acts.handled.lift;
  auto letGo = [&] {
    releaseGrips(rig, BOTH_HANDS);
    toStage(act, LET_GO);
  };
  if (stageOf(act) == LIFTING) {
    float wanted = (carryPlace(rig, l.depth, act.value, up, Pose::Loose).Dot(up) - l.from) * smooth(l.risen);
    if (!liftStrains(rig, BOTH_HANDS, wanted - (o.centre.Dot(up) - l.from), dt, l.strained, up)) riseBy(rig, l.risen, dt);
    if (l.strained > rig.tuned[TUNE_CARRY_STRAIN]) letGo();
    else if (l.risen >= 1) toStage(act, HOLDING);
  } else if (stageOf(act) == SETTING) {
    l.risen = std::max(0.0f, l.risen - dt / rig.tuned[TUNE_CARRY_LIFT]);
    float borne = r.targets.borne[0] + r.targets.borne[1];
    float longest = rig.tuned[TUNE_CARRY_SET_LONGEST] * rig.tuned[TUNE_CARRY_LIFT];
    if (l.risen <= 0 && (borne < rig.tuned[TUNE_CARRY_SET_DOWN] * o.mass || sinceStage(act) > longest)) letGo();
  }
  bowBy(rig, l.bow, 1 - smooth(l.risen), w);
}

/// A lift whose object a throw took (`Lift::thrown`): its arms are the throw's, and the body goes
/// on standing up from where its lift had come, at its lift's own pace (`riseBy`, `carry.lift`),
/// what it came down by eased out as the lift eases it (`bowBy`) — a person rises on as it winds
/// up. Dropped in the step the throw took the object, the bow of a body stooped over a box on a low
/// table went at once: its holds gave its body some 91 N·m·s about its side in one step and 255 N·s
/// up over two, and its planted soles passed that turn to its centre — 0.19 m/s back in one step,
/// a catch backward after the throw.
void riseOn(Rig &rig, Lift &l, float w, float dt) {
  riseBy(rig, l.risen, dt);
  rig.reflexes.acts.easing = rig.reflexes.acts.easing || l.risen < 1;
  bowBy(rig, l.bow, 1 - smooth(l.risen), w);
}

/// CARRY's ask (law 12): on its feet, about the object asked — another one, or asked anew, from its
/// start —, stage by stage; what it threw it leaves, standing up on from its lift (`riseOn`). What
/// it reads of the object its pose takes.
void askCarry(Rig &rig, Act &act, float w, float dt, Vec3 up) {
  Reflexes &r = rig.reflexes;
  Lift &l = r.acts.handled.lift;
  Object o;
  if (act.time == 0 || l.object != act.body) {
    l = Lift{};
    l.object = act.body;
    toStage(act, REACHING);
  }
  l.read = !l.thrown && r.phase == Phase::Standing && objectOf(act.body, o);
  if (l.thrown && r.phase == Phase::Standing) return riseOn(rig, l, w, dt);
  if (!l.read) return;
  l.centre = o.centre;
  l.depth = halfAlong(o.bounds, frontOf(rig, up));
  // Dropped — let go of, or opened past its grip —, it takes it up again; at a height of none, it
  // sets it down.
  int stage = stageOf(act);
  if ((stage == HOLDING || stage == LIFTING) && handsOn(rig, act.body) != BOTH_HANDS) toStage(act, REACHING);
  else if (stage == HOLDING && act.value <= 0) toStage(act, SETTING);
  stage = stageOf(act);
  // Holding still, or stood up again once let go, nothing of it moves the body.
  bool still = stage == HOLDING || (stage == LET_GO && sinceStage(act) >= rig.tuned[TUNE_CARRY_LIFT]);
  r.acts.easing = r.acts.easing || !still;
  if (stage == REACHING) return reachToCarry(rig, act, o, w, up);
  if (stage != LET_GO) return liftOn(rig, act, o, w, dt, up);
  // Let go of, it stands up again from where it came down.
  bowBy(rig, l.bow, (1 - smooth(l.risen)) * (1 - smooth(sinceStage(act) / rig.tuned[TUNE_CARRY_LIFT])), w);
}

/// CARRY's pose: lifting, each wrist brought from where both closed — before its trunk, which rises
/// with its legs and back — to where the object is held before its chest; holding, kept there;
/// setting down, back the way it came.
void poseCarry(Rig &rig, const Act &act, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  const Lift &l = r.acts.handled.lift;
  int stage = stageOf(act);
  if (stage == REACHING || stage == LET_GO || !l.read) return;
  Vec3 place = carryPlace(rig, l.depth, act.value, up, Pose::Aimed);
  float share = smooth(l.risen);
  for (int s = 0; s < 2; ++s) {
    if (!holds(rig, s, act.body)) continue;
    Vec3 closed = wristBefore(rig, s, l.closed[s]), held = place + wristNow(rig, r.arms[s]) - l.centre;
    holdWristAt(rig, s, closed + (held - closed) * share, Pose::Aimed);
  }
}

// PUSH, PULL.

/// PUSH or PULL's ask (law 12), the object asked: out of reach it walks to it; its hands taken on its
/// near face — at its chest's height to push, at its top to pull —, come down to them as to what it
/// carries (`comeDown`), on in while either hand's place stands out of its reach (`walkOn`); both
/// closed on it, it walks along its way — away from it to push, back to pull —, its capture point
/// led v/ω ahead (v the act's speed, ω its pendulum's rate), less as what its grips bear across up
/// nears `pushPull.strength` of its weight (`leadAgainst`).
void askPush(Rig &rig, Act &act, float w, float dt, Vec3 up) {
  Reflexes &r = rig.reflexes;
  Object o;
  if (r.phase != Phase::Standing || !objectOf(act.body, o)) return;
  Vec3 toward = flat(o.centre - r.own, up).NormalizedOr(frontOf(rig, up)), right = toward.Cross(up);
  float high = halfAlong(o.bounds, up);
  Vec3 face = o.bounds.GetCenter() - toward * halfAlong(o.bounds, toward);
  if (walkTo(rig, face, w, up)) return;
  bool pulls = act.value < 0;
  float hand = rig.parts[endOf(r.arms[1])].radius, middle = face.Dot(up);
  float at = pulls ? middle + high - hand : Clamp(rig.parts[r.chest].nowCentre.Dot(up), middle - high + hand, middle + high - hand);
  // Down to its hands' height, as it comes down to take what it carries.
  bowBy(rig, comeDown(rig, o.mass, at, up), 1, w);
  for (int s = 0; s < 2; ++s)
    if (!bearsFor(rig, s, act.body))
      takeHold(rig, s, act.body, inFrame(o, face + up * (at - middle) + right * (signOf(s) * 0.5f * rig.tuned[TUNE_GRAB_APART])), true);
  // A hand whose place stands out of its reach as its grab last read it steps it on in (`walkOn`):
  // a face low enough that, its walk stopped `carry.walk` off it, its arms reach down to it no
  // further than its come-down brings its shoulders.
  walkOn(rig, face, w, up);
  // Both hands closed on it — fast, or by a point on what a page's joint holds (a door, a cart on its
  // wheels) —, it walks; a point grip's wrist held before its trunk where it closed (`pullArm`).
  uint32_t on = handsWhere([&](int s) { return r.targets.grip[s] && reachesFor(rig, s, act.body); });
  if (on != BOTH_HANDS) return;
  r.acts.steer |= on & ~handsOn(rig, act.body);
  float most = rig.tuned[TUNE_PUSH_PULL_STRENGTH] * r.mass * pullOn(rig) * strengthOf(rig);
  float lead = leadAgainst(rig, std::abs(act.value), gripsBear(rig, BOTH_HANDS, up, dt).Length(), most, up);
  walk(rig, (pulls ? -toward : toward) * lead, w, up);
}

// THROW.

/// Plans the throw `act` asks of what its hands hold (`Drive`): the object the side asked holds —
/// the right's, else the left's —, with one hand for one of `throwing.oneHand` of its mass or less,
/// else with all that hold it; its release point, in its arm's lengths from its shoulder — one hand
/// `throwing.overAhead` before it and `throwing.overUp` over it, overarm; both `throwing.passAhead`
/// before its chest and `throwing.passDown` under its shoulders, a heave from the chest —; its path
/// — `throwing.draw` back from its release point along its way, `throwing.passDraw` of that with
/// both hands (`ragdollActs.h` law 12) —, steeper than its arc by `throwing.arcOver` for a point
/// higher than it; and the speed along it its point asks.
void planThrow(Rig &rig, const Act &act, Drive &d, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  d = Drive{};
  int s = sideAmong(act, fastHands(rig));
  Object o;
  if (s < 0 || !objectOf(heldFast(rig, s), o)) return;
  d.object = heldFast(rig, s);
  uint32_t hands = handsOn(rig, d.object);
  bool one = hands != BOTH_HANDS || o.mass <= rig.tuned[TUNE_THROWING_ONE_HAND] * r.mass;
  d.hands = one ? handBit(s) : hands;
  // The throwing arms: their shoulders' and their wrists' middles, their mean length, and where
  // each wrist holds it before its trunk — its wind-up's start.
  Vec3 shoulder = Vec3::sZero(), wrist = Vec3::sZero();
  float length = 0, share = one ? 1.0f : 0.5f;
  for (int k = 0; k < 2; ++k) {
    if (!(d.hands & handBit(k))) continue;
    const Arm &arm = r.arms[k];
    shoulder += shoulderOf(rig, arm, Pose::Loose) * share;
    wrist += wristNow(rig, arm) * share;
    length += armOf(arm) * share;
    d.closed[k] = r.targets.gripped[k];
  }
  Vec3 way = wayOf(rig, act, shoulder, up);
  if (way.IsNearZero()) way = frontOf(rig, up);
  Vec3 release = one ? way * rig.tuned[TUNE_THROWING_OVER_AHEAD] + up * rig.tuned[TUNE_THROWING_OVER_UP]
                     : way * rig.tuned[TUNE_THROWING_PASS_AHEAD] - up * rig.tuned[TUNE_THROWING_PASS_DOWN];
  d.to = shoulder + release * length;
  // At its arc, or steeper for a point higher than it: the speed the ballistic path to it asks.
  float angle = rig.tuned[TUNE_THROWING_ARC];
  Vec3 point;
  if (pointed(act) && pointOf(act, point)) {
    Vec3 off = point - (d.to + o.centre - wrist);
    float across = flat(off, up).Length(), rise = off.Dot(up), pull = o.gravity.Length();
    angle = std::max(angle, std::atan2(rise, across) + rig.tuned[TUNE_THROWING_ARC_OVER]);
    float lift = across * std::tan(angle) - rise;
    if (lift > 1e-4f) d.speed = across * std::sqrt(pull / (2 * lift)) / std::cos(angle);
  }
  d.way = way * std::cos(angle) + up * std::sin(angle);
  d.length = rig.tuned[TUNE_THROWING_DRAW] * (one ? 1.0f : rig.tuned[TUNE_THROWING_PASS_DRAW]);
  d.from = d.to - d.way * d.length;
}

/// A throw's drive `drive` seconds in, at the act's time `time`: how far along its path its wrists
/// have come (`Drive::reached`); it lets go once what it throws goes along its throw as fast as its
/// point asks, once its wrists are past its release point, or at its longest (`throwing.driveMost`)
/// — what it throws leaves at what its arm gave it, as fast and as straight.
void driveThrow(Rig &rig, Drive &d, float drive, float time) {
  if (!d.driven) cock(rig, d);
  d.reached = std::max(d.reached, (wristsOf(rig, d.hands) - d.from).Dot(d.way) / std::max(d.length, 1e-3f));
  Object o;
  bool fast = d.speed > 0 && objectOf(d.object, o) && o.velocity.Dot(d.way) >= d.speed;
  if (!fast && d.reached < 1 && drive < rig.tuned[TUNE_THROWING_DRIVE_MOST]) return;
  releaseGrips(rig, d.hands);
  d.done = true;
  d.at = time;
}

/// THROW's ask (law 12): planned as it is asked — what it carried left to the throw from then on
/// (`Lift::thrown`) —, its other hand let go of for a throw with one; driven past its wind-up
/// (`driveThrow`); its trunk and its weight turned toward its throwing side — none with both hands
/// — and back over its wind-up, through ahead of its arm, then back (`turnAt`, `throwStance`).
void askThrow(Rig &rig, Act &act, float w, Vec3 up) {
  Reflexes &r = rig.reflexes;
  Drive &d = r.acts.handled.toss;
  if (act.time == 0) {
    planThrow(rig, act, d, up);
    if (d.hands) releaseGrips(rig, handsOn(rig, d.object) & ~d.hands);
    if (d.hands && r.acts.handled.lift.object == d.object) r.acts.handled.lift.thrown = true;
  }
  if (!d.hands || r.phase != Phase::Standing) return;
  float wind = rig.tuned[TUNE_THROWING_WIND_UP];
  if (blowAt(d, act.time, wind) == DRIVEN) driveThrow(rig, d, act.time - wind, act.time);
  float side = d.hands == BOTH_HANDS ? 0.0f : signOf(sideAmong(act, d.hands));
  throwStance(r.acts, up, flat(d.way, up).NormalizedOr(frontOf(rig, up)), side * rig.tuned[TUNE_THROWING_TWIST],
              rig.tuned[TUNE_THROWING_LEAN], turnAt(rig, d, act.time, wind, rig.tuned[TUNE_THROWING_FOLLOW]), w);
}

/// THROW's pose: over its wind-up each wrist from where it held the object as it was planned to its
/// path's start, its arm held; driven, each arm by its joints toward its path's end past its release
/// point — `throwing.followOn` of its arm on along its throw — (`driveArm`), at `throwing.tone` of
/// its muscle; let go of, that far on along its throw and `throwing.followDown` of its arm down.
void poseThrow(Rig &rig, const Act &act, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  const Drive &d = r.acts.handled.toss;
  if (!d.hands) return;
  float wind = rig.tuned[TUNE_THROWING_WIND_UP], followOn = rig.tuned[TUNE_THROWING_FOLLOW_ON];
  BlowStage stage = blowAt(d, act.time, wind);
  Vec3 middle = wristsOf(rig, d.hands);
  for (int s = 0; s < 2; ++s) {
    if (!(d.hands & handBit(s))) continue;
    float length = armOf(r.arms[s]);
    Vec3 spread = wristNow(rig, r.arms[s]) - middle;
    if (stage == WINDING) {
      Vec3 held = wristBefore(rig, s, d.closed[s]);
      bringWrist(rig, s, held + (d.from + spread - held) * smooth(act.time / wind), up, 1);
    } else if (stage == DRIVEN) {
      driveArm(rig, s, d.to + spread + d.way * (followOn * length), up, d.way, d, rig.tuned[TUNE_THROWING_TONE]);
    } else {
      float on = smooth((act.time - d.at) / rig.tuned[TUNE_THROWING_FOLLOW]);
      bringWrist(rig, s, d.to + spread + (d.way * followOn - up * rig.tuned[TUNE_THROWING_FOLLOW_DOWN]) * (length * on), up, 1);
    }
  }
}

// CATCH.

/// The seconds `rig`'s free arms take to sweep to `at` at a catch's speed (`catching.speed`,
/// `catching.rise`, `sweepTime`), each from where it points now — its sweep's way, else its wrist's
/// from its shoulder —: the slower of them; none with no free arm.
float sweepsTo(const Rig &rig, Vec3 at) {
  const Reflexes &r = rig.reflexes;
  float fastest = rig.tuned[TUNE_CATCHING_SPEED], rise = rig.tuned[TUNE_CATCHING_RISE], most = 0;
  for (int s = 0; s < 2; ++s) {
    if (!armFree(rig, s)) continue;
    const Arm &arm = r.arms[s];
    const RagdollPartState &upper = rig.parts[arm.upper];
    Vec3 shoulder = nowAt(upper, upper.joint);
    Vec3 way = r.targets.aiming[s] ? r.targets.aimWay[s] : (wristNow(rig, arm) - shoulder).NormalizedOr(Vec3::sZero());
    Vec3 to = (at - shoulder).NormalizedOr(way);
    most = std::max(most, sweepTime(std::acos(Clamp(way.Dot(to), -1.0f, 1.0f)), fastest, rise));
  }
  return most;
}

/// Whether `at` stands where `rig`'s hands meet what comes: within `catching.reach` of the middle
/// of its shoulders, `shoulders`, and before them along `front`.
bool meets(const Rig &rig, Vec3 at, Vec3 shoulders, Vec3 front) {
  Vec3 off = at - shoulders;
  float reach = rig.tuned[TUNE_CATCHING_REACH];
  return off.Dot(front) > 0 && off.LengthSq() <= reach * reach;
}

/// Where `rig`'s hands meet what comes, `o`: of its path under gravity, from `from` seconds on to
/// `catching.ahead`, a world step apart, what stands where they meet it (`meets`) — the first point
/// its free arms sweep to in time, `wait` seconds of its reaction waited out first (`sweepsTo`),
/// else the last before it passes them, nearest the body: the most time they have.
bool meetOf(const Rig &rig, const Object &o, float from, float wait, Vec3 &meet, Vec3 up) {
  Vec3 front = frontOf(rig, up), shoulders = shouldersOf(rig, Pose::Loose);
  float step = world().fixedStep, ahead = rig.tuned[TUNE_CATCHING_AHEAD];
  bool found = false;
  for (float t = from; t <= ahead; t += step) {
    Vec3 at = o.centre + o.velocity * t + o.gravity * (0.5f * t * t);
    if (!meets(rig, at, shoulders, front)) {
      if (found) break;
      continue;
    }
    meet = at;
    found = true;
    if (t >= wait + sweepsTo(rig, at)) break;
  }
  return found;
}

/// Reads where what comes, `o`, meets `rig` for its catch `c`, at the act's time `time`, a step of
/// `dt`, as its path changes: flying free — its velocity what its path at the last step asked, within
/// what would carry it its hand's radius off over `catching.ahead` — the meeting found stands, and a
/// path known to come nowhere within reach is read on only over the time it has not been; else — in
/// a hand, struck, landed — it is met where it is while it stands where its hands meet it
/// (`meets`), read so again at each step (`Catching::strayed`), and none is found elsewhere till it
/// flies free. Read the first time, it strayed off no path: its own is read at the next step,
/// wherever it flies. Met there where it stood, what already flew within reach as the catch was
/// asked was swept to where it stood at every step it stayed there, never where its path came.
void readPath(const Rig &rig, Catching &c, const Object &o, float time, float dt, Vec3 up) {
  float hand = rig.parts[endOf(rig.reflexes.arms[0])].radius, ahead = rig.tuned[TUNE_CATCHING_AHEAD];
  bool free = c.read && !c.strayed && (o.velocity - c.expect).Length() * ahead <= hand;
  c.expect = o.velocity + o.gravity * dt;
  if (!free) {
    // What struck its chest its hands go to where it is, and close on as they touch it: met
    // nowhere till it flew free again, a 21 kg crate at 7.8 m/s, on its chest 0.03 s past its
    // reaction, was swept to only at the steps it flew free, its hands left 0.33 m off it, and it
    // knocked the body over unheld.
    c.found = c.read && meets(rig, o.centre, shouldersOf(rig, Pose::Loose), frontOf(rig, up));
    c.meet = o.centre;
    c.strayed = c.found;
    c.checked = time;
  } else if (!c.found && time + ahead > c.checked) {
    c.found = meetOf(rig, o, std::max(0.0f, c.checked - time), std::max(0.0f, reactionOf(rig) - time), c.meet, up);
    if (!c.found) c.checked = time + ahead;
  }
  c.read = true;
}

/// CATCH's ask (law 12), the object asked: caught, the seconds since — and each hand still free
/// closed on it as it touches it too, swept to its side of it where it is now —; else where it meets
/// what comes (`readPath`), and from a reaction after it is asked, on its feet, each free hand closed
/// on it as it touches (`gripOnTouch`).
void askCatch(Rig &rig, Act &act, float dt, Vec3 up) {
  Reflexes &r = rig.reflexes;
  Catching &c = r.acts.handled.catching;
  if (act.time == 0) c = Catching{};
  Object o;
  if (!objectOf(act.body, o)) return;
  if (uint32_t on = handsOn(rig, act.body)) {
    // Each hand's wrist as it closed, kept for its give: the second may close after the first.
    for (int s = 0; s < 2; ++s) {
      if (!c.caught) c.kept[s] = false;
      if (!(on & handBit(s)) || c.kept[s]) continue;
      c.closed[s] = r.targets.gripped[s];
      c.kept[s] = true;
    }
    c.since = c.caught ? c.since + dt : 0.0f;
    c.caught = true;
    c.meet = o.centre;
    for (int s = 0; r.phase == Phase::Standing && s < 2; ++s)
      if (!(on & handBit(s)) && armFree(rig, s) && gripOnTouch(rig, s, act.body)) r.targets.grabStrength[s] = r.targets.pull[s] = 0;
    return;
  }
  c.caught = false;
  readPath(rig, c, o, act.time, dt, up);
  if (!c.found || r.phase != Phase::Standing || act.time < reactionOf(rig)) return;
  c.across = halfAlong(o.bounds, rightOf(rig, up));
  // A hand busy — gripping or reaching for what the page asked, aiming, holding a weapon, spared —
  // is none of the catch's (`armFree`).
  for (int s = 0; s < 2; ++s)
    if (armFree(rig, s) && gripOnTouch(rig, s, act.body)) r.targets.grabStrength[s] = r.targets.pull[s] = 0;
}

/// CATCH's pose: caught, the wrists that hold it drawn back from where they closed toward its chest
/// by `catching.give` over `catching.absorb`; else — and a hand still free once it is caught, to
/// where it is — a reaction after it is asked, each free hand swept about its shoulder at the arm's
/// speed (`sweepArm`, `aim.speed`, `Acts::posed`) to its side of where it meets what comes — its
/// surface `catching.inside` of its end's radius within it, met as it comes —, its arm at
/// `catching.tone`.
void poseCatch(Rig &rig, const Act &act, Vec3 up) {
  Reflexes &r = rig.reflexes;
  const Catching &c = r.acts.handled.catching;
  Vec3 front = frontOf(rig, up), right = front.Cross(up);
  float tone = rig.tuned[TUNE_CATCHING_TONE], within = rig.tuned[TUNE_CATCHING_INSIDE], straight = rig.tuned[TUNE_AIM_STRAIGHT];
  for (int s = 0; s < 2; ++s) {
    const Arm &arm = r.arms[s];
    if (c.caught && holds(rig, s, act.body)) {
      // Going back at once with what it caught, slowing to a stop: (1 − (1 − t/T)²) of the way.
      float left = 1 - std::min(c.since / rig.tuned[TUNE_CATCHING_ABSORB], 1.0f);
      float give = rig.tuned[TUNE_CATCHING_GIVE] * (1 - left * left);
      bringWrist(rig, s, wristBefore(rig, s, c.closed[s]) - front * give, up, tone);
      continue;
    }
    if (!c.found || act.time < reactionOf(rig) || !armFree(rig, s)) continue;
    // Its end's centre a radius off its side face, less how far within its surface reaches.
    float radius = rig.parts[endOf(arm)].radius, inside = within * radius;
    Vec3 shoulder = shoulderOf(rig, arm, Pose::Aimed), to = c.meet + right * (signOf(s) * (c.across + (radius - inside))) - shoulder;
    sweepArm(rig, s, to.NormalizedOr(front), world().fixedStep, rig.tuned[TUNE_CATCHING_SPEED], rig.tuned[TUNE_CATCHING_RISE]);
    r.acts.posed = uint8_t(r.acts.posed | handBit(s));
    handTo(rig, s, shoulder + r.targets.aimWay[s] * to.Length(), elbowPole(rig, s, Pose::Aimed, up), 1, Pose::Aimed, tone, tone, straight);
  }
}

// SWING.

/// How far past `rig`'s wrist `s` what it holds, `id`, reaches: from the wrist to the end of its
/// longest side farther from it, metres — its bounds read in its centre-of-mass frame, where its
/// shape stands —; -1 for none, gone, or one nothing moves.
float reachPast(const Rig &rig, int s, BodyID id) {
  BodyLockRead lock(world().system->GetBodyLockInterfaceNoLock(), id);
  if (id.IsInvalid() || !lock.Succeeded() || !lock.GetBody().IsDynamic()) return -1;
  const Body &body = lock.GetBody();
  AABox bounds = body.GetShape()->GetLocalBounds();
  Vec3 half = bounds.GetExtent(), middle = bounds.GetCenter();
  int k = half.GetX() >= half.GetY() && half.GetX() >= half.GetZ() ? 0 : half.GetY() >= half.GetZ() ? 1 : 2;
  Vec3 along = Vec3::sZero();
  along.SetComponent(uint(k), half[uint(k)]);
  Vec3 wrist = Vec3(body.GetCenterOfMassTransform().InversedRotationTranslation() * RVec3(wristNow(rig, rig.reflexes.arms[s])));
  return std::max((middle + along - wrist).Length(), (middle - along - wrist).Length());
}

/// Plans the swing `act` asks (`Drive`): with what the hand asked carries — the right's, else the
/// left's —, its wrist on an arc about its shoulder (`ragdollActs.h` law 12), `aim.farthest` of its
/// arm out, whose plane, tilted `swing.tilt` from level, holds the way to the point, what it swings
/// reaching through the point at the blow.
void planSwing(Rig &rig, const Act &act, Drive &d, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  d = Drive{};
  uint32_t carrying = handsWhere([&](int s) { return !carriedBy(rig, s).IsInvalid(); });
  int s = sideAmong(act, carrying);
  float length = s < 0 ? -1.0f : reachPast(rig, s, carriedBy(rig, s));
  if (length < 0) return;
  const Arm &arm = r.arms[s];
  d.object = carriedBy(rig, s);
  d.hands = handBit(s);
  Vec3 wrist = wristNow(rig, arm), centre = shoulderOf(rig, arm, Pose::Loose);
  d.radius = rig.tuned[TUNE_AIM_FARTHEST] * armOf(arm);
  Vec3 point, front = frontOf(rig, up);
  if (!pointed(act) || !pointOf(act, point)) point = centre + wayOf(rig, act, centre, up) * (d.radius + length);
  Vec3 out = (point - centre).NormalizedOr(front), level = flat(out, up).NormalizedOr(front);
  Vec3 normal = Quat::sRotation(level, -signOf(s) * rig.tuned[TUNE_SWING_TILT]) * up;
  normal = (normal - out * normal.Dot(out)).NormalizedOr(up);
  d.from = centre;
  d.to = out;
  d.way = normal.Cross(out) * signOf(s);
  d.start = std::atan2((wrist - centre).Dot(d.way), (wrist - centre).Dot(d.to));
}

/// Where a swing's wrist stands at `angle` on its arc (`Drive`), radians from the blow.
Vec3 arcAt(const Drive &d, float angle) { return d.from + (d.to * std::cos(angle) + d.way * std::sin(angle)) * d.radius; }

/// The angle on its arc a swing's wrist has come to (`Drive::reached`), from `swing.back` behind its
/// blow to `swing.through` past it.
float swungTo(const Rig &rig, const Drive &d) {
  float back = rig.tuned[TUNE_SWING_BACK];
  return -back + d.reached * (back + rig.tuned[TUNE_SWING_THROUGH]);
}

/// A swing's drive `drive` seconds in, at the act's time `time`, by arm `s`: how far round its arc
/// its wrist has come (`Drive::reached`) and the fastest it went; over once its wrist slows under
/// `swing.struck` of that past `swing.blowFrom` of its way back to the blow — what it swings stopped
/// by what it met, short of its follow-through's end by more than `swing.ahead`: its blow landed,
/// its arm yields by `swing.give`, its jar in its grip; there, swung through —, or at its longest
/// (`throwing.driveMost`).
void driveSwing(Rig &rig, int s, Drive &d, float drive, float time) {
  if (!d.driven) cock(rig, d);
  const Arm &arm = rig.reflexes.arms[s];
  const RagdollPartState &lower = rig.parts[arm.lower];
  float back = rig.tuned[TUNE_SWING_BACK], through = rig.tuned[TUNE_SWING_THROUGH];
  Vec3 tip = wristNow(rig, arm), off = tip - d.from;
  float was = swungTo(rig, d), angle = was + std::remainder(std::atan2(off.Dot(d.way), off.Dot(d.to)) - was, 2 * JPH_PI);
  d.reached = std::max(d.reached, (angle + back) / (back + through));
  float speed = speedAt(lower, tip).Length();
  d.fastest = std::max(d.fastest, speed);
  bool slowed = angle >= -(1 - rig.tuned[TUNE_SWING_BLOW_FROM]) * back && speed < rig.tuned[TUNE_SWING_STRUCK] * d.fastest;
  if (!slowed && drive < rig.tuned[TUNE_THROWING_DRIVE_MOST]) return;
  d.done = true;
  d.at = time;
  if (!slowed || angle + rig.tuned[TUNE_SWING_AHEAD] >= through) return;
  for (int i : {arm.upper, arm.lower, arm.hand})
    if (i >= 0) rig.parts[i].yield = std::max(rig.parts[i].yield, rig.tuned[TUNE_SWING_GIVE]);
}

/// SWING's ask (law 12): planned as it is asked; driven past its wind-up (`driveSwing`); its trunk
/// turned toward its side and its weight leant `strike.lean` as far round as it stands (`turnAt`,
/// `throwStance`).
void askSwing(Rig &rig, Act &act, float w, Vec3 up) {
  Reflexes &r = rig.reflexes;
  Drive &d = r.acts.handled.blow;
  if (act.time == 0) planSwing(rig, act, d, up);
  if (!d.hands || r.phase != Phase::Standing) return;
  float wind = rig.tuned[TUNE_SWING_WIND_UP];
  int s = d.hands == handBit(1) ? 1 : 0;
  if (blowAt(d, act.time, wind) == DRIVEN) driveSwing(rig, s, d, act.time - wind, act.time);
  throwStance(r.acts, up, flat(d.to, up).NormalizedOr(frontOf(rig, up)), signOf(s) * rig.tuned[TUNE_SWING_TWIST],
              rig.tuned[TUNE_STRIKE_LEAN], turnAt(rig, d, act.time, wind, rig.tuned[TUNE_SWING_RECOVER]), w);
}

/// SWING's pose: wound up along its arc from where its wrist stood to `swing.back` behind its blow,
/// its arm held; driven, its arm by its joints toward its arc `swing.ahead` ahead of its wrist — the
/// shortest turn there goes the way round its arc —, its follow-through's end at the most
/// (`driveArm`), at `strike.tone` of its muscle; then back over `swing.recover` from where its drive
/// left it.
void poseSwing(Rig &rig, const Act &act, Vec3 up) {
  const Drive &d = rig.reflexes.acts.handled.blow;
  if (!d.hands) return;
  int s = d.hands == handBit(1) ? 1 : 0;
  float wind = rig.tuned[TUNE_SWING_WIND_UP], angle = swungTo(rig, d);
  BlowStage stage = blowAt(d, act.time, wind);
  if (stage == DRIVEN) {
    float at = std::min(angle + rig.tuned[TUNE_SWING_AHEAD], rig.tuned[TUNE_SWING_THROUGH]);
    Vec3 goal = arcAt(d, at);
    return driveArm(rig, s, goal, up, (goal - d.from).NormalizedOr(d.to), d, rig.tuned[TUNE_STRIKE_TONE]);
  }
  if (stage == WINDING) angle = d.start + (-rig.tuned[TUNE_SWING_BACK] - d.start) * smooth(act.time / wind);
  else angle += (d.start - angle) * smooth((act.time - d.at) / rig.tuned[TUNE_SWING_RECOVER]);
  bringWrist(rig, s, arcAt(d, angle), up, 1);
}

}  // namespace

void askObjects(Rig &rig, uint32_t kind, Act &act, float w, float dt, Vec3 up) {
  // Its hands are its arms': with none, they ask nothing.
  if (!twoArms(rig)) return;
  switch (kind) {
    case ACT_CARRY: askCarry(rig, act, w, dt, up); break;
    case ACT_PUSH_PULL: askPush(rig, act, w, dt, up); break;
    case ACT_THROW_OBJECT: askThrow(rig, act, w, up); break;
    case ACT_CATCH_OBJECT: askCatch(rig, act, dt, up); break;
    case ACT_SWING: askSwing(rig, act, w, up); break;
    default: break;
  }
}

void poseObjects(Rig &rig, Pose pose, Vec3 up) {
  const Acts &a = rig.reflexes.acts;
  if (pose != Pose::Aimed || !twoArms(rig)) return;
  // What throws, catches or swings poses over what carries: the later the stronger.
  if (shareOf(a, ACT_CARRY) > 0) poseCarry(rig, a.all[ACT_CARRY], up);
  if (shareOf(a, ACT_CATCH_OBJECT) > 0) poseCatch(rig, a.all[ACT_CATCH_OBJECT], up);
  if (shareOf(a, ACT_THROW_OBJECT) > 0) poseThrow(rig, a.all[ACT_THROW_OBJECT], up);
  if (shareOf(a, ACT_SWING) > 0) poseSwing(rig, a.all[ACT_SWING], up);
}

void objectsPush(Rig &rig, float dt, Vec3 up, Vec3 &held) {
  const Acts &a = rig.reflexes.acts;
  float w = std::max({shareOf(a, ACT_PUSH_PULL), shareOf(a, ACT_THROW_OBJECT), shareOf(a, ACT_CATCH_OBJECT), shareOf(a, ACT_SWING)});
  if (w <= 0) return;
  // What its hands bear of what they hold reaches its trunk through its arms, as a person's do:
  // the holds that move its hands give its body none of their own (`applyDrive`), so what holds
  // them back holds the body back. Its balance leans into it as into any steady push, no push of
  // its own added: one would be felt twice. A hand an act drives by its joints alone
  // (`Acts::posed`) is no steady push. Nor is the share of what a hand holds that its centre
  // weighs as its own (`Carried::load` of that body's mass, `measureParts`): held as one body with
  // it, that share is moved from within — of a pull F from a body of mass m its centre counts L
  // of, (1 − L/m)·F comes from without. Leant into whole, a body winding up to throw the 1.4 kg
  // box it carried read its capture point 0.12 m ahead of where its own velocity put it and leant
  // back against its hand's pull: its ground pushed it 14 N·s back over its wind-up, its capture
  // point past its heels as its arm drove, and it stepped back after the throw.
  uint32_t felt = fastHands(rig) & ~uint32_t(a.posed);
  // What its centre counts of a body both its hands hold is read once.
  BodyID read;
  float counted = 0;
  for (int s = 0; s < 2; ++s) {
    if (!(felt & handBit(s))) continue;
    if (BodyID id = heldFast(rig, s); id != read) counted = countedOf(rig, id), read = id;
    held += gripsBear(rig, handBit(s), up, dt) * ((1 - counted) * w);
  }
}

void endObjects(Rig &rig, uint32_t kind) {
  Acts &a = rig.reflexes.acts;
  Targets &t = rig.reflexes.targets;
  // What it was asked to carry, push, pull or catch it lets go of, its hands still reaching for it
  // too (`handsFor`); what a catch swept its free hands by ends with it — a reach or an aim sweeps
  // anew (`sweepArm`); what a throw or a swing drove is forgotten, which its length reads
  // (`objectsLast`).
  BodyID body = a.all[kind].body;
  bool held = kind == ACT_CARRY || kind == ACT_PUSH_PULL || kind == ACT_CATCH_OBJECT;
  if (held && !body.IsInvalid()) releaseGrips(rig, handsFor(rig, body));
  if (kind == ACT_CATCH_OBJECT)
    for (int s = 0; s < 2; ++s)
      if (handFree(rig, s)) t.aiming[s] = false;
  if (kind == ACT_THROW_OBJECT) a.handled.toss = Drive{};
  if (kind == ACT_SWING) a.handled.blow = Drive{};
}

float objectsLast(const Rig &rig, uint32_t kind) {
  bool thrown = kind == ACT_THROW_OBJECT;
  if (!thrown && kind != ACT_SWING) return 0;
  // Its wind-up, its drive — over where its arm left it (`Drive::done`), at the longest
  // `throwing.driveMost` —, then its follow-through or its recovery.
  const Handling &h = rig.reflexes.acts.handled;
  const Drive &d = thrown ? h.toss : h.blow;
  float after = rig.tuned[thrown ? TUNE_THROWING_FOLLOW : TUNE_SWING_RECOVER];
  if (d.done) return d.at + after;
  return rig.tuned[thrown ? TUNE_THROWING_WIND_UP : TUNE_SWING_WIND_UP] + rig.tuned[TUNE_THROWING_DRIVE_MOST] + after;
}

}  // namespace trillion
