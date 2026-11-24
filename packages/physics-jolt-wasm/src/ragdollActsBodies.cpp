// The acts of a ragdoll with another body (`ragdollActs.h`, law 15): carried by what moves, holding
// another's hand, carrying or dragging a body that is down, seizing one and throwing it, pressed in
// a crowd — each through the grab's own grips on the other's parts (`ragdollGrab.cpp`): what a grip
// bears is counted in its balance as a load (`carriedLoad`) and leaned into as a steady push (law
// 6), and the other answers what reaches it through the joint by its own laws. Word layouts:
// `packages/sdk-core/src/physics/ragdoll/ragdollLayout.ts`.
#include "ragdollArms.h"
#include "ragdollStep.h"

#include <Jolt/Physics/Body/BodyLock.h>

using namespace JPH;

namespace trillion {

namespace {

/// What pulls a body by its hands joined to another's (`Bodies::pulled`): holding hands, carrying a
/// body, throwing one.
constexpr ActBits PULLED{ACT_HOLD_HANDS, ACT_CARRY_BODY, ACT_GRAB_AND_THROW};

/// The other ragdoll whose part `id` is — what an act about another body names (`Act::body`) —;
/// null for a body no ragdoll's part, gone, or one of `rig`'s own.
Rig *otherOf(const Rig &rig, BodyID id) {
  if (id.IsInvalid()) return nullptr;
  uint32_t index = slotIndexOf(id);
  Rig *other = world().slots[index].id == id ? rigOfSlot(index) : nullptr;
  return other == &rig ? nullptr : other;
}

/// Point `local` of part `i` of `other`, in that part's frame, where its body stands now — read from
/// the body (`bodyPoint`), whatever the other's controller last measured.
Vec3 partAt(const Rig &other, int i, Vec3 local) {
  Vec3 point;
  return bodyPoint(other.ragdoll->GetBodyID(i), local, point) ? point : nowAt(other.parts[i], local);
}

/// `other`'s centre of mass now and — asked (`velocity` not null) — its velocity, its bodies read as
/// they stand — a part torn off it no more of it.
void motionOf(const Rig &other, Vec3 &centre, Vec3 *velocity) {
  const BodyLockInterfaceNoLock &locks = world().system->GetBodyLockInterfaceNoLock();
  centre = Vec3::sZero();
  if (velocity) *velocity = Vec3::sZero();
  float mass = 0;
  for (size_t i = 0; i < other.parts.size(); ++i) {
    if (other.parts[i].torn) continue;
    BodyLockRead lock(locks, other.ragdoll->GetBodyID(int(i)));
    if (!lock.Succeeded()) continue;
    float m = other.parts[i].mass;
    centre += Vec3(lock.GetBody().GetCenterOfMassPosition()) * m;
    if (velocity) *velocity += lock.GetBody().GetLinearVelocity() * m;
    mass += m;
  }
  if (mass <= 0) return;
  centre /= mass;
  if (velocity) *velocity /= mass;
}

/// The hands of `rig` that grip parts of `other` (`handBit`s).
uint32_t handsOnBody(const Rig &rig, const Rig &other) {
  return handsWhere([&](int s) { return gripsRagdoll(rig, s) == rigIndex(other); });
}

/// The hands of `rig` whose grab is about a part of `other` — reaching for it, or gripping it
/// (`handBit`s): what letting go of `other` releases.
uint32_t handsAbout(const Rig &rig, const Rig &other) {
  const Targets &t = rig.reflexes.targets;
  return handsWhere([&](int s) { return (t.grabs & handBit(s)) && otherOf(rig, t.grabBody[s]) == &other; });
}

/// Whether a hand of `other` grips `rig`'s arm `s` — its hand or its forearm — (`Rig::holders`):
/// one joint joins two hands, whichever closed it.
bool heldBy(const Rig &rig, int s, const Rig &other) {
  const Arm &arm = rig.reflexes.arms[s];
  for (const Holder &holder : rig.holders) {
    const Ref<TwoBodyConstraint> &grip = other.reflexes.targets.grip[holder.hand];
    if (holder.rig != rigIndex(other) || !grip) continue;
    BodyID id = grip->GetBody2()->GetID();
    for (int i : {arm.lower, arm.hand})
      if (i >= 0 && id == rig.ragdoll->GetBodyID(i)) return true;
  }
  return false;
}

// CARRIED.

/// Whether another ragdoll's hand grips a part of `rig` (`Rig::holders`), or a joint the page made
/// holds its trunk — a strap, a hook; on a part torn off it, none —: what holds it is no foot of its
/// own.
bool heldUp(const Rig &rig) {
  if (!rig.holders.empty()) return true;
  for (const RagdollPartState &part : rig.parts)
    if (!part.torn && ofTrunk(part) && jointHolds(part.slot))
      return true;
  return false;
}

/// The ragdoll whose hand grips a part of `rig` (`Rig::holders`, the first): what carries it; null
/// for none.
const Rig *carrierOf(const Rig &rig) { return rig.holders.empty() ? nullptr : rigAt(rig.holders.front().rig); }

/// Whether `rig`, off its feet, has been set down on them: two legs, its trunk within
/// `balance.upright` of upright and its pelvis `carried.standsOver` of its leg over its soles or more.
bool setOnFeet(const Rig &rig, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  if (!twoLegs(rig) || uprightOf(rig, up) < rig.tuned[TUNE_BALANCE_UPRIGHT]) return false;
  return rig.parts[r.pelvis].nowCentre.Dot(up) - feetHeight(rig, up) > rig.tuned[TUNE_CARRIED_STANDS_OVER] * legLength(r);
}

/// CARRIED's ask: what holds it up — its centre's acceleration over the last step against its pull,
/// eased over a reaction, from 0 falling free to 1 held whole (`Borne::up`) —; borne while what holds
/// it up past `carried.heldUp` is another's hand or a joint on its trunk, or — off its feet, not set
/// on them (`setOnFeet`): its own sway on its feet is no carrying — moves it faster than
/// `carried.moving` (`Acts::carried`). Lifted off its feet by what holds it, it fights for no
/// balance — it leaves its feet, nothing lost: no fall's reactions (`leaveFeet`) —; borne off them,
/// it neither lands nor braces (`Acts::borne`) — lying, it is borne off again (`fallAgain`). Set
/// down, its hand let go of what carried it, it lies as its fall lays it, or, as awake as
/// `carried.stand` or more and set on its feet, stands there (`standUp`).
void askCarried(Rig &rig, const Act &act, float dt, Vec3 up) {
  Reflexes &r = rig.reflexes;
  Acts &a = r.acts;
  Borne &b = a.bodies.borne;
  if (act.time == 0) b = Borne{};
  float pull = pullOn(rig);
  // From its second step on, the velocity of the last is read.
  float felt = act.time > 0 && pull > 0 ? 1 + (r.ownVelocity - b.velocity).Dot(up) / (dt * pull) : 1.0f;
  b.velocity = r.ownVelocity;
  b.up += (Clamp(felt, 0.0f, 1.0f) - b.up) * reactionShare(rig, dt);
  bool bears = b.up > rig.tuned[TUNE_CARRIED_HELD_UP], held = bears && heldUp(rig), onFeet = setOnFeet(rig, up);
  bool borne = held || (bears && !onFeet && r.ownVelocity.Length() > rig.tuned[TUNE_CARRIED_MOVING]);
  if (r.phase == Phase::Standing) {
    // On its feet, it stands as its balance stands it; lifted off them by what holds it, it leaves
    // them.
    if (!held || r.unsupported <= 0) return;
    leaveFeet(rig);
  }
  if (borne) {
    if (r.phase != Phase::Falling) fallAgain(rig);
    a.borne = a.carried = true;
    return;
  }
  if (b.hug >= 0) releaseGrips(rig, handBit(b.hug));
  b.hug = b.shoulder = -1;
  if (act.value >= rig.tuned[TUNE_CARRIED_STAND] && onFeet) standUp(rig, dt, up);
}

/// An awake carried body's arms, by `awake`: held by another, its hand nearer that one's chest takes
/// that one's far upper arm at its shoulder — round its shoulders — and draws itself in by
/// `carried.hug` of its grip's pull, hanging by it (`takeHold`); its other free hands before its own
/// chest. The hand and the shoulder are chosen once, and kept while it reaches for or grips that
/// shoulder: a body held nearly as far from both shoulders would trade them step by step.
void holdOn(Rig &rig, float awake) {
  Reflexes &r = rig.reflexes;
  Borne &b = r.acts.bodies.borne;
  const Rig *carrier = carrierOf(rig);
  if (carrier && twoArms(rig)) {
    const Reflexes &c = carrier->reflexes;
    if (b.hug < 0) {
      Vec3 middle = partAt(*carrier, c.chest, carrier->parts[c.chest].centre);
      auto near = [&](int s) { return (shoulderOf(rig, r.arms[s], Pose::Loose) - middle).LengthSq(); };
      b.hug = near(1) < near(0) ? 1 : 0;
    }
    bool kept = b.shoulder >= 0 && size_t(b.shoulder) < carrier->parts.size() && !carrier->parts[size_t(b.shoulder)].torn &&
                reachesFor(rig, b.hug, carrier->ragdoll->GetBodyID(b.shoulder));
    if (!kept) {
      // Its far shoulder: of the carrier's upper arms, the one farther from this body.
      auto far = [&](int k) {
        int i = c.arms[k].upper;
        return i < 0 ? -1.0f : (partAt(*carrier, i, carrier->parts[i].joint) - r.own).LengthSq();
      };
      b.shoulder = c.arms[far(1) > far(0) ? 1 : 0].upper;
    }
    if (b.shoulder >= 0) takeHold(rig, b.hug, carrier->ragdoll->GetBodyID(b.shoulder), carrier->parts[size_t(b.shoulder)].joint, false);
    r.targets.pull[b.hug] = rig.tuned[TUNE_CARRIED_HUG] * awake;
  }
  Vec3 right = rightNow(rig), front = frontAs(rig, Pose::Loose);
  float farthest = rig.tuned[TUNE_AIM_FARTHEST];
  for (int s = 0; s < 2; ++s)
    if (s != b.hug && armFree(rig, s))
      handTo(rig, s, atChest(rig, s, 0), right * signOf(s) - front, 1, Pose::Loose, awake, awake, farthest);
}

/// CARRIED's pose, borne off its feet, by `w`, as awake as `act`'s value: each joint but an arm's
/// whose hand grips or reaches — its grab's own (`grabStep`) — and a part torn off, from the turn it
/// hangs in toward the animation's pose on its parent by that much, its muscle from `carried.limp`
/// of the page's toward the page's whole — limp, its head and limbs hang and swing with what carries
/// it, its joints damping their swing and pulling none of it back —; awake, its trunk, neck and head
/// held as the animation holds them on its pelvis (`holdTrunk`, at `carried.tone`), its hips and
/// knees gathered `carried.hips` and `carried.knees`, its arms holding on (`holdOn`).
void poseCarried(Rig &rig, const Act &act, float w) {
  Reflexes &r = rig.reflexes;
  if (!r.acts.carried) return;
  float awake = Clamp(act.value, 0.0f, 1.0f) * w, limp = rig.tuned[TUNE_CARRIED_LIMP];
  // A hand that grips grabs too (`Targets::grabs`): its grip closed on what it reached for.
  uint32_t grabbing = r.targets.grabs & BOTH_HANDS;
  auto ofGrabbing = [&](int i) {
    for (int s = 0; s < 2; ++s)
      if ((grabbing & handBit(s)) && ofArm(r.arms[s], i)) return true;
    return false;
  };
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    RagdollPartState &part = rig.parts[i];
    if (part.parent < 0 || part.torn || (grabbing && ofGrabbing(int(i)))) continue;
    const RagdollPartState &parent = rig.parts[part.parent];
    Quat hangs = (parent.nowTurn.Conjugated() * part.nowTurn).Normalized();
    rebase(rig, part);
    part.local = hangs.SLERP(part.local, awake).Normalized();
    part.driveMuscle = part.muscle * (limp + (1 - limp) * awake);
  }
  if (awake <= 0) return;
  holdTrunk(rig, rig.tuned[TUNE_CARRIED_TONE] * awake);
  for (const Leg &leg : r.legs)
    if (leg.calf >= 0) foldLeg(rig, leg, rig.tuned[TUNE_CARRIED_HIPS] * awake, rig.tuned[TUNE_CARRIED_KNEES] * awake);
  holdOn(rig, awake);
}

// HOLD HANDS.

/// The hand of `rig` an act about `point` takes it with: the side it names, else the one on the
/// point's side across its front.
int handFor(const Rig &rig, const Act &act, Vec3 point, Vec3 up) {
  if (int named = namedSide(act); named >= 0) return named;
  return (point - rig.reflexes.own).Dot(rightOf(rig, up)) >= 0 ? 1 : 0;
}

/// HOLD HANDS's ask, the other's part named: its hand for it (`handFor`), chosen once and kept while
/// the act lasts (`Bodies::hand`) — held by the other's own grip already, it closes none of its own,
/// one joint joining two hands —, from a reaction on its feet, reaches for it and grips it as a grab
/// does.
void askHoldHands(Rig &rig, const Act &act, Vec3 up) {
  Reflexes &r = rig.reflexes;
  const Rig *other = otherOf(rig, act.body);
  Vec3 point;
  if (!other || !pointOf(act, point)) return;
  int &s = r.acts.bodies.hand;
  if (s < 0) s = handFor(rig, act, point, up);
  if (heldBy(rig, s, *other)) {
    // Its own grab of the other let go of, closed or still reaching: one joint joins two hands.
    if (uint32_t mine = handsAbout(rig, *other) & handBit(s)) releaseGrips(rig, mine);
    return;
  }
  if (r.phase == Phase::Standing && act.time >= reactionOf(rig)) takeHold(rig, s, act.body, act.at, true);
}

/// HOLD HANDS's pose, on its feet, by `w`: the hand joined to the other's — by its own grip, or the
/// other's — its wrist held toward the other's part from its shoulder, `holdHands.reach` of its arm
/// out, its elbow out as a gripping arm's either way (`elbowPole`), at `holdHands.tone` of its muscle
/// and no hold: pulled further, its arm gives as an arm does, and the pull reaches its shoulder.
void poseHoldHands(Rig &rig, const Act &act, float w, Vec3 up) {
  Reflexes &r = rig.reflexes;
  const Rig *other = otherOf(rig, act.body);
  int s = r.acts.bodies.hand;
  Vec3 point;
  if (!other || s < 0 || !pointOf(act, point)) return;
  bool mine = gripsRagdoll(rig, s) == rigIndex(*other);
  if (!mine && !heldBy(rig, s, *other)) return;
  const Arm &arm = r.arms[s];
  Vec3 shoulder = shoulderOf(rig, arm, Pose::Aimed);
  Vec3 goal = shoulder + (point - shoulder).NormalizedOr(-up) * (rig.tuned[TUNE_HOLD_HANDS_REACH] * armOf(arm));
  if (mine) {
    holdWristAt(rig, s, goal, Pose::Aimed);
    r.acts.steer |= handBit(s);
  } else {
    armTo(rig, arm, goal, elbowPole(rig, s, Pose::Aimed, up), Pose::Aimed, rig.tuned[TUNE_AIM_FARTHEST]);
    looseArm(rig, arm);
  }
  float tone = rig.tuned[TUNE_HOLD_HANDS_TONE] * w;
  toneArm(rig, arm, tone, tone);
}

// CARRY BODY.

/// How a carry takes the other body, by the part the act names: by its wrists — a hand, a forearm
/// —, by its ankles — a foot, a calf —, up in its arms — its pelvis, a thigh —, else under its arms.
enum Hold : int { WRISTS, ANKLES, ARMPITS, CRADLE };
Hold holdOf(uint32_t role) {
  if (role == ROLE_HAND || role == ROLE_LOWER_ARM) return WRISTS;
  if (role == ROLE_FOOT || role == ROLE_CALF) return ANKLES;
  return role == ROLE_PELVIS || role == ROLE_THIGH ? CRADLE : ARMPITS;
}

/// A carry's stages (`stageOf`): its hands taken to the other and its body come down to them, from
/// the time it came within reach; lifting it in its arms; carrying it there; dragging it.
enum HaulStage : int { TAKING, LIFTING, CARRYING, DRAGGING };

/// Chooses, once, the handles of `other` a carry takes it by (`Haul::hold`), from `from`, its right
/// `right` (`Haul::part`, `Haul::local`, left hand then right): its wrists, its ankles, its armpits —
/// each to the hand on its side across its right as they lie then —; in its arms, its chest under
/// its back and the knee of its thigh nearer `from`, the one on its right to its right hand. Kept
/// while it holds so: a body lying along its front never trades them step by step; a handle torn off
/// it (`ragdollTear.cpp`), chosen anew. False for a body without them.
bool handlesOf(const Rig &other, Haul &h, Vec3 right, Vec3 from) {
  auto torn = [&](int i) { return other.parts[size_t(i)].torn; };
  if (h.part[0] >= 0 && !torn(h.part[0]) && !torn(h.part[1])) return true;
  const Reflexes &o = other.reflexes;
  struct Handle {
    int part;
    Vec3 local;
  };
  // Part `i`'s far end — the next joint along its limb —, or its joint; none for no part.
  auto tip = [&](int i) { return Handle{i, i < 0 ? Vec3::sZero() : other.parts[i].tip}; };
  auto joint = [&](int i) { return Handle{i, i < 0 ? Vec3::sZero() : other.parts[i].joint}; };
  Handle a, b;
  if (h.hold == WRISTS) a = tip(o.arms[0].lower), b = tip(o.arms[1].lower);
  else if (h.hold == ANKLES) a = tip(o.legs[0].calf), b = tip(o.legs[1].calf);
  else if (h.hold == ARMPITS) a = joint(o.arms[0].upper), b = joint(o.arms[1].upper);
  else {
    if (o.legs[0].thigh < 0 || o.legs[1].thigh < 0) return false;
    auto knee = [&](int s) { return (partAt(other, o.legs[s].thigh, other.parts[o.legs[s].thigh].tip) - from).LengthSq(); };
    a = {o.chest, other.parts[o.chest].centre}, b = tip(o.legs[knee(1) < knee(0) ? 1 : 0].thigh);
  }
  if (a.part < 0 || b.part < 0 || torn(a.part) || torn(b.part)) return false;
  if (partAt(other, a.part, a.local).Dot(right) > partAt(other, b.part, b.local).Dot(right)) std::swap(a, b);
  h.part[0] = a.part, h.local[0] = a.local;
  h.part[1] = b.part, h.local[1] = b.local;
  return true;
}

/// How far `other`'s centre of mass stands under `rig`'s chest along `up`: what a lift closes — a
/// load left behind as its body rises opens it.
float underChest(const Rig &rig, const Rig &other, Vec3 up) {
  Vec3 centre;
  motionOf(other, centre, nullptr);
  return (rig.parts[rig.reflexes.chest].nowCentre - centre).Dot(up);
}

/// TAKING: out of reach of its handles' middle it walks there (`walkTo`); within, each hand takes
/// its handle and it comes down to them over `carry.lift` as to what it carries (`takeDown`, the
/// other's mass, as low as `carry.squat` and `carry.stoop` let it); both gripping, it drags it, or
/// — held to lift in its arms — lifts it if the other's mass is within `carryBody.lift` of its own
/// as its strength leaves it (`strengthOf`), else lets go to take it under its arms.
void takeBody(Rig &rig, Act &act, const Rig &other, float w, Vec3 up) {
  Reflexes &r = rig.reflexes;
  Haul &h = r.acts.bodies.haul;
  Vec3 points[2] = {partAt(other, h.part[0], h.local[0]), partAt(other, h.part[1], h.local[1])};
  if (walkTo(rig, 0.5f * (points[0] + points[1]), w, up)) return toStage(act, TAKING);
  for (int s = 0; s < 2; ++s) takeHold(rig, s, other.ragdoll->GetBodyID(h.part[s]), h.local[s], true);
  h.bow = takeDown(rig, act, other.reflexes.mass, std::min(points[0].Dot(up), points[1].Dot(up)), w, up);
  if (handsOnBody(rig, other) != BOTH_HANDS) return;
  h.risen = h.strained = 0;
  if (h.hold != CRADLE) return toStage(act, DRAGGING);
  if (other.reflexes.mass <= rig.tuned[TUNE_CARRY_BODY_LIFT] * r.mass * strengthOf(rig)) {
    h.from = underChest(rig, other, up);
    return toStage(act, LIFTING);
  }
  releaseGrips(rig, BOTH_HANDS);
  h = Haul{ARMPITS};
  toStage(act, TAKING);
}

/// LIFTING and CARRYING: up from where it came down over `carry.lift` by its legs and back, its arms
/// bending `carryBody.pull` of their grips' pull — what lifts the other with them —; straining — its
/// grips bearing what its arms bear at most while the other is left further under its chest than as
/// its lift began (`liftStrains`, an object's rule) — its rise waits, and past `carry.strain` it lets
/// go to take it under its arms; risen, it carries it ahead along its front at the act's speed
/// (`walk`).
void liftBody(Rig &rig, Act &act, const Rig &other, float w, float dt, Vec3 up) {
  Reflexes &r = rig.reflexes;
  Haul &h = r.acts.bodies.haul;
  if (stageOf(act) == LIFTING) {
    if (!liftStrains(rig, BOTH_HANDS, underChest(rig, other, up) - h.from, dt, h.strained, up)) riseBy(rig, h.risen, dt);
    if (h.strained > rig.tuned[TUNE_CARRY_STRAIN]) {
      releaseGrips(rig, BOTH_HANDS);
      h = Haul{ARMPITS};
      return toStage(act, TAKING);
    }
    if (h.risen >= 1) toStage(act, CARRYING);
  }
  float risen = smooth(h.risen);
  bowBy(rig, h.bow, 1 - risen, w);
  for (int s = 0; s < 2; ++s) r.targets.pull[s] = rig.tuned[TUNE_CARRY_BODY_PULL] * risen * w;
  if (stageOf(act) == CARRYING && act.value > 0) walk(rig, frontOf(rig, up) * leadFor(rig, act.value, up), w, up);
}

/// DRAGGING: risen from where it came down over `carry.lift` to a bow of `carryBody.bow` over its
/// hands, it walks backwards from the other at the act's speed (`walk`), led less as what its grips
/// pull across up nears `pushPull.strength` of its weight as its strength leaves it (`leadAgainst`):
/// a body too heavy, it strains on, its feet sliding only past their grip; the pull it leans away
/// from as any steady push (`bodiesPush`).
void dragBody(Rig &rig, const Act &act, float w, float dt, Vec3 up) {
  Reflexes &r = rig.reflexes;
  Haul &h = r.acts.bodies.haul;
  riseBy(rig, h.risen, dt);
  float risen = smooth(h.risen), bow = rig.tuned[TUNE_CARRY_BODY_BOW];
  bowBy(rig, {h.bow.crouch * (1 - risen), h.bow.stoop + (bow - h.bow.stoop) * risen}, 1, w);
  if (act.value <= 0) return;
  float most = rig.tuned[TUNE_PUSH_PULL_STRENGTH] * weightOf(rig) * strengthOf(rig);
  walk(rig, -frontOf(rig, up) * leadAgainst(rig, act.value, flat(r.acts.bodies.pulled, up).Length(), most, up), w, up);
}

/// CARRY BODY's ask, on its feet, the other's part named: its hold from that part (`holdOf`), each
/// hand's handle (`handlesOf`); dropped — a grip given past what it holds —, it takes it again. Off
/// its feet, a carry still to take the other waits: it comes down to it from when it stands again.
void askCarryBody(Rig &rig, Act &act, float w, float dt, Vec3 up) {
  Reflexes &r = rig.reflexes;
  Haul &h = r.acts.bodies.haul;
  const Rig *other = otherOf(rig, act.body);
  if (act.time == 0) {
    int named = other ? rankOfSlot(*other, slotIndexOf(act.body)) : -1;
    h = Haul{named >= 0 ? holdOf(other->parts[named].role) : ARMPITS};
    toStage(act, TAKING);
  }
  // A handle it took torn off the other, and its hold has none left — a wrist, an ankle, an armpit
  // gone —: it lets go and takes the body by the next hold that has them.
  if (other && h.part[0] >= 0 && !handlesOf(*other, h, rightOf(rig, up), r.own)) {
    releaseGrips(rig, handsAbout(rig, *other));
    for (Hold next : {ARMPITS, CRADLE, ANKLES})
      if (h = Haul{next}; handlesOf(*other, h, rightOf(rig, up), r.own)) break;
    toStage(act, TAKING);
  }
  if (!other || r.phase != Phase::Standing || !handlesOf(*other, h, rightOf(rig, up), r.own)) {
    if (stageOf(act) == TAKING) toStage(act, TAKING);
    return;
  }
  if (stageOf(act) != TAKING && handsOnBody(rig, *other) != BOTH_HANDS) toStage(act, TAKING);
  if (stageOf(act) == TAKING) takeBody(rig, act, *other, w, up);
  else if (stageOf(act) == DRAGGING) dragBody(rig, act, w, dt, up);
  else liftBody(rig, act, *other, w, dt, up);
}

// GRAB AND THROW.

/// A throw's stages (`stageOf`): reaching to seize the other; seized, winding up and driven through
/// from then; let go, following through from then.
enum HurlStage : int { SEIZING, THROWING, FOLLOWING };

/// GRAB AND THROW's ask, on its feet, the other's part named, its throw toward its side — the one
/// named, else the right — across its front, as that stood once it seized it (`Bodies::hurl`). From a
/// reaction it walks within reach of the other's chest (`walkTo`), on in while either handle is out
/// of its hand's reach (`walkOn`), and takes its collar — its chest at its neck — with that side's
/// hand and its belt — its pelvis — with the other, within `grabThrow.seize`. Seized: over
/// `throwing.windUp` its arms draw it in by `grabThrow.pull` of their grips' pull, its trunk turned
/// `throwing.twist` away from its side and its weight `throwing.lean` back from the throw — off its
/// own support, the other's balance answering by its own laws —; then over `grabThrow.drive` its
/// trunk turns through toward its side and its weight goes along the throw, drawn along — its steps
/// follow —, its wrists held before its trunk where they closed (`Targets::gripped`), carrying the
/// other round; it lets go once past `grabThrow.releaseFrom` of its drive the other's momentum
/// turns within `grabThrow.along` of the throw's way and gains along it no more — its drive gives
/// it none past there —, or at the drive's end; then it comes back over `throwing.follow` from
/// where its drive left it (`blowTurn`). `Act::kept`'s z: the other's speed along the way at its
/// drive's last step, then where its drive left it.
void askGrabThrow(Rig &rig, Act &act, float w, Vec3 up) {
  Reflexes &r = rig.reflexes;
  Acts &a = r.acts;
  Vec3 &way = a.bodies.hurl;
  const Rig *other = otherOf(rig, act.body);
  if (act.time == 0) toStage(act, SEIZING);
  if (!other || r.phase != Phase::Standing) return;
  int s = namedSide(act, 1);
  const Reflexes &v = other->reflexes;
  if (stageOf(act) == SEIZING) {
    if (act.time < reactionOf(rig)) return;
    Vec3 chest = partAt(*other, v.chest, other->parts[v.chest].centre);
    if (walkTo(rig, chest, w, up)) return;
    takeHold(rig, s, other->ragdoll->GetBodyID(v.chest), other->parts[v.chest].tip, true);
    takeHold(rig, 1 - s, other->ragdoll->GetBodyID(v.pelvis), other->parts[v.pelvis].centre, true);
    // A handle out of its hand's reach as its grab last read it (`Targets::far`) — the belt, lower
    // than the collar —: it steps on in toward the other's chest, to where its walk stops.
    if (r.targets.far[0] || r.targets.far[1]) walkOn(rig, chest, w, up);
    if (handsOnBody(rig, *other) != BOTH_HANDS) return;
    toStage(act, THROWING);
    act.kept.SetZ(0);
    way = rightOf(rig, up) * signOf(s);
  }
  float wind = rig.tuned[TUNE_THROWING_WIND_UP], drive = rig.tuned[TUNE_GRAB_THROW_DRIVE], since = sinceStage(act);
  float through = 0, pull = rig.tuned[TUNE_GRAB_THROW_PULL];
  if (stageOf(act) == FOLLOWING) {
    through = blowTurn(AFTER, since / rig.tuned[TUNE_THROWING_FOLLOW], act.kept.GetZ());
    pull = 0;
  } else if (since < wind) {
    through = blowTurn(WINDING, since / wind, 0);
    pull *= -through;
  } else {
    float driven = (since - wind) / drive, k = smooth(driven);
    through = blowTurn(DRIVEN, driven, 0);
    a.drawn = true;
    Vec3 centre, velocity;
    motionOf(*other, centre, &velocity);
    velocity = flat(velocity, up);
    float gone = velocity.Dot(way), was = act.kept.GetZ();
    act.kept.SetZ(gone);
    bool along = k >= rig.tuned[TUNE_GRAB_THROW_RELEASE_FROM] && gone >= std::cos(rig.tuned[TUNE_GRAB_THROW_ALONG]) * velocity.Length() &&
                 !velocity.IsNearZero() && gone <= was;
    if (along || since >= wind + drive) {
      // Every hand about it lets go: one whose grip opened mid-drive reaches for it no more.
      releaseGrips(rig, handsAbout(rig, *other));
      toStage(act, FOLLOWING);
      // Its follow-through comes back from where its drive left it.
      act.kept.SetZ(through);
    }
  }
  // Turned toward its side is a turn about up the other way.
  throwStance(a, up, way, -signOf(s) * rig.tuned[TUNE_THROWING_TWIST], rig.tuned[TUNE_THROWING_LEAN], through, w);
  uint32_t on = handsOnBody(rig, *other);
  for (int k = 0; k < 2; ++k)
    if (on & handBit(k)) r.targets.pull[k] = pull * w;
  a.steer |= on;
}

// CROWD.

/// CROWD's ask: down, its head guarded from above (`guardFrom`); on its feet, its trunk turned, up to
/// `crowd.turn`, to set a shoulder — the side named, else the nearer — toward where the press comes
/// from, as far as the press carries its capture point past where its balance means it
/// (`Reflexes::pressed`, wholly from `crowd.felt`) — its own walk none of it —; its steps
/// `crowd.shuffle` as long and `crowd.lift` as high — small quick steps with the flow —; along its
/// way, asked one, its weight led `crowd.press` ahead of its centre of mass (`walk`): it presses on
/// what stands in its way. No other body is looked for: what presses on it is what its contacts give
/// it, as its balance reads it.
void askCrowd(Rig &rig, const Act &act, float w, float dt, Vec3 up) {
  Reflexes &r = rig.reflexes;
  Acts &a = r.acts;
  if (r.phase != Phase::Standing) return guardFrom(rig, up, w, dt);
  if (!twoLegs(rig)) return;
  Vec3 carried = flat(r.pressed, up);
  if (float far = carried.Length(); far > 1e-6f) {
    Vec3 from = -carried / far, right = rightOf(rig, up);
    // The turn about up that brings its right shoulder round to where the press comes from; its
    // left, half a turn on.
    float toRight = std::atan2(right.Cross(from).Dot(up), right.Dot(from)), toLeft = std::remainder(toRight + JPH_PI, 2 * JPH_PI);
    int named = namedSide(act);
    float turn = named == 1 ? toRight : named == 0 ? toLeft : std::abs(toRight) <= std::abs(toLeft) ? toRight : toLeft;
    float most = rig.tuned[TUNE_CROWD_TURN];
    a.bend += up * (Clamp(turn, -most, most) * w * smooth(far / rig.tuned[TUNE_CROWD_FELT]));
  }
  a.feet.asked = true;
  for (float &time : a.feet.stepTime) time *= 1 + (rig.tuned[TUNE_CROWD_SHUFFLE] - 1) * w;
  a.feet.stepLift *= 1 + (rig.tuned[TUNE_CROWD_LIFT] - 1) * w;
  if (Vec3 way = wayOf(rig, act, r.own, up); !way.IsNearZero()) walk(rig, way * rig.tuned[TUNE_CROWD_PRESS], w, up);
}

/// CROWD's pose, by `w`: on its feet, each free hand before its chest, `crowd.guard` of its arm ahead
/// of it at its chest's height, its elbow out — its forearms between its chest and the press;
/// lying, each free hand guarding its head from above as a guard does (`guardOf`).
void poseCrowd(Rig &rig, float w, Pose pose) {
  Reflexes &r = rig.reflexes;
  bool standing = pose == Pose::Aimed;
  int at = standing ? r.chest : r.head;
  if (at < 0 || (!standing && r.phase == Phase::Falling)) return;
  const RagdollPartState &part = rig.parts[at];
  Vec3 front = frontAs(rig, pose), right = rightAs(rig, pose);
  float farthest = rig.tuned[TUNE_AIM_FARTHEST];
  for (int s = 0; s < 2; ++s) {
    if (!armFree(rig, s)) continue;
    float side = signOf(s);
    Vec3 goal = standing ? aimedAt(part, part.centre) + front * (rig.tuned[TUNE_CROWD_GUARD] * armOf(r.arms[s])) + right * (side * part.radius)
                         : guardOf(rig, part, part.nowCentre, r.hitFrom, right, side);
    handTo(rig, s, goal, right * side, w, pose, 1, 1, farthest);
  }
}

}  // namespace

