// What the joints the page made hold (`jointTable.h`): a pair of bodies one keeps apart, read
// during the step, and a body any joint holds.
#include "binding.h"
#include "jointTable.h"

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

}  // namespace trillion
