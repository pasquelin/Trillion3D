// Lying after the fall (`ragdollReflexes.h`, control law 4): it writhes about the pose it came to
// rest in, the motion fading, then relaxes, none of its muscles holding a limb up off what it lies
// on; at rest, it tells it, and whether it lies face down.
#include "ragdollArms.h"

#include <Jolt/Physics/Body/BodyInterface.h>

#include <limits>

using namespace JPH;

namespace trillion {

namespace {

/// Whether every part of `rig` moves slower than `times` rest's speeds (`writhe.restSpeed`,
/// `writhe.restSpin`) — none torn off, a body of its own (`ragdollTear.cpp`).
bool resting(const Rig &rig, float times = 1) {
  float speed = Square(rig.tuned[TUNE_WRITHE_REST_SPEED] * times), spin = Square(rig.tuned[TUNE_WRITHE_REST_SPIN] * times);
  for (const RagdollPartState &part : rig.parts)
    if (!part.torn && (part.speed.LengthSq() > speed || part.spin.LengthSq() > spin)) return false;
  return true;
}

/// What is left of `rig`'s writhe, from 1 as it lies down to 0 once it has faded; none of one
/// nothing poses (`unposed`): knocked out, or gone limp after a shot.
float writhing(const Rig &rig) {
  const Reflexes &r = rig.reflexes;
  // Nothing posing it, it writhes not; else as strongly as it reacts (`fall.reactions`).
  float span = unposed(r) ? 0.0f : rig.tuned[TUNE_WRITHE_TIME] * r.inFall.writhe;
  return span > 0 ? std::max(0.0f, 1 - r.time / span) : 0.0f;
}

/// Each part's turn in its parent's as `rig` lies now: the pose its muscles keep while it lies.
void measureLie(Rig &rig) {
  for (RagdollPartState &part : rig.parts)
    if (part.parent >= 0) part.lie = (rig.parts[part.parent].nowTurn.Conjugated() * part.nowTurn).Normalized();
}

/// Tells whether `rig` lies face down: its pelvis's front turned below the horizon.
void tellSide(Rig &rig) {
  Reflexes &r = rig.reflexes;
  r.bits &= ~uint32_t(RAGDOLL_STATUS_FACE_DOWN);
  Vec3 front = rig.parts[r.pelvis].nowTurn * r.front;
  if (front.Dot(upward()) < 0) r.bits |= RAGDOLL_STATUS_FACE_DOWN;
}

/// At rest: it tells it, and whether it lies face down; its muscles keep the pose it rests in. What
/// stirs it is counted from now: put to sleep by a step, the motion it last had is not a stir; what
/// it sinks by from the height its centre rests at is its own (`sinksAlone`).
void rest(Rig &rig) {
  Reflexes &r = rig.reflexes;
  r.phase = Phase::Rested;
  r.stirred = 0;
  r.bits |= RAGDOLL_STATUS_RESTED;
  r.restHeight = r.own.Dot(upward());
  tellSide(rig);
  measureLie(rig);
}

}  // namespace

/// The most muscle each joint of `rig` may hold its limb with as it lies now — its part and every
/// part hanging from it, none torn off —, one a part by rank, a muscle as its motor reads one
/// (`torqueAt`): its limb raised over its joint and its target (`RagdollPartState::local`, set
/// before) turning it up, its centre risen `e` of the way from level to straight up, what gives
/// 1 − e of the torque its weight makes about the joint across `up` now, under the pull it lies in
/// (`pullOn`); a limb level or hanging, one its target turns down, and the root, unbounded. So
/// held, a limb raised is held short of its weight at every height, however strong its tone, and
/// comes down onto what it lies on — slowly near level, near upright as freely as a slack one —;
/// and a muscle drawing it down the way its weight takes it, which holds nothing up, lets it down
/// at its tone: a lying body's every joint (`lie`), and a fallen one's knees and ankles once it is
/// down (`ragdollBrace.cpp` legsInFall). Bounded whichever way its target turned it, a shin
/// standing near upright over its knee, where its weight makes next to no torque, got next to none
/// from a knee drawing it down behind toward the pose the body stood in, and balanced there till
/// the body's motion tipped it: the test humanoid tackled forward lay on its chest from 0.55 s with
/// both shins up to 88°, down only at 2 s. One walk from the last part to the first, each part's
/// parents before it, its sums about the body's own centre (`Reflexes::own`): no world coordinate
/// summed.
const std::vector<float> &holdsAtMost(const Rig &rig, Vec3 up) {
  static std::vector<float> most, mass;
  static std::vector<Vec3> moment;
  size_t n = rig.parts.size();
  most.assign(n, std::numeric_limits<float>::infinity());
  mass.assign(n, 0.0f);
  moment.assign(n, Vec3::sZero());
  Vec3 own = rig.reflexes.own;
  float pull = pullOn(rig), loads = rig.tuned[TUNE_MUSCLE_LOADS];
  for (size_t i = n; i-- > 0;) {
    const RagdollPartState &part = rig.parts[i];
    if (part.torn) continue;
    mass[i] += part.mass;
    moment[i] += (part.nowCentre - own) * part.mass;
    if (part.parent < 0) continue;
    const RagdollPartState &parent = rig.parts[size_t(part.parent)];
    mass[size_t(part.parent)] += mass[i];
    moment[size_t(part.parent)] += moment[i];
    // Its mass times the way from its joint to its centre.
    Vec3 lever = moment[i] - (nowAt(part, part.joint) - own) * mass[i];
    float rise = lever.Dot(up), reach = lever.Length();
    if (rise <= 0 || reach <= 0 || part.load <= 0) continue;
    // The turn, in the world, from where it stands to its target on its parent as it stands — its
    // axis by the sine of half its angle, the shorter way —: turned so, its centre going down, its
    // muscle draws it the way its weight does.
    Quat toward = parent.nowTurn * part.local * part.nowTurn.Conjugated();
    Vec3 axis = toward.GetW() < 0 ? -toward.GetXYZ() : toward.GetXYZ();
    if (axis.Cross(lever).Dot(up) < 0) continue;
    most[i] = (1 - rise / reach) * pull * flat(lever, up).Length() / (loads * part.load);
  }
  return most;
}

void beginLying(Rig &rig) {
  Reflexes &r = rig.reflexes;
  r.phase = Phase::Lying;
  r.time = r.still = r.stirred = 0;
  // Landed, its hands brace it no more; against the wall it was going over, it goes over no more.
  r.bits &= ~uint32_t(RAGDOLL_STATUS_BRACED);
  endWall(r);
  measureLie(rig);
}

namespace {

/// Whether part `i` of `rig` is of an arm whose hand grips (`grips`: a hand of it does): it keeps
/// its pose and its whole muscle lying, as every reflex leaves such a hand to its grip (`handFree`).
bool gripsWith(const Rig &rig, bool grips, size_t i) { return grips && ofGrippingArm(rig, int(i)); }

/// The lying `rig`'s targets, what is left of its writhe swinging `swing` radians: the pose it lies
/// in, each joint swung about its bend at its own rate — `writhe.spread` faster for each of four in a
/// row from `writhe.period`'s — and phase (`writhe.phase` on from the one before), the motion never
/// repeating in step; its writhe faded, the pose itself. An arm whose hand grips (`grips`) keeps it
/// all along: two arms writhing each its own way would wrench what both hold.
void writheTargets(Rig &rig, float swing, bool grips) {
  float slowest = 1 / rig.tuned[TUNE_WRITHE_PERIOD];
  float spread = rig.tuned[TUNE_WRITHE_SPREAD], phases = rig.tuned[TUNE_WRITHE_PHASE];
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    RagdollPartState &part = rig.parts[i];
    if (part.parent < 0) continue;
    if (swing == 0 || gripsWith(rig, grips, i)) {
      part.local = part.lie;
      continue;
    }
    float rate = slowest * (1 + spread * float(i % 4)), phase = phases * float(i);
    float angle = swing * std::sin(2 * JPH_PI * rate * rig.reflexes.clock + phase);
    part.local = (part.lie * Quat::sRotation(part.bend, angle)).Normalized();
  }
}

/// The lying `rig`'s muscles at `tone`, on the targets just set (`writheTargets`), none held in the
/// world nor moved by the animation. No muscle of a lying body holds a limb up: one raised over its
/// joint and turned up toward its target gives less than its weight asks there, the less the higher
/// it stands (`holdsAtMost`), and comes down onto what it lies on, whatever its tone; one lying level
/// on it, hanging, or turned down toward its target is held at its whole tone, writhing and damped
/// as ever — a writhe that swings a raised limb down lets it down, and never lifts it back. Held to
/// the pose it landed in at its whole tone, a body come down on its knees kept its shins up behind
/// it for seconds — the writhe's muscle holding a shin raised past 41°, the relaxed one braking one
/// within 9° of upright till it slept there —, and one come down on its seat could be held sat up;
/// held weaker the higher a limb stood, but by a share of its own tone, a limb was held short of its
/// weight only under 0.88 of what holds it out straight, and the writhe's tone — half the page's
/// muscle, 1.5 times that at its whole muscle — held it up at every height. An arm whose hand grips
/// (`grips`) keeps its whole muscle: it holds on; what an act asks of a lying body's limbs comes
/// after it (`poseActs`).
void lyingMuscles(Rig &rig, float tone, bool grips) {
  const std::vector<float> &most = holdsAtMost(rig, upward());
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    RagdollPartState &part = rig.parts[i];
    part.driveHold = 0;
    part.driveMuscle = gripsWith(rig, grips, i) ? part.muscle * tone : std::min(part.muscle * tone, most[i]);
    part.driveKinematic = false;
  }
}

