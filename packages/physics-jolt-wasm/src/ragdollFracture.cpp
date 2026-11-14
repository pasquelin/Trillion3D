// Fracture (`RAGDOLL_TUNING`'s `fracture`): a joint forced past its limits harder than its bone
// stands breaks. The torque a joint's limits held over the last step is read off its constraint
// and evened over `fracture.time` — a hard stop takes a blow in one step, whatever the step, where
// a joint's flesh takes it over a twentieth of a second: its strain. Past the torque that bends a
// beam as thick as the thinner of the two bones it joins to `fracture.strength` — a bone as thick
// as its part's capsule, narrowed where the capsule holds its mass more thinly than a body of
// `fracture.density` would (none as made: every bone its capsule's): the strength a material's,
// the bone its body's, the same strength breaks the same joint of a thin body and of a thick one
// —, the joint is broken: its limits open `fracture.give` each way, and it and all that hangs
// below it hang loose — no muscle, no hold, whatever the page and the reflexes ask —, until
// `fracture.strength` is set to 0, which makes the body whole again; a broken joint is open by
// `fracture.give` as it now stands. A leg or the trunk broken under a body on its feet, its
// balance is lost. The same walk reads what tears a joint (`ragdollTear.cpp`): one walk for both.
#include "joints.h"
#include "ragdoll.h"
#include "ragdollShared.h"

using namespace JPH;

namespace trillion {

namespace {

/// Pascals in a megapascal: what a bone's and a flesh's strengths are given in (`fracture`, `tear`).
constexpr float PASCALS = 1e6f;

/// The radius of `part`'s bone as a beam, metres: its capsule's, narrowed where its own density ρ
/// (`RagdollPartState::density`) is under ρ₀, `fracture.density` — its capsule drawn wider than its
/// mass at that density: round flesh, clothes, a coat, armour hold no thicker bone —, r·√(ρ / ρ₀);
/// with no ρ₀ (as made), none is narrowed.
float beamOf(const Rig &rig, const RagdollPartState &part) {
  float person = rig.tuned[TUNE_FRACTURE_DENSITY];
  return part.density >= person ? part.radius : part.radius * std::sqrt(part.density / person);
}

/// Whether the body stands on `part`: a leg's, or its trunk's below the neck.
bool bears(const RagdollPartState &part) { return part.leg >= 0 || ofTrunk(part); }

/// What the joint of `part` pulled it by over the last step, N·s: its constraint's impulse on the
/// part (`jointPull`'s) less what pressed the part onto its parent's end — the push along the
/// parent's bone, from its centre through the joint — and its own end onto the joint — the push
/// along its own bone, from the joint through its centre —, which bone bears on bone: a knee landed
/// on, an arm pushed against its hold, a braced arm's weight up into its shoulder tear no flesh.
float pullOn(const RagdollPartState &part) {
  const SwingTwistConstraint &joint = *part.constraint;
  Vec3 pull = joint.GetTotalLambdaPosition();
  Vec3 parent = (joint.GetBody1()->GetRotation() * joint.GetConstraintToBody1Matrix().GetTranslation()).NormalizedOr(Vec3::sZero());
  Vec3 own = -(joint.GetBody2()->GetRotation() * joint.GetConstraintToBody2Matrix().GetTranslation()).NormalizedOr(Vec3::sZero());
  for (Vec3 bone : {parent, own}) pull -= std::max(pull.Dot(bone), 0.0f) * bone;
  return pull.Length();
}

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

void strainJoints(Rig &rig, float dt) {
  // With neither strength set, nothing is read.
  float bone = rig.tuned[TUNE_FRACTURE_STRENGTH] * PASCALS, flesh = rig.tuned[TUNE_TEAR_STRENGTH] * PASCALS;
  if (bone <= 0 && flesh <= 0) return;
  bool loosened = false, falls = false;
  float share = stepShare(rig.tuned[TUNE_FRACTURE_TIME], dt), over = 1;
  size_t most = 0;
  for (size_t i = 1; i < rig.parts.size(); ++i) {
    RagdollPartState &part = rig.parts[i];
    // Torn off (`ragdollTear.cpp`), its joint is gone: nothing to read, and loose already.
    if (part.torn) continue;
    // The thinner of the two bones it joins (`beamOf`).
    float r = std::min(beamOf(rig, part), beamOf(rig, rig.parts[part.parent]));
    // Torn past the pull a section π r² stands at `tear.strength` megapascals: the joint most past
    // it, after the walk.
    if (flesh > 0) {
      part.tension += (pullOn(part) / dt - part.tension) * share;
      if (float past = part.tension / (flesh * JPH_PI * r * r); past > over) most = i, over = past;
    }
    if (bone <= 0) continue;
    // Broken past the torque a round beam of radius r bends to at `fracture.strength` megapascals,
    // strength · π r³ / 4.
    part.strain += (jointTwist(part.constraint, SWING_TWIST) / dt - part.strain) * share;
    if (!part.broken && part.strain > bone * 0.25f * JPH_PI * r * r * r) {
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
  if (most) tearPart(rig, most);
}

void tuneBreaks(Rig &rig) {
  // Nothing read while none tears: what its flesh held is no pull to tear by later.
  if (rig.tuned[TUNE_TEAR_STRENGTH] <= 0)
    for (RagdollPartState &part : rig.parts) part.tension = 0;
  bool whole = rig.tuned[TUNE_FRACTURE_STRENGTH] <= 0;
  if (!whole && !rig.broken) return;
  for (size_t i = 1; i < rig.parts.size(); ++i) {
    RagdollPartState &part = rig.parts[i];
    // A part torn off stays off: made whole, a body is whole but for what it lost.
    if (part.torn) continue;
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
