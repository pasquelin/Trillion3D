// The acts of a ragdoll on its feet (`ragdollActs.h`, law 10): standing on one leg, hopping,
// walking with a broken gait, balancing on a beam — each through the balance's own stance and
// steps (`ragdollBalance.cpp`, `ragdollStep.cpp`), by what it asks of its feet (`FeetAsk`), its
// crouch and its arms, reading what the balance read at its last step. Word layouts:
// `packages/sdk-core/src/physics/ragdoll/ragdollLayout.ts`.
#include "ragdollArms.h"
#include "ragdollStep.h"

#include <Jolt/Physics/Body/BodyInterface.h>

#include <limits>

using namespace JPH;

namespace trillion {

namespace {

/// A hop's stages (`stageOf`; `Act::kept`'s z the speed up it took off at):
/// gathering — on one leg, its other up first —, crouching; in the air; landed; pushing off from
/// its crouch.
enum Stage : int { GATHER, AIR, LANDED, PUSH };

/// The middle of `poly`'s corners.
Vec3 middleOf(const Polygon &poly) {
  Vec3 sum = Vec3::sZero();
  for (int i = 0; i < poly.n; ++i) sum += poly.at[i];
  return sum / float(poly.n);
}

/// The leg whose ankle stands nearer `rig`'s centre of mass across `up`: the one its weight is over.
int nearerLeg(const Rig &rig, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  float left = flat(ankleNow(rig, r.legs[0]) - r.centre, up).LengthSq();
  return flat(ankleNow(rig, r.legs[1]) - r.centre, up).LengthSq() < left ? 1 : 0;
}

/// Stands `rig` on leg `s` by `w`, asked while `on`: the other leg, planted, leaves the ground once
/// the capture point — the balance's own (`Reflexes::capture`), read by it at the step before
/// (`fresh`: not at an act's first step) — stands over the support of the sole it stands on, as
/// the balance reads it (`footprint`, into `sole`) — no further out of it than `oneLeg.within` of
/// that support's rounding: its weight is over it —, the foot it stands on planted and no step on
/// its way; up, it is held `oneLeg.hip` and `oneLeg.knee` by `w` and kept off the ground while
/// asked — let go of, it comes down as `w` ebbs and stands where it touches; stepped down to catch
/// a shove, it is lifted again once the weight is back over the other. Whether the other leg is off
/// the ground.
bool standOnOne(Rig &rig, int s, bool on, bool fresh, float w, Vec3 up, Polygon &sole) {
  Reflexes &r = rig.reflexes;
  FeetAsk &feet = r.acts.feet;
  const Leg &stood = r.legs[s];
  Leg &other = r.legs[1 - s];
  footprint(rig, stood, stood.on, up, sole, true);
  hullOf(sole, up);
  if (other.planted) {
    Vec3 nearest;
    bool over = fresh && outside(sole, flat(r.centre, up) + r.capture, up, nearest) <= rig.tuned[TUNE_ONE_LEG_WITHIN] * sole.pad;
    // A sole what it stands in holds (`FeetAsk::stuck`, mud) is not lifted out of it.
    if (!on || !over || !stood.planted || r.swing >= 0 || feet.stuck[1 - s]) return false;
    letGo(other, ankleNow(rig, other), r.own);
  }
  feet.lifts[1 - s] = feet.lifts[1 - s] || on;
  feet.thighUp[1 - s] = std::max(feet.thighUp[1 - s], rig.tuned[TUNE_ONE_LEG_HIP] * w);
  feet.kneeUp[1 - s] = std::max(feet.kneeUp[1 - s], rig.tuned[TUNE_ONE_LEG_KNEE] * w);
  return true;
}

/// Stands `rig` on leg `s` (`standOnOne`), its weight brought over that sole — wholly once the
/// other is off the ground. Whether it is.
bool overOne(Rig &rig, int s, bool on, bool fresh, float w, Vec3 up) {
  Polygon sole;
  bool lifted = standOnOne(rig, s, on, fresh, w, up, sole);
  if (sole.n > 0) bringOver(rig.reflexes.acts.feet, middleOf(sole), lifted ? 1.0f : w);
  return lifted;
}

/// A hop's push off its legs from a crouch `depth` deep, under a pull of `pull`: the speed up its
/// legs give it as they straighten — u = √(2·g·h) for `hop.height` h, no higher than a drop its
/// legs take (`fall.land`; the balance waits out an asked hop's whole flight), no faster than their
/// strongest push gives over that crouch, u² ≤ 2·a·depth (`legsPush`: a weaker body hops lower) —,
/// and the time they take to straighten at a constant push from rest that reaches it, 2·depth / u.
struct Leap {
  float rise, push;
};
Leap leapOf(const Rig &rig, float depth, float pull) {
  float high = std::max(std::min(rig.tuned[TUNE_HOP_HEIGHT], rig.tuned[TUNE_FALL_LAND]), 0.0f);
  float asked = 2 * pull * high, most = 2 * legsPush(rig, pull) * depth;
  float rise = std::sqrt(std::max(std::min(asked, most), 0.0f));
  return {rise, rise > 0 ? 2 * depth / rise : 0.0f};
}

/// Gathering for a hop, `since` seconds in: crouched `hop.depth` by `w` over `hop.crouch`, then
/// held there till it is crouched — its centre come down to rest in its crouch, what it still comes
/// down at against its floor no more than one step `dt` of its push takes away (`leapOf`) —: its
/// push begins from rest at the depth it reckons with, and the speed its legs give over that depth
/// is all its own. Its weight brings it down no faster than a fall (`roomUnder`) and its holds lag
/// their aims: pushing as its aim came to rest, a body still came down at 0.72 m/s on Earth — its
/// push stopped that first, and it left at 1.77 m/s of the 2.1 its legs give —, and on the Moon
/// its pelvis was down 3.3 cm of the 8.6 asked: it left at 0.62 m/s of 0.94. Whether it is
/// crouched.
bool crouched(Rig &rig, float since, float w, Vec3 up, float dt) {
  Reflexes &r = rig.reflexes;
  float crouch = rig.tuned[TUNE_HOP_CROUCH], depth = rig.tuned[TUNE_HOP_DEPTH] * w;
  r.crouch += depth * smooth(since / crouch);
  Leap leap = leapOf(rig, depth, pullOn(rig));
  float step = depth > 0 ? Square(leap.rise) / (2 * depth) * dt : 0.0f;
  return since >= crouch && (leap.rise <= 0 || (r.floorVelocity - r.ownVelocity).Dot(up) <= step);
}

/// Whether part `p` moves with the body as its own: neither moved kinematic nor torn off.
bool ownPart(const RagdollPartState &p) { return !p.torn && !p.driveKinematic; }

/// The angular momentum of `rig`'s own parts (`ownPart`) about its centre of mass as they move at
/// this step (`measureParts`) — each one's centre's about it and its own turn's, its turning
/// inertia the world's —, and in `inertia` theirs about that centre, kg·m².
Vec3 turningOf(const Rig &rig, Mat44 &inertia) {
  const Reflexes &r = rig.reflexes;
  const BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  Vec3 turning = Vec3::sZero();
  inertia = Mat44::sZero();
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    const RagdollPartState &part = rig.parts[i];
    Mat44 own;
    if (!ownPart(part) || !own.SetInversed3x3(bodies.GetInverseInertia(rig.ragdoll->GetBodyID(int(i))))) continue;
    Vec3 at = part.nowCentre - r.own;
    turning += at.Cross(part.speed - r.ownVelocity) * part.mass + own.Multiply3x3(part.spin);
    inertia += own + (Mat44::sScale(at.LengthSq()) - Mat44::sOuterProduct(at, at)) * part.mass;
  }
  return turning;
}

/// How far from `rig`'s centre of mass, along `way` across `up`, the ground's force may pass
/// through the soles of the legs `hops`: as far as they reach that way past it, their rounding with
/// them (`footprint`) — none where they stand all behind it.
float reachOf(Rig &rig, const bool hops[2], Vec3 way, Vec3 up) {
  Polygon soles;
  for (int k = 0; k < 2; ++k)
    if (hops[k]) footprint(rig, rig.reflexes.legs[k], 3u, up, soles, false);
  Vec3 centre = flat(rig.reflexes.own, up);
  float most = -std::numeric_limits<float>::infinity();
  for (int i = 0; i < soles.n; ++i) most = std::max(most, (soles.at[i] - centre).Dot(way));
  return std::max(most + soles.pad, 0.0f);
}

/// IT LEAVES THROUGH ITS CENTRE (law 10): its legs push it straight off the ground through its
/// centre of mass, and the ground's force on its soles turns it about that centre no more than it
/// passes off it. What it turns about its centre across `up` as it leaves — what its holds gave it
/// while its soles bore it, which on its feet nothing takes back (`takeBack`): its knees going back
/// as they straighten under a trunk held upright, the pose's centre held over its feet, fastest as
/// it leaves — is taken back from its whole body as one rigid turn about that centre, as far as its
/// push of `impulse` N·s up through the soles of the legs `hops` turns it, passing as far ahead of
/// that centre or behind it as they reach (`reachOf`). Off the ground its holds turn it no more
/// (`takeBack`), its legs held under its centre (`inAir`): its soles come down under it. Left it,
/// a hop in place at 1.13 m/s left the ground its pelvis turning forward at 0.9 rad/s, at 1.2 on
/// Earth's high hop, as fast with the ground's grip or without: its soles came down 0.35 to
/// 0.52 m behind its centre, and its knees gave way.
void leaveThrough(Rig &rig, const bool hops[2], float impulse, Vec3 up) {
  Reflexes &r = rig.reflexes;
  Mat44 inertia, inverse;
  Vec3 back = -flat(turningOf(rig, inertia), up);
  // Passing `far` from its centre across up, a push of `impulse` up turns it by `far · impulse`.
  float far = back.Length() / std::max(impulse, 1e-6f);
  if (far <= 0 || !inverse.SetInversed3x3(inertia)) return;
  float reach = reachOf(rig, hops, up.Cross(back).Normalized(), up);
  Vec3 turn = inverse.Multiply3x3(back * std::min(1.0f, reach / far));
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    RagdollPartState &part = rig.parts[i];
    if (!ownPart(part)) continue;
    Vec3 by = turn.Cross(part.nowCentre - r.own);
    bodies.AddLinearAndAngularVelocity(rig.ragdoll->GetBodyID(int(i)), by, turn);
    part.speed += by;
    part.spin += turn;
  }
}