/// Writhing, the lying `rig` moves: no part sleeps before its writhe has faded (`asleep`: it was put
/// to sleep, and is woken). Woken only once asleep, the weak late writhe let Jolt sleep it, and the
/// page heard it at rest again at each wake. A part torn off is a body of its own: none of it keeps
/// it awake.
void keepAwake(Rig &rig, bool asleep) {
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    if (rig.parts[i].torn) continue;
    BodyID id = rig.ragdoll->GetBodyID(int(i));
    if (asleep) bodies.ActivateBody(id);
    bodies.ResetSleepTimer(id);
  }
}

/// Whether `rig`, at rest, moves by its own weight alone: its parts' motion — their kinetic
/// energy, none torn off — no more than its weight gave it in sinking since it came to rest
/// (`Reflexes::restHeight`, its centre's height then). So moves a limb its muscles hold short of
/// its weight (`holdsAtMost`) coming down onto what it lies on, a knee left drawn up toppling
/// over: what it lies on bears no less of it than before. A blow, a push, its ground's motion or a
/// body laid on it gives it more than its own descent does.
bool sinksAlone(const Rig &rig) {
  const Reflexes &r = rig.reflexes;
  float moving = 0;
  for (const RagdollPartState &part : rig.parts)
    if (!part.torn) moving += 0.5f * part.mass * part.speed.LengthSq();
  return moving <= r.mass * pullOn(rig) * std::max(r.restHeight - r.own.Dot(upward()), 0.0f);
}

