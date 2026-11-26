// What stands under a standing body's feet (`ragdollReflexes.h` law 14): what its planted soles
// stand on — on a face not level, the slope they rest on; on two faces, the one that holds them
// better — and the friction they hold by, their slide past it, a floor that moves under them and
// carries them, the slope a foot lies on, and a step's foot caught by what stands in its way —
// each through the balance's own stance and steps (`ragdollBalance.cpp`, `ragdollStep.cpp`). On
// still, level ground that holds its soles, none of it casts, and on one flat piece of it under a
// sole none of it changes the stance by a bit; on two pieces, a sole stands on the one that holds
// it best of what it stood on, under its ends not read anew, and the ground read anew under each
// end — the greater lean its grip holds there, then the greater grip —, its stance's bounds read
// from that one.
#include "ragdollScene.h"
#include "ragdollStep.h"

#include <Jolt/Physics/Body/BodyInterface.h>
#include <Jolt/Physics/Body/BodyLock.h>

using namespace JPH;

namespace trillion {

namespace {

/// The mass of `leg`'s parts, kg: what its push past the ground's friction throws.
float legMass(const Rig &rig, const Leg &leg) {
  float mass = 0;
  for (int i : {leg.thigh, leg.calf, leg.foot})
    if (i >= 0) mass += rig.parts[i].mass;
  return mass;
}

/// Each leg's share of what the ground bears (left, right): by where `pressure` stands between two
/// planted ankles across `up` (the lever's rule), all of it on one planted alone, none in the air.
void loadShares(const Reflexes &r, Vec3 pressure, Vec3 up, float share[2]) {
  share[0] = r.legs[0].planted ? 1.0f : 0.0f;
  share[1] = r.legs[1].planted ? 1.0f : 0.0f;
  if (!r.legs[0].planted || !r.legs[1].planted) return;
  Vec3 from = flat(r.legs[0].ankle, up), line = flat(r.legs[1].ankle, up) - from;
  float t = Clamp((flat(pressure, up) - from).Dot(line) / std::max(line.LengthSq(), 1e-8f), 0.0f, 1.0f);
  share[0] = 1 - t;
  share[1] = t;
}

/// Whether `leg` stands on what its sole met (`Leg::ground`), planted: what holds it by its grip.
bool gripping(const Leg &leg) { return leg.planted && !leg.ground.body.IsInvalid(); }

/// The friction cone at `leg`'s sole for the ground's force `force`: what the ground must give
/// along its ground for the sole to hold (`along`), and the most its grip gives there (`Leg::grip`).
float coneOf(const Leg &leg, Vec3 force, Vec3 &along) {
  Vec3 normal = leg.ground.normal;
  float pressed = force.Dot(normal);
  along = force - normal * pressed;
  return leg.grip * std::max(pressed, 0.0f);
}

/// Whether a force on the body, `force` per kilogram — the ground's, whole or as its soles feel it
/// (`gripGround`), or what the ground must hold a swept sole against (`sweepSole`) — leans off
/// `leg`'s ground's normal further than its grip holds (`coneOf`): whatever share of it the sole
/// bears, that share leans as the whole — it scales both what the ground must give along it and
/// what its friction holds.
bool slips(const Leg &leg, Vec3 force) {
  Vec3 along;
  float most = coneOf(leg, force, along);
  return along.LengthSq() > most * most;
}

/// Wary of its footing a reaction after a sole `slid`; calm again over `slip.calm` once none does,
/// over a step of `dt` (`Reflexes::wary`, `AFOOT_WARY`).
void calm(Rig &rig, bool slid, float dt) {
  Reflexes &r = rig.reflexes;
  if (slid) r.wary = std::min(1.0f, r.wary + reactionShare(rig, dt));
  else if (r.wary > 0) r.wary = std::max(0.0f, r.wary - stepShare(rig.tuned[TUNE_SLIP_CALM], dt));
  r.afoot = uint8_t(r.wary > 0 ? r.afoot | AFOOT_WARY : r.afoot & ~AFOOT_WARY);
}

/// Slides `leg`'s planted sole, slipping or sliding, over a step of `dt`, `force` its share of the
/// ground's force (per kilogram of the body it holds up and pushes, `loaded` kg): what the ground
/// cannot hold of it along its ground — past its contact's friction — is the leg's push on the
/// foot, which throws it at the body's mass over the leg's, the ground's friction against its
/// slide, until that stops it. A sole sets off only where `force` leans past its grip (`slips`):
/// its friction then gives less than `force` asks along the ground, and the sole goes the way its
/// leg pushes it, never the other. Returns what the body then misses of the ground's push, per
/// kilogram.
Vec3 slideSole(const Rig &rig, Leg &leg, Vec3 force, float loaded, float dt) {
  Vec3 along;
  float most = coneOf(leg, force, along);
  bool sliding = leg.slide != Vec3::sZero();
  // What it gives: its friction, against the slide — else against the leg's push —, no more.
  Vec3 friction = (sliding ? -leg.slide.Normalized() : along.Normalized()) * most, missed = friction - along;
  Vec3 slide = leg.slide + missed * (loaded / std::max(legMass(rig, leg), 1e-3f) * dt);
  // Friction stops it once it would turn it back.
  leg.slide = sliding && slide.Dot(leg.slide) <= 0 ? Vec3::sZero() : slide;
  return missed;
}

/// The most the ground's force may lean from `up` for `leg`'s sole to hold on its ground, its load
/// shared however (`Reflexes::soleHolds`): tan(atan μ − θ), a hair under it — 0 on a slope past
/// its grip —, read from the slope's cosine c and sine s as (μ·c − s) / (c + μ·s).
void leanHeld(const Rig &rig, const Leg &leg, Vec3 up) {
  float c = Clamp(leg.ground.normal.Dot(up), -1.0f, 1.0f), s = std::sqrt(std::max(0.0f, 1 - c * c)), mu = leg.grip;
  rig.reflexes.soleHolds[legSide(rig.reflexes, leg)] = c > 0 && s < mu * c ? (mu * c - s) / (c + mu * s) * (1 - 1e-5f) : 0.0f;
}

/// Reads `leg`'s grip on its ground (`Leg::grip`) — its sole's friction as its body has it and its
/// ground's, met as the world meets two bodies — and the lean it holds (`leanHeld`).
void readGrip(const Rig &rig, const Leg &leg, Vec3 up) {
  float sole = world().system->GetBodyInterfaceNoLock().GetFriction(rig.ragdoll->GetBodyID(soleOf(leg)));
  leg.grip = combinedFriction(sole, leg.ground.friction);
  leanHeld(rig, leg, up);
}

/// The first face of `body` a sole's whole shape coming down meets (`restingSlope`): its way out
/// there (`wayOut`) — none of a face it starts in, a side it leans on or ground it stands sunk in
/// past its lift, nor of a height field's hole, which nothing meets (`isHole`).
class ComesDownOn final : public CastShapeCollector {
public:
  explicit ComesDownOn(const Body &body) : body(body) {}
  void AddHit(const ShapeCastResult &hit) override {
    const float early = hit.GetEarlyOutFraction();
    if (early >= GetEarlyOutFraction() || hit.mFraction <= 0) return;
    if (isHole(body, hit.mSubShapeID2)) return;
    UpdateEarlyOutFraction(early);
    out = wayOut(hit);
  }
  Vec3 out = Vec3::sZero();

private:
  const Body &body;
};

/// Lays `leg`'s ground (`Leg::ground`), its face met not level across `up`, on the slope its sole
/// rests on: the way out of that body where the sole's whole shape, as its body stands, first comes
/// down on it, and whether that is level; met none, the face
/// its cast met. The shape is swept from its body's centre-of-mass frame, the one a cast takes
/// (`RShapeCast`), lifted its radius — its lowest point where its lower end's middle stands — and
/// down as far as its ground's cast reaches (`SOLE_CAST_RADII` of its radii, `standsOn`): its
/// lowest point down to three radii under where it stands, a radius past where that cast looks. On
/// a plane, the plane's; on a round piece — a pipe, a rail, a log, another body's limb —, where the
/// sole would touch it: a calf's 5 cm round end across a 3 cm rail, 1.8 cm behind its crown, rests
/// on it 13° off up where the rail's flank under its cast leans 37°. A cast (`sceneCasts`).
void restingSlope(const Rig &rig, const Leg &leg, Vec3 up) {
  const BodyLockInterfaceNoLock &locks = world().system->GetBodyLockInterfaceNoLock();
  BodyLockRead sole(locks, rig.ragdoll->GetBodyID(soleOf(leg)));
  BodyLockRead under(locks, leg.ground.body);
  if (!sole.Succeeded() || !under.Succeeded()) return;
  const Body &part = sole.GetBody(), &onto = under.GetBody();
  const RagdollPartState &state = rig.parts[soleOf(leg)];
  float radius = state.radius;
  RMat44 from = part.GetCenterOfMassTransform();
  RVec3 start = from.GetTranslation() + up * radius;
  from.SetTranslation(start);
  RShapeCast cast(part.GetShape(), Vec3::sOne(), from, up * (-SOLE_CAST_RADII * radius));
  ComesDownOn down(onto);
  ++sceneCasts;
  onto.GetTransformedShape().CastShape(cast, ShapeCastSettings(), start, down);
  if (!down.out.IsNearZero()) leg.ground.normal = down.out;
  leg.ground.level = isLevel(leg.ground.normal, up);
}

}  // namespace

void meetGround(const Rig &rig, const Leg &leg, const Met &ground, Vec3 up) {
  float &holds = rig.reflexes.soleHolds[legSide(rig.reflexes, leg)];
  // What it stood on, how well that held it, and its ends that stand on it still but this one's.
  const Met stood = leg.ground;
  const float stoodHeld = holds, stoodGrip = leg.grip;
  const uint8_t others = uint8_t(stood.ends & ~ground.ends);
  // The same piece of the same body met again: its grip as read — a friction changed is read anew
  // (`regrip`) —, its normal alone anew: on a face not level, the slope its sole rests on.
  bool same = onePiece(ground.body, ground.sub, stood.body, stood.sub) &&
              !ground.body.IsInvalid();
  leg.ground = ground;
  if (!ground.level) restingSlope(rig, leg, up);
  if (same) leanHeld(rig, leg, up);
  else readGrip(rig, leg, up);
  // A sole set on two faces holds by the better — the ground it presses and rides: what it stood
  // on, under another of its ends still, is kept where that holds it better (`holdsBetter`).
  if (others && !stood.body.IsInvalid() && holdsBetter(stoodHeld, stoodGrip, holds, leg.grip)) {
    leg.ground = stood;
    leg.ground.ends = others;
    leg.grip = stoodGrip;
    holds = stoodHeld;
  }
  // A floor that moves and ground that stays keep nothing of the other's found (`Leg::proved`), nor
  // does a floor that moves keep another's: what was found on it stood in its own frame.
  const Met &now = leg.ground;
  if (now.moves != stood.moves || (now.moves && now.body != stood.body))
    leg.provedEpoch[0] = leg.provedEpoch[1] = 0;
}

void regrip(Rig &rig, const std::vector<BodyID> *changed) {
  const BodyLockInterfaceNoLock &locks = world().system->GetBodyLockInterfaceNoLock();
  Vec3 up = upward();
  auto among = [&](BodyID id) { return std::find(changed->begin(), changed->end(), id) != changed->end(); };
  for (const Leg &leg : rig.reflexes.legs) {
    if (!gripping(leg)) continue;
    if (changed && !among(leg.ground.body) && !among(rig.ragdoll->GetBodyID(soleOf(leg)))) continue;
    // The ground's friction as it is now, on the piece the sole was found on.
    {
      BodyLockRead lock(locks, leg.ground.body);
      if (lock.Succeeded()) leg.ground.friction = frictionAt(lock.GetBody(), leg.ground.sub);
    }
    readGrip(rig, leg, up);
  }
}

void forgetGround(Reflexes &r) {
  r.tripped = r.rode = r.sliding = false;
  r.floorVelocity = r.floorFelt = Vec3::sZero();
  r.wary = 0;
  for (Leg &leg : r.legs) leg.slide = Vec3::sZero();
  // Nor does a landing rise on legs no balance holds.
  r.afoot = 0;
  r.landing.risen = -1;
}

void rideGround(Rig &rig, Vec3 up, float dt) {
  Reflexes &r = rig.reflexes;
  // What each planted sole bears, as its centre of mass stands between them: its floor counts as
  // much in the frame its balance is kept in — still ground as none.
  float share[2];
  loadShares(r, r.centre, up, share);
  Vec3 floor = Vec3::sZero();
  bool riding = false;
  // The floor read last — two soles on one read it once —: whether it was found and awake, its
  // motion, and the turn it makes over the step.
  BodyID read;
  bool found = false, awake = false;
  Vec3 linear = Vec3::sZero(), spin = Vec3::sZero(), centre = Vec3::sZero();
  Quat turn = Quat::sIdentity();
  for (int s = 0; s < 2; ++s) {
    Leg &leg = r.legs[s];
    if (!leg.planted) continue;
    // Its own slide over the ground, at the speed the last step left it.
    if (leg.slide != Vec3::sZero()) {
      leg.ankle += leg.slide * dt;
      leg.plantLow += leg.slide.Dot(up) * dt;
    }
    if (!leg.ground.moves) continue;
    if (leg.ground.body != read) {
      read = leg.ground.body;
      BodyLockRead lock(world().system->GetBodyLockInterfaceNoLock(), read);
      found = lock.Succeeded();
      awake = found && lock.GetBody().IsActive();
      if (awake) {
        const Body &body = lock.GetBody();
        linear = body.GetLinearVelocity();
        spin = body.GetAngularVelocity();
        centre = Vec3(body.GetCenterOfMassPosition());
        float rate = spin.Length();
        turn = rate > 0 ? Quat::sRotation(spin / rate, rate * dt) : Quat::sIdentity();
      }
    }
    // A floor asleep stands still, and what was found under its sole there stands (`standsOn`);
    // one gone is looked for anew.
    leg.floorStill = found && !awake;
    if (!awake) continue;
    // The floor's velocity under its ankle, its point's (`Body::GetPointVelocity`); its plant goes
    // where the floor carries that point over the step — on a floor that turns, round its centre,
    // never out along the tangent.
    Vec3 velocity = linear + spin.Cross(leg.ankle - centre);
    if (turn == Quat::sIdentity()) {
      leg.ankle += velocity * dt;
      leg.plantLow += velocity.Dot(up) * dt;
    } else {
      Vec3 moved = centre + linear * dt + turn * (leg.ankle - centre) - leg.ankle;
      leg.ankle += moved;
      leg.plantLow += moved.Dot(up);
      // Turned with the floor, its foot and the ground under it — not looked for anew while the
      // sole stays where it stands on the floor (`standsOn`) —, and the lean its grip holds there.
      leg.footTurn = (turn * leg.footTurn).Normalized();
      leg.ground.normal = (turn * leg.ground.normal).Normalized();
      leg.ground.level = isLevel(leg.ground.normal, up);
      leanHeld(rig, leg, up);
    }
    floor += velocity * share[s];
    riding = true;
  }
  // Off any floor that moves, the frame is the world's again: it was so with none ridden.
  if (!riding) {
    if (r.rode) {
      r.rode = false;
      r.floorVelocity = r.floorFelt = Vec3::sZero();
    }
    return;
  }
  Vec3 was = r.floorVelocity;
  bool rode = r.rode;
  r.floorVelocity = floor;
  r.rode = true;
  // The step on its way rides with it: from where it left to where it lands, on the floor.
  if (r.swing >= 0) {
    Vec3 moved = r.floorVelocity * dt;
    r.swingFrom += moved;
    r.swingTo += moved;
  }
  // Its acceleration step to step, felt at once through the soles it stands on: what leans the
  // balance into it (a/ω²) comes as the floor sets off — felt a reaction behind, on a deck setting
  // off at 1.08 m/s² it stood 0.12 m/s behind its deck 0.2 s on and stepped back on it, again and
  // again till it fell —; a floor stepped onto is its frame from then on.
  r.floorFelt = rode ? flat(r.floorVelocity - was, up) / dt : Vec3::sZero();
}

Vec3 gripGround(Rig &rig, Vec3 accel, Vec3 pressure, const Pendulum &at, float dt) {
  Reflexes &r = rig.reflexes;
  // The ground's force on the body, per kilogram: its weight held up and its push (`force`); as its
  // soles feel it (`asked`), that weight whole and its push as far as it is felt (`slip.felt`; none
  // as made: then no push slips a sole its weight alone does not). A gripping sole slips where both
  // lean off its ground's normal past its grip, and slides by its share of the whole force: where
  // the whole force leans within its grip — a body leaning down a slope too steep for its weight
  // alone, into a push up it —, its friction holds the sole where it stands; where it slips, its
  // friction gives less than the whole force asks along the ground, and the sole goes the way its
  // leg pushes it (`slideSole`).
  Vec3 weight = at.up * at.pull, force = weight + accel;
  Vec3 asked = weight + accel * rig.tuned[TUNE_SLIP_FELT];
  bool slip[2] = {};
  for (int s = 0; s < 2; ++s)
    slip[s] = gripping(r.legs[s]) && slips(r.legs[s], asked) && slips(r.legs[s], force);
  // Soles that hold, none sliding, leave the push as it is, to the bit; it calms over `slip.calm`.
  if (!r.sliding && !slip[0] && !slip[1]) {
    calm(rig, false, dt);
    return accel;
  }
  float share[2];
  loadShares(r, pressure, at.up, share);
  Vec3 given = accel;
  bool slid = false;
  for (int s = 0; s < 2; ++s) {
    Leg &leg = r.legs[s];
    if (!gripping(leg)) continue;
    // A sole that bears nothing is held by its leg, not the ground: it stops.
    if (share[s] <= 0) {
      leg.slide = Vec3::sZero();
      continue;
    }
    if (slip[s] || leg.slide != Vec3::sZero()) given += flat(slideSole(rig, leg, force * share[s], r.loaded, dt), at.up);
    slid = slid || leg.slide != Vec3::sZero();
  }
  r.sliding = slid;
  if (slid) r.afoot |= AFOOT_RIDES;
  calm(rig, slid, dt);
  return given;
}

namespace {

/// Whether `leg` stands planted on what gives under it (`Met::gives`): what its sole presses.
bool pressing(const Leg &leg) { return leg.planted && leg.ground.gives; }

/// Presses what `rig`'s planted soles stand on and gives (`pressing`) with the opposite of what
/// `push` gave its parts (`PushOff::back`): on each, the share its sole bears as `pressure` stands
/// between them, where that sole stands on it.
void pressFloors(const Rig &rig, const PushOff &push, Vec3 pressure, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  if (!pressing(r.legs[0]) && !pressing(r.legs[1])) return;
  float share[2];
  loadShares(r, pressure, up, share);
  for (int s = 0; s < 2; ++s) {
    const Leg &leg = r.legs[s];
    if (pressing(leg) && share[s] > 0) push.back(leg.ground, leg.ankle + up * (leg.plantLow - leg.ankle.Dot(up)), share[s]);
  }
}

/// The share of a push `asked` that a budget `most` leaves on top of what was `given` already at
/// the same step (each m/s²): all of it while the two together stay within it; none once what was
/// given reaches it; else as far as the two together reach it, along the way asked.
float roomFor(Vec3 given, Vec3 asked, float most) {
  if ((given + asked).LengthSq() <= most * most) return 1;
  float left = most * most - given.LengthSq(), length = asked.LengthSq(), along = given.Dot(asked);
  if (left <= 0 || length <= 0) return 0;
  return (std::sqrt(along * along + length * left) - along) / length;
}

}  // namespace

PushOff::PushOff(const Rig &rig) : rig(rig), bodies(world().system->GetBodyInterfaceNoLock()), step(world().fixedStep) {}

void PushOff::give(int i, Vec3 accel, Vec3 spin) {
  const RagdollPartState &part = rig.parts[size_t(i)];
  if (part.driveKinematic || part.torn) return;
  BodyID id = rig.ragdoll->GetBodyID(i);
  bool turns = spin != Vec3::sZero(), still = (accel * step).IsNearZero() && (!turns || (spin * step).IsNearZero());
  // Asleep, a push that moves it wakes it; awake, Jolt sleeps it by how far the push moves it, as
  // any body: woken again, its sleep's clock went back at each step — a body balanced still on its
  // feet, its stance pushing it a hair each step, never slept.
  EActivation wakes = still || bodies.IsActive(id) ? EActivation::DontActivate : EActivation::Activate;
  Vec3 pushed = accel * part.mass;
  force += pushed;
  if (!turns) return bodies.AddForce(id, pushed, wakes);
  // Its turn's: its turning inertia in the world times it, I = R·diag(I₀)·Rᵀ, R its principal axes
  // as it stands now.
  Vec3 torque = Vec3::sZero();
  {
    BodyLockRead lock(world().system->GetBodyLockInterfaceNoLock(), id);
    if (lock.Succeeded()) {
      const Body &body = lock.GetBody();
      const MotionProperties &motion = *body.GetMotionProperties();
      Quat axes = body.GetRotation() * motion.GetInertiaRotation();
      Vec3 own = axes.Conjugated() * spin, inverse = motion.GetInverseInertiaDiagonal();
      for (int k = 0; k < 3; ++k) own.SetComponent(k, inverse[k] > 0 ? own[k] / inverse[k] : 0.0f);
      torque = axes * own;
    }
  }
  bodies.AddForceAndTorque(id, pushed, torque, wakes);
}

void PushOff::back(const Met &against, Vec3 at, float share) const {
  if (against.gives) bodies.AddForce(against.body, force * -share, RVec3(at), EActivation::DontActivate);
}

void pushOffGround(Rig &rig, Vec3 accel, Vec3 pressure, Vec3 up, float pull, Pusher by) {
  Reflexes &r = rig.reflexes;
  const Acts &a = r.acts;
  bool planted[2] = {r.legs[0].planted, r.legs[1].planted};
  if (!planted[0] && !planted[1]) return;
  // Every part it moves moves as one, its planted soles where they stand: what the push gives the
  // loaded centre goes to the mass that moves.
  float fixed = 0;
  for (int s = 0; s < 2; ++s)
    if (planted[s]) fixed += rig.parts[size_t(soleOf(r.legs[s]))].mass;
  float moving = std::max(r.mass - fixed, 1e-3f);
  // One budget a step, the stance's first: with what its legs pushed its loaded centre by already
  // at this step, no harder than they push together — as strong as its weaker planted leg, what it
  // carries shared; its holds carry its weight —; an act's on top no further than its soles' grip
  // holds, whatever it feels of it: the stance's own was met by them already (`gripGround`).
  float most = legsMost(rig, std::min(planted[0] ? a.leg[0] : 1.0f, planted[1] ? a.leg[1] : 1.0f));
  // What its legs pushed already at this step, per kilogram of the loaded centre.
  Vec3 given = r.pushed * (moving / std::max(r.loaded, 1e-3f));
  // An act's push across the ground, with what was pushed across already, goes no further than its
  // soles' grip holds — the lean they hold of what presses them down: its weight, and what that
  // push lifts —; up off the ground its legs alone bound it, the ground taking whatever pushes
  // into it: held to the grip of its weight alone, a hop's push straight up would be some μ·g.
  if (by == Pusher::Act) {
    Vec3 rise = up * std::max(accel.Dot(up), 0.0f), across = accel - rise;
    accel = rise + across * roomFor(flat(given, up), across, r.holds * (pull + rise.Length()));
  }
  accel *= roomFor(given, accel, most);
  // A force on each part it moves by its mass (`PushOff`), which their holds damp as a speed over
  // the step (`Reflexes::pushed`, `holdBody`).
  Vec3 each = accel * (r.loaded / moving);
  PushOff push(rig);
  for (size_t i = 0; i < rig.parts.size(); ++i)
    if (!fixedPart(rig, int(i))) push.give(int(i), each);
  r.pushed += each;
  // On what stays still, the ground takes it: nothing to press. What gives under its soles bears
  // the stance's weight too, which its holds carry.
  if (!(r.afoot & AFOOT_RIDES)) return;
  if (by == Pusher::Stance) push.force += up * (pull * r.loaded);
  pressFloors(rig, push, pressure, up);
}

Vec3 waryLanding(const Rig &rig, Vec3 to, const Pendulum &at) {
  const Reflexes &r = rig.reflexes;
  // The ground it steps onto is as slippery as the least grip it stands with (-1: none).
  float grip = -1;
  for (const Leg &leg : r.legs)
    if (gripping(leg)) grip = grip < 0 ? leg.grip : std::min(grip, leg.grip);
  if (grip < 0) return to;
  // A leg leaning off the centre of mass further than its grip holds slides out: μ·h across, h
  // that centre's height over the feet, g/ω².
  Vec3 off = flat(to - at.centre, at.up);
  float far = off.Length(), most = grip * at.pull / Square(at.omega);
  return far <= most ? to : to - off * ((1 - most / far) * r.wary);
}

Quat fitFoot(const Rig &rig, const Leg &leg, Vec3 up) {
  const RagdollPartState &foot = rig.parts[leg.foot], &calf = rig.parts[leg.calf];
  // Its own up as the animation holds the foot upright, where it was planted — as the animation
  // turned it, or as it came down —, turned onto the ground's normal, `slip.slope` of the way: the
  // turn it lies at is the animation's, tilted, whatever it came down at.
  Vec3 held = leg.footTurn * (foot.atTurn.Conjugated() * up), normal = leg.ground.normal;
  if (float share = rig.tuned[TUNE_SLIP_SLOPE]; share < 1) normal = (held + (normal - held) * share).NormalizedOr(held);
  Quat laid = (Quat::sFromTo(held, normal) * leg.footTurn).Normalized();
  // No further than its ankle turns: within its joint's own limits on its calf as the stance last
  // aimed it — as the animation holds it, on the first step aimed.
  Quat shin = rig.reflexes.aimedLast ? calf.aimBeforeTurn : calf.atTurn;
  const SwingTwistConstraintPart &limits = rig.footLimits[legSide(rig.reflexes, leg)];
  return (shin * withinLimits(foot, limits, (shin.Conjugated() * laid).Normalized())).Normalized();
}

void catchSwing(Rig &rig, Leg &leg, const Pendulum &at) {
  Reflexes &r = rig.reflexes;
  // How far its ankle stands behind where its step aimed it at the last step along the step, times
  // the step's length — `trip.felt` of it felt; none as made: what stands in its way stops its foot
  // unfelt —; and whether its ankle still goes on along it — the end its leg carries, as `setDown`
  // reads it: one that lags as it goes is not held back, and is felt for with no cast. Read by its
  // sole's middle — which goes on as a foot turns, its toes riding up what stops them —, a foot
  // whose toes met a lip's face some 3 cm before them was felt 0.27 s into its step, the lip
  // pushing its ankle back from its first frames at up to 0.6 m/s: its hold pressing it into the
  // lip all that while, the lip's push reached the whole body through its leg — 35 N·s along the
  // shove turned to 12 the other way —, and the body that should pitch over the foot caught stood.
  float felt = rig.tuned[TUNE_TRIP_FELT];
  if (felt <= 0) return;
  Vec3 up = at.up, span = flat(r.swingTo - r.swingFrom, up), ankle = ankleNow(rig, leg);
  Vec3 going = speedAt(rig.parts[leg.calf], ankle);
  float behind = flat(leg.ankle - ankle, up).Dot(span) * felt, lag = rig.tuned[TUNE_TRIP_LAG];
  if (behind <= 0 || behind * behind <= lag * lag * span.LengthSq() || going.Dot(span) > 0) return;
  // Felt for once a swing: what holds it back stands in the scene, in its way along the path its
  // step aims it on — which climbs what it steps onto —, from its ankle to its aim's toes: its own
  // other leg is none, nor a slope or a kerb it steps onto.
  r.felt = true;
  Vec3 tip = leg.ankle + soleTip(rig, leg, r.swingFrom, r.swingTo, up);
  if (castScene(rig, ankle, tip - ankle) < 0) return;
  // Caught: its foot comes down from where it was stopped to the ground under it, at once, and
  // the next step answers it. Its aims start where it stands: drawn back in one step to where it
  // is, its holds would kick it back.
  bool found;
  r.swingFrom = ankle;
  r.swingTo = onGround(rig, leg, flat(ankle, up) + up * (ankleClip(rig, leg).Dot(up) + r.level), up, found);
  r.swingTime = 0;
  r.swingSpan = rig.tuned[TUNE_TRIP_LOWER];
  r.swingKind = Swing::Lowered;
  r.swingLift = 0;
  r.tripped = true;
  leg.anchored = true;
}

void poseWary(Rig &rig) {
  spreadArms(rig, rig.tuned[TUNE_SLIP_ARMS], rig.reflexes.wary, Pose::Aimed, upward());
  // Its arms come down as it calms: it does not sleep with them out.
  stayAwake(rig);
}

void sweepSole(Rig &rig, int struck, Vec3 impulse) {
  float sweep = rig.tuned[TUNE_SLIP_SWEEP];
  Reflexes &r = rig.reflexes;
  const RagdollPartState &part = rig.parts[struck];
  if (sweep <= 0 || impulse.IsNearZero() || part.leg < 0 || r.phase != Phase::Standing) return;
  Leg &leg = r.legs[part.leg];
  if (struck == leg.thigh || !gripping(leg)) return;
  // What its sole bears, as its centre of mass stands between its planted ankles: one that bears
  // nothing is its leg's, and stays.
  Vec3 up = upward();
  float share[2], dt = world().fixedStep;
  loadShares(r, r.centre, up, share);
  if (share[part.leg] <= 0) return;
  // The ground's force that would hold the sole over the step the blow lands in, per kilogram of
  // the body it holds up, as the ground's law reads it (`gripGround`): its share of the body's
  // weight, and the blow's swept share taken back — past its friction cone (`coneOf`), the sole
  // slides as a slipping one does (`slideSole`), its leg's mass thrown, its friction against it.
  float loaded = std::max(r.loaded, 1e-3f);
  Vec3 force = up * (pullOn(rig) * share[part.leg]) - impulse * (sweep / (dt * loaded));
  if (leg.slide == Vec3::sZero() && !slips(leg, force)) return;
  // What the body misses of the ground is read by the stance's next step (`gripGround`), the sole
  // sliding then.
  (void)slideSole(rig, leg, force, loaded, dt);
  if (leg.slide == Vec3::sZero()) return;
  r.sliding = true;
  r.afoot |= AFOOT_RIDES;
}

}  // namespace trillion
