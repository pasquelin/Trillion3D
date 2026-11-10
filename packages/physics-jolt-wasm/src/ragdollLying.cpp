// Lying after the fall (`ragdollReflexes.h`, control law 4): it writhes about the pose it came to
// rest in, the motion fading, then relaxes; at rest, it tells it, and whether it lies face down.
#include "ragdollShared.h"

#include <Jolt/Physics/Body/BodyInterface.h>

using namespace JPH;

namespace trillion {

namespace {

/// The writhe's seconds at writhe 1, its swing about each joint's bending axis, radians, its
/// slowest rate, Hz, and its muscle at writhe 1; the relaxed muscle after, both shares of the
/// page's.
constexpr float WRITHE_TIME = 3.0f, WRITHE_ANGLE = 0.35f, WRITHE_HZ = 0.4f, WRITHE_TONE = 0.5f;
constexpr float RELAX_TONE = 0.05f;
/// At rest: every part slower than this, m/s and rad/s, for this long, s.
constexpr float REST_SPEED = 0.08f, REST_SPIN = 0.8f, REST_TIME = 0.5f;

/// Whether every part of `rig` moves slower than rest.
bool resting(const Rig &rig) {
  for (const RagdollPartState &part : rig.parts)
    if (part.speed.Length() > REST_SPEED || part.spin.Length() > REST_SPIN) return false;
  return true;
}

/// Each joint's lying turn (`RagdollPartState::lie`): its turn as the body lies now.
void layDown(Rig &rig) {
  for (RagdollPartState &part : rig.parts)
    if (part.parent >= 0) part.lie = (rig.parts[part.parent].nowTurn.Conjugated() * part.nowTurn).Normalized();
}

}  // namespace

void beginLying(Rig &rig) {
  Reflexes &r = rig.reflexes;
  r.phase = Phase::Lying;
  r.time = r.still = 0;
  layDown(rig);
}

void lie(Rig &rig, float dt, bool asleep) {
  Reflexes &r = rig.reflexes;
  // At rest, its relaxed muscles hold it where it lies now, however it settles on after it was told
  // at rest, until Jolt sleeps it: woken — a drive asked anew, the level of detail taking it back —,
  // they drag it nowhere.
  if (r.phase == Phase::Rested) layDown(rig);
  float span = WRITHE_TIME * r.writhe;
  float envelope = span > 0 ? std::max(0.0f, 1 - r.time / span) : 0.0f;
  float tone = envelope > 0 ? WRITHE_TONE * r.writhe : RELAX_TONE;
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    RagdollPartState &part = rig.parts[i];
    part.driveHold = 0;
    part.driveMuscle = part.muscle * tone;
    part.driveKinematic = false;
    if (part.parent < 0) continue;
    // Each joint at its own rate and phase: the motion never repeats in step.
    float rate = WRITHE_HZ * (1 + 0.37f * float(i % 4)), phase = 1.7f * float(i);
    float angle = WRITHE_ANGLE * envelope * std::sin(2 * JPH_PI * rate * r.clock + phase);
    part.local = (part.lie * Quat::sRotation(part.bend, angle)).Normalized();
  }
  // Writhing, it moves: no part sleeps before the writhe has faded. Woken only once asleep, the
  // weak late writhe let Jolt sleep it, and the page heard it at rest again at each wake.
  if (envelope > 0) {
    BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
    const Array<BodyID> &ids = rig.ragdoll->GetBodyIDs();
    if (asleep) bodies.ActivateBodies(ids.data(), int(ids.size()));
    for (const BodyID &id : ids) bodies.ResetSleepTimer(id);
  }
  r.still = resting(rig) ? r.still + dt : 0;
  if (r.phase != Phase::Lying || envelope > 0 || (r.still <= REST_TIME && !asleep)) return;
  r.phase = Phase::Rested;
  r.bits |= RAGDOLL_STATUS_RESTED;
  Vec3 front = rig.parts[r.pelvis].nowTurn * r.front;
  if (front.Dot(upward()) < 0) r.bits |= RAGDOLL_STATUS_FACE_DOWN;
}

}  // namespace trillion