/// At rest and moving by its own weight alone (`sinksAlone`): it rests on, its muscles keeping the
/// pose it sinks into step by step, as they did before it came to rest — never pulling a limb back
/// up toward the pose it rested in —, the side it lies on told afresh from it. Told out of its rest
/// as it went on settling, a body come to rest after its rise lay back, a limb the rise had raised
/// still coming down, was asked to rise again at once, its get-up's wait begun anew
/// (`ragdollGetUp.ts`): the test humanoid shoved onto its back was told at rest every 55 to 90
/// frames, never asleep.
void restOn(Rig &rig) {
  rig.reflexes.stirred = 0;
  tellSide(rig);
  measureLie(rig);
}

}  // namespace

void lie(Rig &rig, float dt, bool asleep) {
  Reflexes &r = rig.reflexes;
  float envelope = writhing(rig);
  // Relaxed and not yet at rest, its muscles keep the pose it sinks into, step by step: a limb a
  // reflex held out is let down by its weight, its swing damped, never pulled back up.
  if (r.phase == Phase::Lying && envelope <= 0) measureLie(rig);
  // Its muscle fades with the writhe down to the relaxed one (`writhe.relax`): a limb it raised is
  // let down. Nothing posing it (`unposed`), no muscle holds it: no writhe, no relaxed tone.
  float relax = unposed(r) ? 0.0f : rig.tuned[TUNE_WRITHE_RELAX];
  float tone = relax + std::max(0.0f, rig.tuned[TUNE_WRITHE_TONE] * r.inFall.writhe - relax) * envelope;
  bool grips = r.targets.grip[0] || r.targets.grip[1];
  writheTargets(rig, rig.tuned[TUNE_WRITHE_ANGLE] * envelope, grips);
  lyingMuscles(rig, tone, grips);
  if (envelope > 0) keepAwake(rig, asleep);
  bool still = resting(rig);
  r.still = still ? r.still + dt : 0;
  r.stirred = still ? 0 : r.stirred + dt;
  // Moved again once at rest — kicked, rolled over, or rising or crawling by an act (`Acts::stirs`)
  // —, it lies anew from the pose it was moved from: at rest again once it stills, the side it then
  // lies on told afresh. Moved by an act, it rests not while it does, however slowly. At rest once
  // still for `writhe.restTime`; a contact's jitter, or a body a tap woke settling back within as
  // long — no faster than `writhe.stir` times rest —, leaves it at rest; and so does its own
  // weight, what it lies on bearing it as before (`restOn`).
  bool stirs = r.acts.stirs, rested = r.phase == Phase::Rested && !asleep;
  float restTime = rig.tuned[TUNE_WRITHE_REST_TIME];
  bool moved = rested && !still && (r.stirred > restTime || !resting(rig, rig.tuned[TUNE_WRITHE_STIR]));
  if (moved && !stirs && sinksAlone(rig)) restOn(rig);
  else if (rested && (stirs || moved)) {
    r.phase = Phase::Lying;
    r.bits &= ~uint32_t(RAGDOLL_STATUS_RESTED | RAGDOLL_STATUS_FACE_DOWN);
    measureLie(rig);
  }
  if (r.phase == Phase::Lying && envelope <= 0 && !stirs && (r.still > restTime || asleep)) rest(rig);
}

void restAsleep(Rig &rig) {
  Phase phase = rig.reflexes.phase;
  if (phase == Phase::Lying && writhing(rig) <= 0) rest(rig);
  // At rest already and put to sleep by this step, its muscles keep the pose it sleeps in: woken —
  // a tap —, they pull it toward none it settled out of.
  else if (phase == Phase::Rested && !(rig.status & RAGDOLL_STATUS_ASLEEP)) measureLie(rig);
}

void lieAtRest(Rig &rig, uint32_t status) {
  bool lying = (status & RAGDOLL_STATUS_FALLEN) && (status & RAGDOLL_STATUS_ASLEEP);
  if (!(status & RAGDOLL_STATUS_RESTED) && !lying) return;
  Reflexes &r = rig.reflexes;
  r.bits = status & RAGDOLL_STATUS_LOST;
  // Its writhe long over: it lies relaxed, its bodies made asleep, at rest in the pose it is made in
  // — told so, and whether it lies face down, from that pose.
  r.time = std::numeric_limits<float>::max();
  rig.status = (status & RAGDOLL_STATUS_FALLEN) | RAGDOLL_STATUS_ASLEEP;
  rig.lies = true;
  measureParts(rig);
  rest(rig);
}

}  // namespace trillion