/// Pushing off for a hop off its legs `hops`, `pushed` seconds after it was crouched (`crouched`):
/// its legs straightened against the ground at a constant push from rest over the `leapOf` time —
/// that push its legs' off the ground (`pushOffGround`), its stance's crouch let go of as fast —,
/// its reference brought ahead along its way as far as its pace over `hop.reach` asks (law 1: its
/// capture point that pace over ω ahead) —; straight, asked still, every leg it hops on planted and
/// no step on its way, its soles let go of: it leaves the ground at whatever speed its legs gave
/// it, kept (`Act::kept`'s z), through its centre (`leaveThrough`). Whether it took off.
bool pushOff(Rig &rig, Act &act, const bool hops[2], float pushed, float w, Vec3 up) {
  Reflexes &r = rig.reflexes;
  float depth = rig.tuned[TUNE_HOP_DEPTH] * w, pull = pullOn(rig);
  Leap leap = leapOf(rig, depth, pull);
  if (pushed < leap.push) {
    r.crouch += depth * (1 - Square(pushed / leap.push));
    // Its legs push off the ground (law 14) at the constant push that gives that speed over that
    // crouch, u² / 2·depth, past its weight its holds carry: its holds alone, a 3 Hz spring lagging
    // an 0.09 s push, took it off at some 1.2 m/s where 2.1 were asked.
    pushOffGround(rig, up * (Square(leap.rise) / (2 * depth)), r.centre, up, pull);
    // Its flight, 2u / g, carries it `hop.reach` along its way at that pace.
    float pace = rig.tuned[TUNE_HOP_REACH] * pull / (2 * leap.rise);
    if (Vec3 way = wayOf(rig, act, r.own, up); pace > 0 && !way.IsNearZero())
      bringOver(r.acts.feet, flat(r.centre, up) + way * leadFor(rig, pace, up), w);
    return false;
  }
  // Off legs that stand planted, none of them held by what it stands in (`FeetAsk::stuck`, mud).
  const bool *stuck = r.acts.feet.stuck;
  bool planted = (!hops[0] || (r.legs[0].planted && !stuck[0])) && (!hops[1] || (r.legs[1].planted && !stuck[1]));
  if (!(act.flags & ACT_FLAG_ON) || !planted || r.swing >= 0 || leap.rise <= 0) return false;
  for (int k = 0; k < 2; ++k)
    if (hops[k]) letGo(r.legs[k], ankleNow(rig, r.legs[k]), r.own);
  act.kept.SetZ(std::max(0.0f, r.ownVelocity.Dot(up)));
  leaveThrough(rig, hops, r.mass * (act.kept.GetZ() + pull * leap.push), up);
  return true;
}