void bodiesBegin(Rig &rig, float dt) {
  // Read for the acts it pulls by alone (`PULLED`): carried or in a crowd, nothing reads it.
  if (!(rig.reflexes.acts.live & PULLED).any()) return;
  // Each grip of its own on another's part, and each of another's on a part of its own
  // (`Rig::holders`): the joint's one pull, each way on each body (`gripImpulse`).
  uint32_t mine = handsWhere([&](int s) { return gripsRagdoll(rig, s) != NO_RIG; });
  Vec3 pull = gripsPull(rig.reflexes.targets, mine);
  for (const Holder &holder : rig.holders)
    if (const Rig *other = rigAt(holder.rig)) pull -= gripsPull(other->reflexes.targets, handBit(holder.hand));
  rig.reflexes.acts.bodies.pulled = pull / dt;
}

void askBodies(Rig &rig, uint32_t kind, Act &act, float w, float dt, Vec3 up) {
  if (kind == ACT_CARRIED) return askCarried(rig, act, dt, up);
  if (kind == ACT_CROWD) return askCrowd(rig, act, w, dt, up);
  // Its hands are its arms': with none, the acts by its hands ask nothing.
  if (!twoArms(rig)) return;
  if (kind == ACT_HOLD_HANDS) askHoldHands(rig, act, up);
  else if (kind == ACT_CARRY_BODY) askCarryBody(rig, act, w, dt, up);
  else if (kind == ACT_GRAB_AND_THROW) askGrabThrow(rig, act, w, up);
}

