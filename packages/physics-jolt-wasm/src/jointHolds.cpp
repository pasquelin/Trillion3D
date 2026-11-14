// What the joints the page made hold (`jointTable.h`): a pair of bodies one keeps apart, read
// during the step, a body any joint holds, and one held at a point to what the solve never moves.
#include "binding.h"
#include "jointTable.h"

#include <Jolt/Physics/Constraints/SixDOFConstraint.h>

using namespace JPH;

namespace trillion {

namespace {

/// Whether one of the joints that keep the body in `slot` (`body`) apart holds it off `other`: a
/// joint to `other` itself, or to a part of the ragdoll `other` is a part of (slot `otherSlot`) —
/// a body hung from a ragdoll's part so passes through its whole skeleton, as an attached object
/// ignores every body of the one it is attached to.
bool keptOff(uint32_t slot, const Body &body, uint32_t otherSlot, const Body &other) {
  const std::vector<Slot> &slots = world().slots;
  const Slot &held = slots[otherSlot];
  bool part = held.part && held.used && held.id == other.GetID() && !(slots[slot].part && slots[slot].rig == held.rig);
  for (uint32_t i : ends.at(slot)) {
    const Joint &joint = joints[i];
    if (!joint.apart) continue;
    const TwoBodyConstraint &constraint = *joint.constraint;
    if ((constraint.GetBody1() == &body && constraint.GetBody2() == &other) || (constraint.GetBody1() == &other && constraint.GetBody2() == &body))
      return true;
    uint32_t end = joint.a == slot ? joint.b : joint.a;
    if (part && end != MISS && slots[end].part && slots[end].rig == held.rig) return true;
  }
  return false;
}

/// Whether `joint` holds its two ends at one point: a fixed joint, a point, a hinge, a cone, a
/// swing-twist, and a six-DOF whose three slides are locked — not a slider, a distance, a path, a
/// pulley, a gear or a rack, which let the ends move apart.
bool atAPoint(const Joint &joint) {
  using Axis = SixDOFConstraintSettings::EAxis;
  switch (joint.kind) {
    case FIXED: case POINT: case HINGE: case CONE: case SWING_TWIST: return true;
    case SIX_DOF: {
      const auto &six = static_cast<const SixDOFConstraint &>(*joint.constraint);
      return six.IsFixedAxis(Axis::TranslationX) && six.IsFixedAxis(Axis::TranslationY) && six.IsFixedAxis(Axis::TranslationZ);
    }
    default: return false;
  }
}

}  // namespace

bool jointedApart(const Body &a, const Body &b) {
  // Read during the step on every thread: the joints and their counts change between steps only.
  if (!apartJoints) return false;
  const std::vector<uint32_t> &engineOf = world().engineOf;
  uint32_t sa = engineOf[a.GetID().GetIndex()] & INDEX_MASK, sb = engineOf[b.GetID().GetIndex()] & INDEX_MASK;
  bool onA = sa < apartOn.size() && apartOn[sa], onB = sb < apartOn.size() && apartOn[sb];
  return (onA && keptOff(sa, a, sb, b)) || (onB && keptOff(sb, b, sa, a));
}

bool jointHolds(uint32_t slot) { return !ends.at(slot).empty(); }

bool heldStill(uint32_t slot) {
  const std::vector<Slot> &slots = world().slots;
  for (uint32_t i : ends.at(slot)) {
    const Joint &joint = joints[i];
    if (!joint.constraint->GetEnabled() || !atAPoint(joint)) continue;
    uint32_t end = joint.a == slot ? joint.b : joint.a;
    if (end == MISS) return true;
    const TwoBodyConstraint &constraint = *joint.constraint;
    const Body &other = constraint.GetBody1()->GetID() == slots[end].id ? *constraint.GetBody1() : *constraint.GetBody2();
    if (!other.IsDynamic()) return true;
  }
  return false;
}

}  // namespace trillion