/// In the air off its legs `hops`, `since` seconds after it took off at `rise` m/s up — a flight of
/// 2·rise / g, which the balance waits out as any flight it left the ground for —: each leg kept off
/// the ground for the first half of it, as it rises, and at the place under the body it left the
/// ground from — on one foot, under its weight —, drawn up `hop.tuck` by `w` at the flight's top,
/// its knee folding, and let down again to land ahead where its capture point stands, the
/// balance's own (`Reflexes::capture`): it comes down where that point does. Whether a leg it hops
/// on has come down.
bool inAir(Rig &rig, const bool hops[2], float since, float rise, float w, Vec3 up) {
  Reflexes &r = rig.reflexes;
  FeetAsk &feet = r.acts.feet;
  if ((hops[0] && r.legs[0].planted) || (hops[1] && r.legs[1].planted)) return true;
  float flight = 2 * rise / std::max(pullOn(rig), 1e-3f), s = flight > 0 ? std::min(since / flight, 1.0f) : 1.0f;
  Vec3 draw = up * (rig.tuned[TUNE_HOP_TUCK] * w * std::sin(JPH_PI * s)) + r.capture * smooth(s);
  for (int k = 0; k < 2; ++k) {
    if (!hops[k]) continue;
    feet.lifts[k] = feet.lifts[k] || s < 0.5f;
    feet.keep[k] = true;
    feet.draw[k] += draw;
  }
  return false;
}