void poseBodies(Rig &rig, Pose pose, Vec3 up) {
  const Acts &a = rig.reflexes.acts;
  if (float w = shareOf(a, ACT_CROWD); w > 0) poseCrowd(rig, w, pose);
  if (pose == Pose::Loose) {
    if (float w = shareOf(a, ACT_CARRIED); w > 0) poseCarried(rig, a.all[ACT_CARRIED], w);
    return;
  }
  if (float w = shareOf(a, ACT_HOLD_HANDS); w > 0) poseHoldHands(rig, a.all[ACT_HOLD_HANDS], w, up);
  // Driven through its throw, the arms that carry the other round at `throwing.tone` of their
  // muscle.
  if (float w = shareOf(a, ACT_GRAB_AND_THROW); w > 0 && stageOf(a.all[ACT_GRAB_AND_THROW]) == THROWING) {
    float tone = rig.tuned[TUNE_THROWING_TONE] * w;
    for (int s = 0; s < 2; ++s)
      if (a.steer & handBit(s)) toneArm(rig, rig.reflexes.arms[s], tone, tone);
  }
}

void bodiesPush(Rig &rig, float, Vec3 up, Vec3 &held) {
  const Acts &a = rig.reflexes.acts;
  float w = std::max({shareOf(a, ACT_HOLD_HANDS), shareOf(a, ACT_CARRY_BODY), shareOf(a, ACT_GRAB_AND_THROW)});
  // What its joined hands give and take reaches its trunk through its arms, which no hold carries:
  // its balance leans into it as into any steady push, no push of its own added.
  if (w > 0) held += flat(a.bodies.pulled, up) * w;
}

