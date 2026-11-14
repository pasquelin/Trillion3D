// A ragdoll held to what the solve never moves — a hand's grip closed on the world or on a static
// or kinematic body, or a part the page jointed at a point to one (`heldStill`) — has its joints
// closed after each step (`closeHeldRagdolls`). The solve shares a joint's error between its two
// parts by their masses: a light hand between a still hold and the whole body's weight takes back
// a few hundredths of its wrist's gap an iteration, and a body hung by its hands stood 13 mm off
// its wrist at rest, 20 under the solve's own evening of its masses. Walked outward from each part
// so held, each joint is closed by moving the part beyond it, the one nearer the hold already in
// its place: by positions alone, as the solve's own position steps move bodies, each turn and
// velocity as the solve left it — no speed is given, nothing is thrown. A body held by both hands
// is reached from both: the joint where the two walks meet keeps what is left, nothing when the
// hang is even. A kinematic part, or one asleep, is never moved; a joint off (torn) is never
// crossed.
#include "joints.h"
#include "ragdollArms.h"

#include <Jolt/Physics/Body/BodyInterface.h>

using namespace JPH;

namespace trillion {

namespace {

/// The joints closed since the module started: the tests' measure of the pass's work
/// (`jolt_held_visits`), counted, never timed.
uint32_t heldVisits = 0;

/// The walk of one ragdoll: whether each part is reached, and the parts in the order reached —
/// kept, so no walk allocates once the largest ragdoll was walked.
std::vector<uint8_t> reached;
std::vector<int> order;

/// Marks part `k` reached, the next the walk goes on from; one reached already is left as it is.
void reach(int k) {
  if (reached[size_t(k)]) return;
  reached[size_t(k)] = 1;
  order.push_back(k);
}

/// Starts `rig`'s walk at its parts held to what the solve never moves: a hand whose grip is
/// closed on the world, a static or a kinematic body, and a part the page so jointed. False when
/// none is.
bool holds(const Rig &rig) {
  reached.assign(rig.parts.size(), 0);
  order.clear();
  const Targets &t = rig.reflexes.targets;
  for (int s = 0; s < 2; ++s)
    if (const TwoBodyConstraint *grip = t.grip[s].GetPtr(); grip && grip->GetEnabled() && !grip->GetBody2()->IsDynamic())
      reach(endOf(rig.reflexes.arms[s]));
  for (size_t k = 0; k < rig.parts.size(); ++k)
    if (heldStill(rig.parts[k].slot)) reach(int(k));
  return !order.empty();
}

/// Crosses the joint of `rig`'s part `k` to its parent, from the end already in its place to part
/// `far`, the other: `far` moved by the gap between the two ends, kept where the solve put it when
/// kinematic or asleep; the walk goes on from it either way.
void cross(const Rig &rig, int k, int far) {
  const SwingTwistConstraint *joint = rig.parts[size_t(k)].constraint;
  if (reached[size_t(far)] || !joint || !joint->GetEnabled()) return;
  reach(far);
  Body *one = joint->GetBody1(), *two = joint->GetBody2();
  Body &body = one->GetID() == rig.ragdoll->GetBodyID(far) ? *one : *two;
  if (!body.IsDynamic() || !body.IsActive()) return;
  RVec3 onOne = one->GetCenterOfMassTransform() * joint->GetLocalSpacePosition1();
  RVec3 onTwo = two->GetCenterOfMassTransform() * joint->GetLocalSpacePosition2();
  RVec3 by = &body == two ? onOne - onTwo : onTwo - onOne;
  world().system->GetBodyInterfaceNoLock().SetPosition(body.GetID(), body.GetPosition() + by, EActivation::DontActivate);
  ++heldVisits;
}

}  // namespace

void closeHeldRagdolls() {
  for (Rig &rig : allRigs()) {
    if (!rig.ragdoll || rig.mode == RAGDOLL_ANIMATED || rig.mode == RAGDOLL_ASLEEP || !holds(rig)) continue;
    // Each part reached once, from its nearest hold: its parent's joint and its children's crossed.
    for (size_t at = 0; at < order.size(); ++at) {
      int k = order[at];
      if (int parent = rig.parts[size_t(k)].parent; parent >= 0) cross(rig, k, parent);
      for (size_t j = 0; j < rig.parts.size(); ++j)
        if (rig.parts[j].parent == k) cross(rig, int(j), int(j));
    }
  }
}

}  // namespace trillion

extern "C" {

/// The joints the held ragdolls' closing moved a part across since the module started: the tests'
/// measure.
uint32_t jolt_held_visits() { return trillion::heldVisits; }

}  // extern "C"