/// HOP: on both legs, or on the one `act` names — the other held up as on one leg throughout —,
/// again and again while it is asked, stage after stage (`Stage`) at steps of `dt`; landed, its
/// knees give as a landing on its feet's do (`Landing`, `landingCrouch`: braked at its legs'
/// strongest push from the speed it came down at, then rising over `roll.rise`), and it gathers
/// again once risen.
void hop(Rig &rig, Act &act, float w, Vec3 up, float dt) {
  bool on = (act.flags & ACT_FLAG_ON) != 0;
  int named = namedSide(act);
  bool hops[2] = {named != 1, named != 0};
  bool ready = named < 0 || overOne(rig, named, on, act.time > 0, w, up);
  float since = sinceStage(act), rise = act.kept.GetZ();
  switch (Stage(stageOf(act))) {
    case GATHER:
      if (!ready) toStage(act, GATHER);
      else if (crouched(rig, since, w, up, dt)) toStage(act, PUSH);
      break;
    case PUSH:
      if (!ready) toStage(act, GATHER);
      else if (pushOff(rig, act, hops, since, w, up)) {
        toStage(act, AIR);
        inAir(rig, hops, 0, act.kept.GetZ(), w, up);
      }
      break;
    case AIR:
      if (!inAir(rig, hops, since, rise, w, up)) break;
      toStage(act, LANDED);
      // Down at the speed it comes down at: what its legs take as a landing's.
      beginLanding(rig.reflexes, std::max(0.0f, -rig.reflexes.velocity.Dot(up)), 0);
      break;
    case LANDED:
      if (rig.reflexes.landing.risen < 0 && on) toStage(act, GATHER);
      break;
  }
}

