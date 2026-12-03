// A limb torn off (`RAGDOLL_TUNING`'s `tear`): a joint pulled harder than its flesh stands gives
// for good. The pull its joint held over the last step — `jointPull`, what a page's joint breaks by
// (`breakForce`), less what pressed the part onto its parent's end, bone on bone (`pullOn`) — is
// evened over `fracture.time`, as a bone's strain is, and set against `tear.strength` megapascals
// over the section of the thinner of the two parts it joins, π r² — r as the fracture reads a
// bone's: its capsule's, narrowed where the capsule holds its mass more thinly than
// `fracture.density` —: the same strength tears the same joint of a thin body and of a thick one
// (read in the fracture's walk, `strainJoints`). Of the joints past their strength, the
// one most past it gives — the load it carried goes with it —, one a step. Torn, its joint is gone
// for as long as the ragdoll lives (its constraint off, whatever makes the body whole again), and
// the part, with all that hangs from it, is a free body of its own mass and inertia: loose — no
// muscle, no hold, never the animation's, whatever the page asks —, weighed by no law of the body's
// (its reflexes' mass none: no centre of mass, inertia, spin, push or carried load counts it), felt
// by none (a blow or a bullet on it is no hit, `noteRagdollHit`, `takeShot`), no act on it
// (`partsOf`), meeting the body it left and met by its casts as any other body (`meetTorn`,
// `NotTheRig`), and the limb it was of gone from what the reflexes read (`loseLimbs`). Told by the
// `torn` word of the ragdoll's state, a bit a part, and `RAGDOLL_STATUS_TORN`. As made —
// `tear.strength` 0 — none is read.
#include "joints.h"
#include "ragdollShared.h"

#include <Jolt/Physics/Collision/GroupFilterTable.h>
#include <Jolt/Physics/Constraints/SwingTwistConstraint.h>

using namespace JPH;

namespace trillion {

namespace {

/// Takes from what `rig`'s reflexes read each limb a part of which is torn: what it held and what
/// held it let go of (`letGoTorn`) — an arm's grips, aims and weapon, a head's look, another's hand
/// on the torn part —; an arm is none — no reach, no grip, no brace with it —; a leg is none, its
/// parts left of no leg; its head lost, it looks at nothing and guards none; its chest lost, its
/// trunk is what is left under it; a shot's wound on what it lost is on the stump, and one held by
/// a hand it lost is held by a hand left (`woundOnStump`), a free one clutching it. What it stands
/// on, its trunk's joints (`countLimbs`), its turning moments and its chest's height (`mapMoments`)
/// and its fall's reflexes (`readFall`: no trained landing on one leg) read anew. With no leg on a
/// side it has nothing to stand on (`RAGDOLL_STATUS_PASSIVE`, `twoLegs`): on its feet, it falls.
void loseLimbs(Rig &rig) {
  Reflexes &r = rig.reflexes;
  letGoTorn(rig);
  auto torn = [&](int i) { return i >= 0 && rig.parts[size_t(i)].torn; };
  for (int s = 0; s < 2; ++s) {
    Arm &arm = r.arms[s];
    if (torn(arm.upper) || torn(arm.lower) || torn(arm.hand)) arm = Arm{};
    Leg &leg = r.legs[s];
    if (torn(leg.thigh) || torn(leg.calf) || torn(leg.foot)) {
      for (int i : {leg.thigh, leg.calf, leg.foot})
        if (i >= 0) rig.parts[size_t(i)].leg = -1;
      leg = Leg{};
    }
  }
  if (torn(r.head)) r.head = -1;
  while (torn(r.chest)) r.chest = rig.parts[size_t(r.chest)].parent;
  woundOnStump(rig);
  countLimbs(rig);
  mapMoments(rig);
  readFall(rig);
  if (rig.passive && rig.controller && r.phase == Phase::Standing) loseBalance(rig);
}

}  // namespace

void tearPart(Rig &rig, size_t at) {
  Reflexes &r = rig.reflexes;
  rig.parts[at].constraint->SetEnabled(false);
  for (size_t i = at; i < rig.parts.size(); ++i) {
    RagdollPartState &part = rig.parts[i];
    if (!hangsFrom(rig.parts, int(i), int(at))) continue;
    if (part.broken) --rig.broken;
    part.torn = part.loose = true;
    part.broken = false;
    part.muscle = part.hold = 0;
    r.mass -= part.mass;
    part.mass = 0;
  }
  ++rig.torn;
  rig.redrive = true;
  meetTorn(rig);
  loseLimbs(rig);
}

void meetTorn(const Rig &rig) {
  if (!rig.torn) return;
  uint32_t count = uint32_t(rig.parts.size());
  const GroupFilter *filters[] = {rig.settings->mParts[0].mCollisionGroup.GetGroupFilter(), rig.apart.GetPtr()};
  for (const GroupFilter *filter : filters) {
    if (!filter) continue;
    // Each table is this ragdoll's own, made for it (`settle`, `allApart`): changed in place, its
    // bodies meet by it from the next step, no body's group set anew.
    auto &table = *const_cast<GroupFilterTable *>(static_cast<const GroupFilterTable *>(filter));
    for (uint32_t a = 0; a < count; ++a)
      if (rig.parts[a].torn)
        for (uint32_t b = 0; b < count; ++b)
          if (!rig.parts[b].torn) table.EnableCollision(a, b);
  }
}

}  // namespace trillion
