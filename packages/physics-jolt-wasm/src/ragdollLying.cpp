// Lying after the fall (`ragdollReflexes.h`, control law 4): it writhes about the pose it came to
// rest in, the motion fading, then relaxes; at rest, it tells it, and whether it lies face down.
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
/// knocked out.
float writhing(const Rig &rig) {
  const Reflexes &r = rig.reflexes;
  // Its muscles gone (`Acts::out`), it writhes not; as strongly as it reacts (`fall.reactions`).
  float span = r.acts.out ? 0.0f : rig.tuned[TUNE_WRITHE_TIME] * r.inFall.writhe;
  return span > 0 ? std::max(0.0f, 1 - r.time / span) : 0.0f;
}

/// Each part's turn in its parent's as `rig` lies now: the pose its muscles keep while it lies.
void measureLie(Rig &rig) {
  for (RagdollPartState &part : rig.parts)
    if (part.parent >= 0) part.lie = (rig.parts[part.parent].nowTurn.Conjugated() * part.nowTurn).Normalized();
}

/// At rest: it tells it, and whether it lies face down; its muscles keep the pose it rests in. What
/// stirs it is counted from now: put to sleep by a step, the motion it last had is not a stir.
void rest(Rig &rig) {
  Reflexes &r = rig.reflexes;
  r.phase = Phase::Rested;
  r.stirred = 0;
  r.bits |= RAGDOLL_STATUS_RESTED;
  Vec3 front = rig.parts[r.pelvis].nowTurn * r.front;
  if (front.Dot(upward()) < 0) r.bits |= RAGDOLL_STATUS_FACE_DOWN;
  measureLie(rig);
}

}  // namespace

void beginLying(Rig &rig) {
  Reflexes &r = rig.reflexes;
  r.phase = Phase::Lying;
  r.time = r.still = r.stirred = 0;
  // Landed, its hands brace it no more; against the wall it was going over, it goes over no more.
  r.bits &= ~uint32_t(RAGDOLL_STATUS_BRACED);
  endWall(r);
  measureLie(rig);
}

void lie(Rig &rig, float dt, bool asleep) {
  Reflexes &r = rig.reflexes;
  float envelope = writhing(rig);
  // Relaxed and not yet at rest, its muscles keep the pose it sinks into, step by step: a limb a
  // reflex held out is let down by its weight, its swing damped, never pulled back up.
  if (r.phase == Phase::Lying && envelope <= 0) measureLie(rig);
  // Its muscle fades with the writhe down to the relaxed one (`writhe.relax`): a limb it raised is
  // let down.
  float relax = rig.tuned[TUNE_WRITHE_RELAX];
  float tone = relax + std::max(0.0f, rig.tuned[TUNE_WRITHE_TONE] * r.inFall.writhe - relax) * envelope;
  // The slowest joint's rate, Hz (`writhe.period`), and what is left of the swing (`writhe.angle`).
  float slowest = 1 / rig.tuned[TUNE_WRITHE_PERIOD], swing = rig.tuned[TUNE_WRITHE_ANGLE] * envelope;
  float spread = rig.tuned[TUNE_WRITHE_SPREAD], phases = rig.tuned[TUNE_WRITHE_PHASE];
  bool grips = r.targets.grip[0] || r.targets.grip[1];
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    RagdollPartState &part = rig.parts[i];
    part.driveHold = 0;
    part.driveMuscle = part.muscle * tone;
    part.driveKinematic = false;
    if (part.parent < 0) continue;
    // Its writhe faded, its muscles keep the pose it lies in; an arm whose hand grips keeps it all
    // along, as every reflex leaves such a hand to its grip (`handFree`): two arms writhing each
    // its own way would wrench what both hold.
    if (swing == 0 || (grips && ofGrippingArm(rig, int(i)))) {
      part.local = part.lie;
      continue;
    }
    // Each joint at its own rate — `writhe.spread` faster for each of four in a row — and phase
    // (`writhe.phase` on from the one before): the motion never repeats in step.
    float rate = slowest * (1 + spread * float(i % 4)), phase = phases * float(i);
    float angle = swing * std::sin(2 * JPH_PI * rate * r.clock + phase);
    part.local = (part.lie * Quat::sRotation(part.bend, angle)).Normalized();
  }
  // Writhing, it moves: no part sleeps before the writhe has faded. Woken only once asleep, the
  // weak late writhe let Jolt sleep it, and the page heard it at rest again at each wake. A part
  // torn off is a body of its own: none of it keeps it awake.
  if (envelope > 0) {
    BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
    for (size_t i = 0; i < rig.parts.size(); ++i) {
      if (rig.parts[i].torn) continue;
      BodyID id = rig.ragdoll->GetBodyID(int(i));
      if (asleep) bodies.ActivateBody(id);
      bodies.ResetSleepTimer(id);
    }
  }
  bool still = resting(rig);
  r.still = still ? r.still + dt : 0;
  r.stirred = still ? 0 : r.stirred + dt;
  // Moved again once at rest — kicked, rolled over, or rising or crawling by an act (`Acts::stirs`)
  // —, it lies anew from the pose it was moved from: at rest again once it stills, the side it then
  // lies on told afresh. Moved by an act, it rests not while it does, however slowly. At rest once
  // still for `writhe.restTime`; a contact's jitter, or a body a tap woke settling back within as
  // long — no faster than `writhe.stir` times rest —, leaves it at rest.
  bool stirs = r.acts.stirs;
  float restTime = rig.tuned[TUNE_WRITHE_REST_TIME];
  if (r.phase == Phase::Rested && !asleep && (stirs || (!still && (r.stirred > restTime || !resting(rig, rig.tuned[TUNE_WRITHE_STIR]))))) {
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