/// STAGGER WALK along `act`'s way (`ragdollActs.h` law 10), its gait its tuning's (`gait`).
void staggerWalk(Rig &rig, const Act &act, float w, Vec3 up) {
  Reflexes &r = rig.reflexes;
  Acts &a = r.acts;
  FeetAsk &feet = a.feet;
  Vec3 way = wayOf(rig, act, r.own, up), across = way.Cross(up), point;
  float lead = rig.tuned[TUNE_GAIT_LEAD], irregular = rig.tuned[TUNE_GAIT_IRREGULAR];
  // To a point, it is led no farther than the point: there it stands.
  if (pointed(act) && pointOf(act, point)) lead = std::min(lead, flat(point - r.own, up).Length());
  // It limps on the weaker leg, by what the other acts leave of its strength against the other's.
  int spared = a.leg[0] < a.leg[1] ? 0 : a.leg[1] < a.leg[0] ? 1 : -1;
  float limp = spared >= 0 ? a.leg[1 - spared] - a.leg[spared] : 0.0f;
  // Each step its own, the step's count drawing it.
  uint32_t n = uint32_t(r.steps);
  auto vary = [&](uint32_t salt) { return 1 + irregular * (2 * chance(rig.id * 7907u + n * 2u + salt) - 1); };
  bool onSpared = spared >= 0 && r.swing == 1 - spared;
  float wander = ownWay(rig, act, up, rig.tuned[TUNE_SWAY_PERIOD]).Dot(across);
  Vec3 led = way * (lead * vary(0) * (onSpared ? 1 + limp : 1.0f));
  walk(rig, led + across * (rig.tuned[TUNE_GAIT_SWAY] * wander), w, up);
  // The other leg's step is shorter by `gait.limp` of what the weaker one lacks.
  float swing = rig.tuned[TUNE_GAIT_SWING] * vary(1), shorter = rig.tuned[TUNE_GAIT_LIMP];
  for (int k = 0; k < 2; ++k) feet.stepTime[k] *= 1 + (swing * (k == 1 - spared ? 1 - shorter * limp : 1.0f) - 1) * w;
  feet.stepLift *= 1 + (rig.tuned[TUNE_GAIT_LIFT] - 1) * w;
  feet.place *= 1 + (rig.tuned[TUNE_GAIT_BASE] - 1) * w;
  a.slow *= 1 + (rig.tuned[TUNE_GAIT_SLOW] - 1) * w;
  r.fold += rig.tuned[TUNE_GAIT_BOW] * w;
}

/// How far `leg`'s ankle stands from the line through `line` along `front`, across `up`: planted,
/// where it was; else where it is.
float offLine(const Rig &rig, const Leg &leg, Vec3 line, Vec3 front, Vec3 up) {
  Vec3 ankle = leg.planted ? leg.ankle : ankleNow(rig, leg);
  return std::abs(flat(ankle - line, up).Dot(front.Cross(up)));
}

/// BEAM: its steps landing in line by `w`, its support what stands under its soles' rims; its feet
/// brought onto the line along its front through where its ankles' middle stood as it first stood
/// asked (`Act::kept`), one after the other: it stands on the foot nearer the line — on one foot,
/// that one —, its weight over it, lifts the other and leads its capture point onto the line, heel
/// to toe ahead of the foot it stands on: the foot in the air steps there. In line — both soles on
/// the line, within the wider one's rounding —, it stands so.
void beam(Rig &rig, const Act &act, float w, Vec3 up) {
  Reflexes &r = rig.reflexes;
  FeetAsk &feet = r.acts.feet;
  feet.narrow = true;
  feet.place *= 1 - w;
  if (!(act.flags & ACT_FLAG_ON)) return;
  const Leg *legs = r.legs;
  Vec3 line = act.kept, front = frontOf(rig, up);
  float off[2] = {offLine(rig, legs[0], line, front, up), offLine(rig, legs[1], line, front, up)};
  float within = std::max(rig.parts[soleOf(legs[0])].radius, rig.parts[soleOf(legs[1])].radius);
  bool both = legs[0].planted && legs[1].planted;
  if ((both && off[0] <= within && off[1] <= within) || (!legs[0].planted && !legs[1].planted)) return;
  int s = both ? (off[1] < off[0] ? 1 : 0) : (legs[1].planted ? 1 : 0);
  Polygon sole;
  if (!standOnOne(rig, s, true, act.time > 0, w, up, sole)) {
    if (sole.n > 0) bringOver(feet, middleOf(sole), w);
    return;
  }
  const Leg &stood = legs[s], &other = legs[1 - s];
  Vec3 onLine = line + front * flat(stood.ankle - line, up).Dot(front);
  bringOver(feet, onLine + front * (soleReach(rig, stood, front, up) + soleReach(rig, other, -front, up)), 1);
}

