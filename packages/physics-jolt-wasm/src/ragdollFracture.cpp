// Fracture (`RAGDOLL_TUNING`'s `fracture`): a joint forced past its limits harder than its bone
// stands breaks. The torque a joint's limits held over the last step is read off its constraint
// and evened over `fracture.time` — a hard stop takes a blow in one step, whatever the step, where
// a joint's flesh takes it over a twentieth of a second: its strain. Past the torque that bends a
// beam as thick as the thinner of the two parts it joins to `fracture.strength`, the joint is
// broken: its limits open `fracture.give` each way, and it and all that hangs below it hang loose
// — no muscle, no hold, whatever the page and the reflexes ask —, until `fracture.strength` is
// set to 0, which makes the body whole again; a broken joint is open by `fracture.give` as it now
// stands. A leg or the trunk broken under a body on its feet, its balance is lost.
#include "joints.h"
#include "ragdoll.h"

using namespace JPH;

namespace trillion {

namespace {

/// The torque, N·m, past which the joint of `part` breaks: a round beam's of the radius `r` of the
/// thinner of the two parts it joins, bent to `fracture.strength` megapascals — strength · π r³ / 4.
float breakingTorque(const Rig &rig, const RagdollPartState &part) {
  float r = std::min(part.radius, rig.parts[part.parent].radius);
  return rig.tuned[TUNE_FRACTURE_STRENGTH] * 1e6f * 0.25f * JPH_PI * r * r * r;
}

/// Whether the body stands on `part`: a leg's, or its trunk's below the neck.
bool bears(const RagdollPartState &part) { return part.leg >= 0 || part.role <= ROLE_CHEST; }

}  // namespace

void setLimits(RagdollPartState &part, float give) {
  SwingTwistConstraint &joint = *part.constraint;
  joint.SetPlaneHalfConeAngle(std::min(part.aboutNormal + give, JPH_PI));
  joint.SetNormalHalfConeAngle(std::min(part.aboutPlane + give, JPH_PI));
  // Its twist opened down first: its two ends never cross between the calls.
  joint.SetTwistMinAngle(-JPH_PI);
  joint.SetTwistMaxAngle(std::min(part.twistMax + give, JPH_PI));
  joint.SetTwistMinAngle(std::max(part.twistMin - give, -JPH_PI));
}

void breakParts(Rig &rig, float dt) {
  // Asleep, or the animation's alone, no joint of it was solved: nothing new to read.
  if (rig.tuned[TUNE_FRACTURE_STRENGTH] <= 0 || rig.mode == RAGDOLL_ANIMATED || (rig.status & RAGDOLL_STATUS_ASLEEP)) return;
  bool loosened = false, falls = false;
  float share = std::min(1.0f, dt / std::max(rig.tuned[TUNE_FRACTURE_TIME], dt));
  for (size_t i = 1; i < rig.parts.size(); ++i) {
    RagdollPartState &part = rig.parts[i];
    part.strain += (jointTwist(part.constraint, SWING_TWIST) / dt - part.strain) * share;
    if (!part.broken && part.strain > breakingTorque(rig, part)) {
      part.broken = true;
      ++rig.broken;
      setLimits(part, rig.tuned[TUNE_FRACTURE_GIVE]);
    }
    // Its parent comes before it: a break reaches all that hangs below it in this one walk.
    if (part.loose || !(part.broken || rig.parts[part.parent].loose)) continue;
    part.loose = true;
    part.muscle = part.hold = 0;
    loosened = true;
    falls = falls || bears(part);
  }
  rig.redrive = rig.redrive || loosened;
  if (falls && rig.controller && rig.reflexes.phase == Phase::Standing) loseBalance(rig);
}

void tuneBreaks(Rig &rig) {
  bool whole = rig.tuned[TUNE_FRACTURE_STRENGTH] <= 0;
  if (!whole && !rig.broken) return;
  for (size_t i = 1; i < rig.parts.size(); ++i) {
    RagdollPartState &part = rig.parts[i];
    if (part.broken) setLimits(part, whole ? 0.0f : rig.tuned[TUNE_FRACTURE_GIVE]);
    if (!whole) continue;
    // Nothing read while none breaks: what it held is no strain to break by later.
    part.strain = 0;
    if (part.loose) part.muscle = part.askMuscle, part.hold = part.askHold;
    part.broken = part.loose = false;
  }
  if (!whole || !rig.broken) return;
  rig.broken = 0;
  rig.redrive = true;
}

}  // namespace trillion