void endBodies(Rig &rig, uint32_t kind) {
  Acts &a = rig.reflexes.acts;
  // What it held of the other for it it lets go of, its hands still reaching for it too.
  if (const Rig *other = otherOf(rig, a.all[kind].body); other && kind != ACT_CROWD) releaseGrips(rig, handsAbout(rig, *other));
  if (kind == ACT_CARRIED) {
    if (a.bodies.borne.hug >= 0) releaseGrips(rig, handBit(a.bodies.borne.hug));
    a.bodies.borne = Borne{};
  }
  if (kind == ACT_HOLD_HANDS) a.bodies.hand = -1;
  if (kind == ACT_CARRY_BODY) a.bodies.haul = Haul{};
  if (kind == ACT_GRAB_AND_THROW) a.bodies.hurl = Vec3::sZero();
}

float grabThrowLast(const Rig &rig) {
  // Seized, its wind-up, its drive and its follow-through; let go, its follow-through from then;
  // not yet, as long as it reaches to seize.
  const Act &act = rig.reflexes.acts.all[ACT_GRAB_AND_THROW];
  float from = act.kept.GetY(), follow = rig.tuned[TUNE_THROWING_FOLLOW];
  if (stageOf(act) == FOLLOWING) return from + follow;
  if (stageOf(act) == THROWING) return from + rig.tuned[TUNE_THROWING_WIND_UP] + rig.tuned[TUNE_GRAB_THROW_DRIVE] + follow;
  return reactionOf(rig) + rig.tuned[TUNE_GRAB_THROW_SEIZE];
}

}  // namespace trillion