/// What act `kind` — one leg, a hop, a walk, a beam — asks of this step of `dt`, at `w`, standing.
void askStand(Rig &rig, uint32_t kind, Act &act, float w, Vec3 up, float dt) {
  const Reflexes &r = rig.reflexes;
  // What it starts from as it first stands asked: the leg its weight is over; a beam's line, under
  // the middle of its ankles; a hop's gathering.
  if (act.time == 0) {
    Vec3 middle = flat(ankleNow(rig, r.legs[0]) + ankleNow(rig, r.legs[1]), up) * 0.5f;
    act.kept = kind == ACT_ONE_LEG ? Vec3(float(nearerLeg(rig, up)), 0, 0) : kind == ACT_BEAM ? middle : Vec3::sZero();
  }
  switch (kind) {
    case ACT_ONE_LEG:
      overOne(rig, namedSide(act, int(act.kept.GetX())), (act.flags & ACT_FLAG_ON) != 0, act.time > 0, w, up);
      break;
    case ACT_HOP: hop(rig, act, w, up, dt); break;
    case ACT_STAGGER_WALK: staggerWalk(rig, act, w, up); break;
    case ACT_BEAM: beam(rig, act, w, up); break;
    default: break;
  }
}

}  // namespace

void askFeet(Rig &rig, Vec3 up, float dt) {
  Reflexes &r = rig.reflexes;
  Acts &a = r.acts;
  ActBits stand = a.live & STAND;
  for (uint32_t kind = stand.next(0); kind < ACT_COUNT; kind = stand.next(kind + 1)) {
    Act &act = a.all[kind];
    // Off its feet — or with no two legs to stand on — they ask nothing, and their time waits: what
    // each starts from is taken as it first stands asked.
    if (r.phase != Phase::Standing || !twoLegs(rig)) {
      act.time = 0;
      continue;
    }
    a.feet.asked = true;
    askStand(rig, kind, act, smooth(act.level) * act.weight, up, dt);
    act.time += dt;
  }
}

void spreadArms(Rig &rig, float angle, float share, Pose pose, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  // As the teeter's arms come to their circling (`Reflexes::circle`), they leave their spread.
  share *= 1 - smooth(r.circle);
  Vec3 right = flat(rightAs(rig, pose), up).NormalizedOr(Vec3::sAxisX());
  // Its elbows bent back and down, as a person's held out.
  Vec3 pole = right.Cross(up) - up;
  float farthest = rig.tuned[TUNE_AIM_FARTHEST];
  for (int s = 0; s < 2; ++s) {
    if (!armFree(rig, s)) continue;
    const Arm &arm = r.arms[s];
    Vec3 out = right * (signOf(s) * std::sin(angle)) - up * std::cos(angle);
    Vec3 goal = shoulderOf(rig, arm, pose) + out * (farthest * armOf(arm));
    handTo(rig, s, goal, pole, share, pose, 1, 1, farthest);
  }
}

void poseStand(Rig &rig, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  if (float w = shareOf(r.acts, ACT_BEAM); w > 0) spreadArms(rig, rig.tuned[TUNE_BEAM_ARMS], w, Pose::Aimed, up);
  else if (float one = shareOf(r.acts, ACT_ONE_LEG); one > 0) spreadArms(rig, rig.tuned[TUNE_ONE_LEG_ARMS], one, Pose::Aimed, up);
}

Vec3 heldLeg(Rig &rig, int s, Vec3 hung, Vec3 from, Quat turned, Quat &foot) {
  Reflexes &r = rig.reflexes;
  FeetAsk &feet = r.acts.feet;
  if (feet.keep[s]) return from + feet.draw[s];
  float thigh = feet.thighUp[s], knee = feet.kneeUp[s];
  if (thigh == 0 && knee == 0) return hung;
  const Leg &leg = r.legs[s];
  const RagdollPartState &upper = rig.parts[leg.thigh];
  // Its thigh turned forward about the body's right, its shin back from it, from the animation's
  // bones under the hip: read once a step — as the stance is centred its hip alone moves.
  if (!feet.held[s]) {
    Vec3 right = rightAs(rig, Pose::Aimed);
    Vec3 hipClip = clipAt(upper, upper.joint), kneeClip = clipAt(upper, upper.tip);
    Quat raised = Quat::sRotation(right, thigh), shin = Quat::sRotation(right, thigh - knee);
    feet.heldAt[s] = raised * (turned * (kneeClip - hipClip)) + shin * (turned * (ankleClip(rig, leg) - kneeClip));
    feet.heldFoot[s] = (shin * foot).Normalized();
    feet.held[s] = true;
  }
  foot = feet.heldFoot[s];
  return aimedAt(rig.parts[upper.parent], upper.onParent) + feet.heldAt[s];
}

}  // namespace trillion
