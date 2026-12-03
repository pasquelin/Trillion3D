// A ragdoll held to what the solve never moves — a hand's grip closed on the world or on a static
// or kinematic body, or a part the page jointed at a point to one (`heldStill`) — has its joints
// closed after each step (`closeHeldRagdolls`). The solve shares a joint's error between its two
// parts by their masses: a light hand between a still hold and the whole body's weight takes back
// a few hundredths of its wrist's gap an iteration, and a body hung by its hands stood 13 mm off
// its wrist at rest, 20 under the solve's own evening of its masses. Walked outward from each part
// so held, each joint is closed by moving the part beyond it, the one nearer the hold already in
// its place: by positions alone, as the solve's own position steps move bodies, each turn and
// velocity as the solve left it — no speed is given, nothing is thrown. A body held by two holds
// or more is reached from each, and a joint where two walks meet closes a loop from one hold to
// the other: what its joints stand apart along it sums to what no move of their parts changes — a
// body hung by both hands at its arms' full span is stretched by its weight —, and each is left an
// even share of it (`shareLoops`). Left whole to the joint where the walks met, a body hung so
// stood 10 to 14 mm off its right shoulder at rest, where the solve had left no joint of the loop
// more than 3.2. A kinematic part, or one asleep, is never moved; a joint off (torn) is never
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

/// The walk of one ragdoll: whether each part is reached, the parts in the order reached, the part
/// each was reached from (-1 a hold), and how far apart the closing leaves the joint it was
/// reached across (`left`: its own end less the other's) — kept, so no walk allocates once the
/// largest ragdoll was walked.
std::vector<uint8_t> reached;
std::vector<int> order, from;
std::vector<Vec3> left;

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

/// Reaches `rig`'s part `far` from part `near` across the joint of part `k`, the child of the two:
/// once, and never across a joint off (torn).
void reachFrom(const Rig &rig, int k, int far, int near) {
  const SwingTwistConstraint *joint = rig.parts[size_t(k)].constraint;
  if (reached[size_t(far)] || !joint || !joint->GetEnabled()) return;
  reach(far);
  from[size_t(far)] = near;
}

/// Walks `rig` outward from its holds (`holds`): each part reached once, from its nearest hold,
/// its parent's joint and its children's crossed.
void walkHeld(const Rig &rig) {
  from.assign(rig.parts.size(), -1);
  for (size_t at = 0; at < order.size(); ++at) {
    int k = order[at];
    if (int parent = rig.parts[size_t(k)].parent; parent >= 0) reachFrom(rig, k, parent, k);
    for (size_t j = 0; j < rig.parts.size(); ++j)
      if (rig.parts[j].parent == k) reachFrom(rig, int(j), int(j), k);
  }
}

/// The part whose joint `rig`'s part `k` was reached across: itself, reached from its parent, else
/// the child it was reached from.
int crossedAt(const Rig &rig, int k) { return rig.parts[size_t(k)].parent == from[size_t(k)] ? k : from[size_t(k)]; }

/// How far `rig`'s part `far` stands off the joint of part `k` — `far` itself or the part beyond
/// it —: its own end of the joint less the other part's.
Vec3 apart(const Rig &rig, int k, int far) {
  const SwingTwistConstraint &joint = *rig.parts[size_t(k)].constraint;
  RVec3 one = joint.GetBody1()->GetCenterOfMassTransform() * joint.GetLocalSpacePosition1();
  RVec3 two = joint.GetBody2()->GetCenterOfMassTransform() * joint.GetLocalSpacePosition2();
  return Vec3(joint.GetBody1()->GetID() == rig.ragdoll->GetBodyID(far) ? one - two : two - one);
}

/// The joints from `rig`'s part `k` back to the hold its walk began at: how many, what they stand
/// apart summed into `sum`, each its far part's end less its near one's (`apart`).
int backTo(const Rig &rig, int k, Vec3 &sum) {
  int count = 0;
  for (; from[size_t(k)] >= 0; k = from[size_t(k)], ++count) sum += apart(rig, crossedAt(rig, k), k);
  return count;
}

/// Leaves each joint from part `k` back to its hold `by` further apart: its far part's end that
/// far from its near one's.
void leave(int k, Vec3 by) {
  for (; from[size_t(k)] >= 0; k = from[size_t(k)]) left[size_t(k)] += by;
}

/// Shares what each loop of `rig` stands apart among its joints (`left`). A joint on whose two
/// parts two walks met, neither reached from the other, closes a loop: from the hold that reached
/// its part `c`, across to its parent `p`, back to the hold that reached `p`. What the loop's
/// joints stand apart along that way sums to what no move of their parts changes (`sum` less
/// `back`); each crossing leaves its joint an even share of it, and the one where the walks met
/// keeps its own.
void shareLoops(const Rig &rig) {
  for (size_t c = 1; c < rig.parts.size(); ++c) {
    int p = rig.parts[c].parent;
    const SwingTwistConstraint *joint = rig.parts[c].constraint;
    if (p < 0 || !joint || !joint->GetEnabled() || !reached[c] || !reached[size_t(p)]) continue;
    if (from[c] == p || from[size_t(p)] == int(c)) continue;
    Vec3 sum = apart(rig, int(c), p), back = Vec3::sZero();
    int count = 1 + backTo(rig, int(c), sum) + backTo(rig, p, back);
    Vec3 share = (sum - back) / float(count);
    leave(int(c), share);
    leave(p, -share);
  }
}

/// Crosses the joint of `rig`'s part `k` to part `far`, from the end already in its place: `far`
/// moved to stand off it by what the closing leaves it (`left`: nothing but on a loop), kept where
/// the solve put it when kinematic or asleep.
void cross(const Rig &rig, int k, int far) {
  const SwingTwistConstraint *joint = rig.parts[size_t(k)].constraint;
  Body *one = joint->GetBody1(), *two = joint->GetBody2();
  Body &body = one->GetID() == rig.ragdoll->GetBodyID(far) ? *one : *two;
  if (!body.IsDynamic() || !body.IsActive()) return;
  Vec3 by = left[size_t(far)] - apart(rig, k, far);
  world().system->GetBodyInterfaceNoLock().SetPosition(body.GetID(), body.GetPosition() + RVec3(by), EActivation::DontActivate);
  ++heldVisits;
}

}  // namespace

void closeHeldRagdolls() {
  for (Rig &rig : allRigs()) {
    if (!rig.ragdoll || rig.mode == RAGDOLL_ANIMATED || rig.mode == RAGDOLL_ASLEEP || !holds(rig)) continue;
    size_t held = order.size();
    walkHeld(rig);
    left.assign(rig.parts.size(), Vec3::sZero());
    if (held > 1) shareLoops(rig);
    // Each part reached once, from the part nearer its hold, moved across the joint between them.
    for (size_t at = held; at < order.size(); ++at) cross(rig, crossedAt(rig, order[at]), order[at]);
  }
}

}  // namespace trillion

extern "C" {

/// The joints the held ragdolls' closing moved a part across since the module started: the tests'
/// measure.
uint32_t jolt_held_visits() { return trillion::heldVisits; }

}  // extern "C"
