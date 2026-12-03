// The balance's support and its steps (`ragdollStep.h`): the feet's polygon; a step of the leg on
// the capture point's side to where it catches the body, in a time its pendulum sets, held to what
// the leg it leaves the body on bears and its own muscles carry (`planStep`); and the step that
// closes the stance once its steps caught it (`closeStance`).
#include "ragdollArms.h"
#include "ragdollScene.h"
#include "ragdollStep.h"

#include <limits>

using namespace JPH;

namespace trillion {

namespace {

/// The cast that looks for the ground under a sole whose ankle stands at `ankle`, `over` over its
/// lowest point: from a drop (`teeter.drop`) over that point to a drop under it — the share of that
/// span at which it meets the ground (-1: none; 0: a body fills where it starts) —, and that
/// ground's height over the sole's lowest point, `rise` (none met: below any); `ground`, where asked,
/// what it met (`Met`).
float underSole(const Rig &rig, Vec3 ankle, float over, Vec3 up, float &rise, Met *ground = nullptr) {
  float drop = rig.tuned[TUNE_TEETER_DROP], met = castScene(rig, ankle + up * (drop - over), up * (-2 * drop), ground, up);
  rise = met < 0 ? -std::numeric_limits<float>::infinity() : drop * (1 - 2 * met);
  return met;
}

}  // namespace

Vec3 onGround(const Rig &rig, const Leg &leg, Vec3 ankle, Vec3 up, bool &found, Met *ground) {
  // As far over the ground as it stands on its other foot (`Reflexes::clear`).
  float over = ankleOver(rig, leg, up), clear = rig.reflexes.clear, rise;
  float met = underSole(rig, ankle, over, up, rise, ground);
  found = met > 0;
  if (found) return ankle + up * (rise + clear);
  if (met < 0) return ankle;
  float drop = rig.tuned[TUNE_TEETER_DROP], under = castScene(rig, ankle, up * -(drop + over), ground, up);
  found = under >= 0;
  return under > 0 ? ankle + up * (over + clear - (drop + over) * under) : ankle;
}

namespace {

/// The halvings that find how much of a step's place across its way leaves its capture point
/// between its feet (`caughtPlace`), how long the leg a step leaves the body on bears it (`bears`)
/// and the shortest time its leg swings its foot to where it is aimed in (`fitSwing`): to a 256th
/// of that place, of that step's time.
constexpr int PLACE_HALVINGS = 8;

/// How far from its hip, across up, `leg` stands on its ankle: its pelvis, held over that ankle as
/// its animation holds it, h, let down less than its knees hold (`balance.dropLost`, d) for the
/// leg to reach it within `balance.legReach` of its length, l: √(l² − (h − d)²), 0.66 m for a
/// 1.8 m body.
float standsReach(const Rig &rig, const Leg &leg, Vec3 up) {
  const RagdollPartState &thigh = rig.parts[leg.thigh];
  float length = rig.tuned[TUNE_BALANCE_LEG_REACH] * legOf(leg);
  float over = (clipAt(thigh, thigh.joint) - ankleClip(rig, leg)).Dot(up) - rig.tuned[TUNE_BALANCE_DROP_LOST] * legLength(rig.reflexes);
  return over > 0 ? std::sqrt(std::max(length * length - over * over, 0.0f)) : length;
}

/// How far from its hip, across up, a step of `leg` lands at most: `step.reach` of its leg at its
/// balance's strength, and no farther than the leg stands on (`standsReach`): 0.66 m for a 1.8 m
/// body whose `step.reach` asks 0.72. Landed farther, it is lost by that drop in the step its foot
/// comes down: shoved toward its front at 1.6 legs a second, a 1.8 m body strode its whole reach,
/// its pelvis let down 0.3 m as its foot went out, and fell as the foot landed.
float stepReach(const Rig &rig, const Leg &leg, Vec3 up) {
  return std::min(rig.tuned[TUNE_STEP_REACH] * rig.reflexes.balance * legOf(leg), standsReach(rig, leg, up));
}

/// How far past the ankle of `stands`, the leg it leaves the body on, a step of `leg` sets its own
/// at most, across up: as far as that leg stands from its hip (`standsReach`) — its swing is over
/// before the centre takes that hip past it (`bears`) —, and as far again as the stepping leg
/// reaches from its own (`stepReach`): 1.3 m for a 1.8 m body.
float strideOf(const Rig &rig, const Leg &leg, const Leg &stands, Vec3 up) {
  return stepReach(rig, leg, up) + standsReach(rig, stands, up);
}

/// The share of its way across up a swinging ankle has gone at the share `s` of the time its foot
/// is carried (`swingDone`): its leg's push all its way from rest, s². Read frame by frame, the foot
/// of a 0.78 m leg asked a metre in 0.2 s gathered its 34 to 53 m/s² all its way and came down at
/// speed, 0.79 m in 0.183 s (2·far / T² = 47 m/s²): it never brakes. Asked the way from rest to
/// rest (3s² − 2s³, 6·far / T² at its ends) it lagged it 0.36 m halfway through, and steps whose
/// time and target counted that way fell short of their capture point: both test bodies fell from
/// 1.6 legs a second every way. Braked to rest before it comes down, its time and its target
/// counted so (4·far / T² at most), it would carry its foot half as far in a time — the body on
/// calves' ends still fell at 1.6 legs a second every way: a step's time and how far it goes in it
/// are read as this push all its way (`swingFar`), and its foot comes down at that way's peak
/// speed, twice its mean.
float swingWay(float s) {
  float carried = Clamp(s, 0.0f, 1.0f);
  return carried * carried;
}

/// What the way of a swinging ankle asks of it (`swingWay`), in its length over the time its foot
/// is carried squared: 2, the same all its way.
constexpr float SWING_PEAK = 2;

/// The share of its way across up the ankle of a closing step (`Swing::Closing`) has gone at the
/// share `s` of its time (`swingDone`): from rest to rest — its leg's push carrying its foot over
/// the first half of its way, braking it over the second —, so that it comes down at rest at its
/// place beside the other. Carried by its push all its way (`swingWay`), its foot came down at its
/// way's peak speed, which the ground takes with that sole (`turnedAbout`): on calves' ends shoved
/// toward its front at a leg a second, a body's capture point went 0.06 m back over the four frames
/// after its closing calf came down beside the other, and it stepped back.
float closingWay(float s) {
  float carried = Clamp(s, 0.0f, 1.0f);
  return carried < 0.5f ? 2 * carried * carried : 1 - 2 * Square(1 - carried);
}

/// What a closing step's way asks of it (`closingWay`), in its length over its time squared: 4, the
/// same all its way.
constexpr float CLOSING_PEAK = 4;

/// The share of a step's time its foot is carried across up over (`swingWay`): all of it but for
/// the step that answers a catch (`Swing::Recovery`), which lifts its foot over the first half of
/// its `step.climb` before it carries it on.
float carriedShare(const Rig &rig, Swing kind) { return kind == Swing::Recovery ? 1 - 0.5f * rig.tuned[TUNE_STEP_CLIMB] : 1.0f; }

/// The greatest acceleration `leg`'s muscles give its foot as they swing it about its hip, m/s²:
/// the torque its hip gives at most at the muscle the page asks of its thigh, as much of it as its
/// acts and its wounds leave that leg — the share its drive is weakened by (`strengthOf`,
/// `Acts::leg`, `weaken`) — (`torqueAt`: `muscle.loads` of the moment its leg's weight makes about
/// that hip held out straight, its pendulum's m·g·d), over what the leg turns about the hip as it
/// stands at rest, I (`legInertia`, read once with the body's other moments: `Reflexes::
/// legsInertia`), at its length from hip to ankle, l: loads·(m·g·d / I)·l, 1.5·loads·g for an even
/// rod, 44 m/s² as made. Read frame by frame, the foot of a 0.78 m leg asked a metre in 0.2 s
/// gathered 34 to 53 m/s², no more (`swingWay`). Read at the page's whole muscle, an exhausted
/// walker's steps were timed and aimed for a foot two and a half times as quick as the 40 % its
/// tiredness left it carried.
float swingPush(const Rig &rig, const Leg &leg) {
  const RagdollPartState &thigh = rig.parts[leg.thigh];
  int s = legSide(rig.reflexes, leg);
  float turned = rig.reflexes.legsInertia[s];
  float muscle = thigh.muscle * strengthOf(rig) * rig.reflexes.acts.leg[s];
  return turned > 0 ? torqueAt(rig, thigh, muscle) * legOf(leg) / turned : 0.0f;
}

/// The push of `leg`'s muscles (`swingPush`) as a closing step's foot reads it, its way from rest
/// to rest (`closingWay`): what `swingFar` and `swingTime`, which read a push all its way, carry it
/// by — as far in a time as SWING_PEAK / CLOSING_PEAK of that push all its way carries it.
float closingPush(const Rig &rig, const Leg &leg) { return swingPush(rig, leg) * SWING_PEAK / CLOSING_PEAK; }

/// How far across up a leg whose muscles give its foot `push` m/s² at most (`swingPush`) carries it
/// from rest in `time` seconds: its way asks SWING_PEAK·far / T² all along (`swingWay`), so
/// far = push·T² / 2 — 0.88 m in 0.2 s, 1.98 m in 0.3 s as made.
float swingFar(float push, float time) { return push * time * time / SWING_PEAK; }

/// How long a leg whose muscles give its foot `push` m/s² at most takes to carry it `far` across up
/// from rest (`swingFar`): √(2·far / push). A leg its hip's muscle moves none is swung by its hold
/// alone, which no torque bounds: none is asked of it.
float swingTime(float push, float far) { return push > 0 ? std::sqrt(SWING_PEAK * far / push) : 0.0f; }

/// How long a step of `rig` takes before its pace (`FeetAsk::stepTime`), its pendulum falling at
/// `omega`: `step.time` of the time it falls by, held between `step.shortest` and `step.longest`.
float stepSpan(const Rig &rig, float omega) {
  return Clamp(rig.tuned[TUNE_STEP_TIME] / omega, rig.tuned[TUNE_STEP_SHORTEST], rig.tuned[TUNE_STEP_LONGEST]);
}

/// `to`, where a leg whose muscles give its foot `push` m/s² at most (`swingPush`) would set its
/// ankle from `from`, brought along their way across up as far as it carries its foot in `time`
/// seconds (`swingFar`), its height kept; a leg its hip's muscle moves none, where asked.
Vec3 withinSwing(float push, Vec3 from, Vec3 to, float time, Vec3 up) {
  Vec3 way = flat(to - from, up);
  float far = swingFar(push, time), length = way.Length();
  return push > 0 && length > far ? to - way * (1 - far / length) : to;
}

/// The world's contact distance (`mSpeculativeContactDistance`, the library's own: the module never
/// sets it): two bodies nearer than it meet a contact the world solves, touching or not.
float contactDistance() { return world().system->GetPhysicsSettings().mSpeculativeContactDistance; }

/// How far apart across up `rig`'s ankles stand at least, side by side, for no part of one leg to
/// come within the world's contact distance d (`contactDistance`) of the other's: their calves'
/// roundings and d, Rc + d — a shin's lower end stands at its ankle —; and their thighs', which
/// meet at the knees: a knee stands its thigh's length u down the way from its hip to its ankle, l
/// its calf's, so the knees stand (H·l + W·u) / (u + l) apart, H the hips' width as the pose holds
/// them, W the ankles' — W ≥ ((Rt + d)·(u + l) − H·l) / u. Held apart by their soles' roundings
/// alone (`ownSide`), 7 cm where the footed test body's calves are 10 cm thick together and its
/// thighs meet with its ankles 12 cm apart, a body shoved back at a leg a second took its second
/// step with its legs within that distance of each other — its feet touching, its shins and thighs
/// within a millimetre —, and the world solved their contacts all through it: its frames cost 15 %
/// more than a catch's.
float legsApart(const Rig &rig, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  const Leg &a = r.legs[0], &b = r.legs[1];
  const RagdollPartState &ta = rig.parts[a.thigh], &tb = rig.parts[b.thigh];
  float touch = contactDistance(), upper = a.upper + b.upper, lower = a.lower + b.lower;
  float hips = flat(clipAt(ta, ta.joint) - clipAt(tb, tb.joint), up).Length();
  float calves = rig.parts[a.calf].radius + rig.parts[b.calf].radius + touch;
  float thighs = upper > 0 ? ((ta.radius + tb.radius + touch) * (upper + lower) - hips * lower) / upper : 0.0f;
  return std::max(calves, thighs);
}

/// How far along `front` the line of `leg`'s sole reaches from its ankle set at `ankle`, as the
/// animation holds the sole about its ankle (`placedSole`, turned none): its two ends' reach, the
/// lesser into `least`, the greater into `most`.
void soleAlong(const Rig &rig, const Leg &leg, Vec3 ankle, Vec3 front, float &least, float &most) {
  const RagdollPartState &sole = rig.parts[soleOf(leg)];
  Vec3 clip = ankleClip(rig, leg);
  float a = (ankle + clipAt(sole, sole.endA) - clip).Dot(front), b = (ankle + clipAt(sole, sole.endB) - clip).Dot(front);
  least = std::min(a, b);
  most = std::max(a, b);
}

/// How far across `out` — the body's right, toward `leg`'s own side — its ankle set at `to` stands
/// at least from the other planted ankle for no part of either leg to come within the world's
/// contact distance d of the other's: the legs' clearance W (`legsApart`) where the two ankles
/// stand level along the front square to `out`, √(W² − f²) as they stand f apart along it, none
/// past W; the soles' roundings and d, D, where their lines overlap along it, √(D² − g²) as they
/// stand g apart (`soleAlong`); no more than the pose stands the ankles apart, where it stands them
/// nearer — the stance a closing step sets (`besideOther`) —; `other` the planted leg.
float besideApart(const Rig &rig, const Leg &leg, const Leg &other, Vec3 to, Vec3 out, Vec3 up) {
  Vec3 front = up.Cross(out);
  float legs = legsApart(rig, up), off = std::abs((to - other.ankle).Dot(front)), a0, a1, b0, b1;
  float soles = rig.parts[soleOf(leg)].radius + rig.parts[soleOf(other)].radius + contactDistance();
  soleAlong(rig, leg, to, front, a0, a1);
  soleAlong(rig, other, other.ankle, front, b0, b1);
  float gap = std::max(std::max(a0 - b1, b0 - a1), 0.0f), posed = flat(ankleClip(rig, leg) - ankleClip(rig, other), up).Length();
  auto beside = [](float apart, float along) { return along < apart ? std::sqrt(apart * apart - along * along) : 0.0f; };
  return std::min(std::max(beside(legs, off), beside(soles, gap)), posed);
}

/// The way out to `rig`'s side `s` across `up` (0 its left, 1 its right), along the body's right.
Vec3 sideOut(const Rig &rig, int s, Vec3 up) { return flat(rightNow(rig), up).NormalizedOr(Vec3::sZero()) * signOf(s); }

/// `to`, where a catch would set `leg`'s ankle across up, held on its own side of the other planted
/// ankle across the body's right, their soles' roundings apart: no leg crosses over the other — in
/// the air, its foot goes round it (`roundOther`).
Vec3 ownSide(const Rig &rig, const Leg &leg, Vec3 to, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  int s = legSide(r, leg);
  const Leg &other = r.legs[1 - s];
  if (!other.planted) return to;
  Vec3 out = sideOut(rig, s, up);
  float apart = rig.parts[soleOf(leg)].radius + rig.parts[soleOf(other)].radius;
  float shortfall = apart - (to - flat(other.ankle, up)).Dot(out);
  return shortfall > 0 ? to + out * shortfall : to;
}

/// Adds to `poly` what `leg`'s sole would stand on, its ankle at `to`: its capsule's ends within
/// its rounding of the lower one as the animation holds them about its ankle, turned with the
/// stance (`turn`) — a foot's heel and toes, a calf's lower end —, rounded no less than that sole.
void placedSole(const Rig &rig, const Leg &leg, Vec3 to, Vec3 up, Quat turn, Polygon &poly) {
  const RagdollPartState &sole = rig.parts[soleOf(leg)];
  Vec3 ankle = ankleClip(rig, leg), ends[] = {clipAt(sole, sole.endA), clipAt(sole, sole.endB)};
  float low = std::min(ends[0].Dot(up), ends[1].Dot(up));
  for (Vec3 end : ends)
    if (end.Dot(up) - low <= sole.radius) poly.at[poly.n++] = flat(to, up) + turn * flat(end - ankle, up);
  poly.pad = std::max(poly.pad, sole.radius);
}

/// `to`, where a catch would set `leg`'s ankle across up (`caughtPlace`, `ownSide`), set out to its
/// own side of the other planted ankle, along the body's right, as far as the pose stands the two
/// apart — `spread` times as far, as an act asks (`FeetAsk::place`) — where it stood nearer: under
/// its own hip, beside the other, as a person sets a foot down. Set so only where the stance its
/// two soles then make (`placedSole`, as the animation holds them about their ankles) holds
/// `point`, what the catch aims at, within `balance.leanWithin` of their rounding — as its balance
/// asks its weight within its feet (`stanceReference`); where that point stands past it, its fall
/// across asks the foot nearer, and `to` stands. Set between that point and the other foot, their
/// soles' roundings apart, whatever that stance held, a footed test body shoved back at a leg a
/// second brought its second foot down 7 cm from the other ankle, its shin pressed on the other
/// for 0.13 s, the world solving their contacts — its frames 15 % dearer —, and took a third step
/// to set its feet apart again.
Vec3 besideHip(const Rig &rig, const Leg &leg, Vec3 point, Vec3 to, float spread, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  int s = legSide(r, leg);
  const Leg &other = r.legs[1 - s];
  if (!other.planted) return to;
  Vec3 out = sideOut(rig, s, up);
  float posed = flat(ankleClip(rig, leg) - ankleClip(rig, other), up).Dot(out) * spread;
  float shortfall = posed - (to - flat(other.ankle, up)).Dot(out);
  if (shortfall <= 0) return to;
  Vec3 wide = to + out * shortfall, nearest;
  Polygon stance;
  placedSole(rig, other, other.ankle, up, Quat::sIdentity(), stance);
  placedSole(rig, leg, wide, up, Quat::sIdentity(), stance);
  hullOf(stance, up);
  bool holds = outside(stance, flat(point, up), up, nearest) <= rig.tuned[TUNE_BALANCE_LEAN_WITHIN] * stance.pad;
  return holds ? wide : to;
}

/// Whether `leg`'s sole, its ankle at `from`, covers `to` already across up: `to` within what it
/// stands on from that ankle toward it (`soleReach`). A step there moves its foot no farther than
/// its sole reaches: it gains nothing, and the body holds what it would catch where it stands.
bool soleCovers(const Rig &rig, const Leg &leg, Vec3 from, Vec3 to, Vec3 up) {
  Vec3 off = flat(to - from, up);
  return off.Length() <= soleReach(rig, leg, off.NormalizedOr(Vec3::sZero()), up);
}

/// How long `stands`, the planted leg a step leaves the body on, bears it, seconds, `most` at the
/// most: until its centre, carried on from `xi`'s pendulum as it runs from the point `runs`
/// (`landsAt`: the ground's force through that point, c − p = ½·((ξ − p)·e^(ω·t) + (2·c − ξ − p)·
/// e^(−ω·t))), takes that leg's hip — where the animation holds it from that centre — past where it
/// stands on its ankle (`standsReach`). Its foot down later, the leg it stood on would ask its
/// pelvis lower than its knees hold as the foot landed, and its balance would be lost by that
/// drop: a person shoved harder steps quicker. 0 when it stands past it already.
float bears(const Rig &rig, const Leg &stands, Vec3 xi, Vec3 runs, const Pendulum &at, float most) {
  const RagdollPartState &thigh = rig.parts[stands.thigh];
  Vec3 up = at.up, p = flat(runs, up), ahead = flat(xi, up) - p, behind = at.centre * 2 - flat(xi, up) - p;
  // Its hip as the animation holds it off its centre, from the ankle it stands on.
  Vec3 hip = flat(clipAt(thigh, thigh.joint) - at.clipCentre, up) - flat(stands.ankle, up);
  float reach = standsReach(rig, stands, up);
  auto past = [&](float t) {
    Vec3 centre = p + (ahead * std::exp(at.omega * t) + behind * std::exp(-at.omega * t)) * 0.5f;
    return (centre + hip).LengthSq() > reach * reach;
  };
  if (!past(most)) return most;
  if (past(0)) return 0;
  float held = 0, gone = most;
  for (int k = 0; k < PLACE_HALVINGS; ++k) {
    float t = 0.5f * (held + gone);
    (past(t) ? gone : held) = t;
  }
  return held;
}

/// What a step of `leg` that catches its capture point keeps of the leg's place under its pose
/// (`place`, from the pose's middle), its foot aimed at `aimed` as that point runs along `way`
/// (a unit vector, or none): none of what lies ahead along that way — the point's forecast and its
/// sole's rounding set the foot past it already (`aimedFor`) —, all of what lies behind — the
/// closing step of a body carried sideways, which keeps that foot on its own side of the other
/// (`chooseLeg`) —, and across it no more than leaves that point between its feet: within
/// `balance.leanWithin` of its sole's rounding of the line from its other planted ankle to this
/// one, as far past its feet as its weight may be asked (`balance`). Set down its whole place aside
/// of that point, half its stance's width, the foot left the line to the other foot halfway out to
/// the point: shoved toward its front at a leg a second, a 1.8 m body took a second step for what
/// the first left past that line, and the next; carried sideways, its foot came down that half
/// width past where its weight came to rest, and its feet ended 0.5 m apart. With no other foot
/// down, its place across is kept whole.
Vec3 caughtPlace(const Rig &rig, const Leg &leg, Vec3 aimed, Vec3 way, Vec3 place, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  float along = place.Dot(way);
  Vec3 behind = way * std::min(along, 0.0f), across = place - way * along;
  const Leg &other = r.legs[1 - legSide(r, leg)];
  if (!other.planted || across.IsNearZero()) return behind + across;
  float within = rig.tuned[TUNE_BALANCE_LEAN_WITHIN] * rig.parts[soleOf(leg)].radius;
  Polygon line;
  line.n = 2;
  line.at[0] = flat(other.ankle, up);
  Vec3 point = flat(aimed, up), nearest;
  auto apart = [&](float share) {
    line.at[1] = point + behind + across * share;
    return outside(line, point, up, nearest);
  };
  if (apart(1) <= within) return behind + across;
  float kept = 0, past = 1;
  for (int k = 0; k < PLACE_HALVINGS; ++k) {
    float share = 0.5f * (kept + past);
    (apart(share) <= within ? kept : past) = share;
  }
  return behind + across * kept;
}

/// Where a step of `leg` would put its ankle to catch `xi`, that point running along `way`, at the
/// animation's height over the level its feet stand at (`Reflexes::level`): its place under the
/// animated pose — as far from its middle as an act asks (`FeetAsk::place`: in line, a wide base);
/// with no act asking anything of its feet, what a catch keeps of it (`caughtPlace`), on its own
/// side of the other foot (`ownSide`), under its own hip beside it where the stance there holds
/// `xi` (`besideHip`) —, carried from the animation's centre to `xi`, held within the reach its leg
/// stands on from its hip (`stepReach`; `reached` false: `xi` asks for more).
Vec3 reachOf(const Rig &rig, const Leg &leg, Vec3 xi, Vec3 way, const Pendulum &at, bool &reached) {
  Vec3 ankle = ankleClip(rig, leg), up = at.up;
  const Acts &a = rig.reflexes.acts;
  float spread = a.live.any() ? a.feet.place : 1.0f;
  Vec3 place = flat(ankle - at.clipCentre, up) * spread, to = xi + place;
  if (!a.live.any() || !a.feet.asked) {
    Vec3 caught = ownSide(rig, leg, xi + caughtPlace(rig, leg, xi, way, place, up), up);
    to = besideHip(rig, leg, xi, caught, spread, up);
  }
  Vec3 hip = flat(nowAt(rig.parts[leg.thigh], rig.parts[leg.thigh].joint), up), out = to - hip;
  float reach = stepReach(rig, leg, up);
  reached = out.Length() <= reach;
  if (!reached) to = hip + out.NormalizedOr(Vec3::sZero()) * reach;
  return to + up * (ankle.Dot(up) + rig.reflexes.level);
}

/// Where a step of `leg` would put its ankle to catch `xi`, running along `way` (`reachOf`): wary
/// of its footing, no farther from its centre of mass than its grip lets a leg lean
/// (`waryLanding`).
Vec3 placed(const Rig &rig, const Leg &leg, Vec3 xi, Vec3 way, const Pendulum &at, bool &reached) {
  Vec3 to = reachOf(rig, leg, xi, way, at, reached);
  return rig.reflexes.wary > 0 ? waryLanding(rig, to, at) : to;
}

/// Whether ground level with the foot `leg`'s body stands on — within `step.sameLevel` of it — is
/// under its sole's far end, `ahead` of its ankle at `ankle` (`soleAhead`): `ankle` is then set on
/// it as `onGround` sets it — the
/// ground a sole stands whole on is its ankle's, one cast answers for both, as many as a step
/// with no teeter makes —; `whole` whether any ground is under that end, and `rise` its height over
/// the sole's lowest point (`underSole`): what a step up reads (`standsUp`).
bool onLevel(const Rig &rig, const Leg &leg, Vec3 &ankle, Vec3 ahead, Vec3 up, bool &whole, float &rise) {
  const Reflexes &r = rig.reflexes;
  const Leg &other = r.legs[1 - legSide(r, leg)], &stood = other.planted ? other : leg;
  float over = ankleOver(rig, leg, up), clear = r.clear, met = underSole(rig, ankle + ahead, over, up, rise);
  whole = met >= 0;
  float level = rig.tuned[TUNE_STEP_SAME_LEVEL];
  if (met <= 0 || !stood.planted || std::abs(ankle.Dot(up) - over + rise + clear - stood.plantLow) > level) return false;
  ankle += up * (rise + clear);
  return true;
}

/// Whether a step of `leg` from `from`, set on the ground at `to` by `onGround` — `level` before,
/// at the level its feet stand at —, stands its sole there (law 14): level ground, a step down, or a
/// step up onto what its sole stands on as high or higher `step.onto` of the way from its ankle to
/// its far end (none as made: whatever its ankle's cast met) — a kerb, a stair, a slope rising —,
/// looked for as its ankle's was: `far`, where the teeter looked at that far end already
/// (`onLevel`), that ground's rise; else one cast, made for a step up alone. A lip or a bar
/// narrower than that is no step up, whatever its ankle's cast met: the step goes on level, to be
/// stopped by it — a foot not looked down at is no foot set on a lip.
bool standsUp(const Rig &rig, const Leg &leg, Vec3 from, Vec3 level, Vec3 to, Vec3 up, const float *far) {
  float rose = (to - level).Dot(up) - rig.reflexes.clear, onto = rig.tuned[TUNE_STEP_ONTO], same = rig.tuned[TUNE_STEP_SAME_LEVEL], rise;
  if (rose <= same || onto <= 0) return true;
  if (far && onto >= 1) rise = *far;
  else {
    Vec3 tip = soleTip(rig, leg, from, to, up) * onto;
    if (tip.IsNearZero()) return true;
    underSole(rig, level + tip, ankleOver(rig, leg, up), up, rise);
  }
  return rise >= rose - same;
}

/// Where a step of `leg` from `from` lands its ankle (`to`, where it would put it: `placed`): kept
/// before a drop's edge (`ragdollEdge.cpp`) — its sole whole on the ground, not its ankle alone:
/// ground is looked for under its far end too (`onLevel`) —, on the ground there (`onGround`), up
/// only onto what its sole stands on (`standsUp`); false when no step is left to take before the
/// edge. Drawn back before an edge known first, a step left too short looks for no ground.
bool landing(Rig &rig, const Leg &leg, Vec3 from, const Pendulum &at, Vec3 &to) {
  bool worth = false, found = false, whole = true;
  if (drawnBack(rig, leg, from, to, at.up, worth) && !worth) return false;
  Vec3 ahead = soleAhead(rig, leg, from, to, at.up);
  // What stands under its sole's far end, as the teeter looked for it: a step up reads it too.
  bool looked = !ahead.IsNearZero();
  float far = 0;
  if (looked && onLevel(rig, leg, to, ahead, at.up, whole, far)) return true;
  Vec3 level = to;
  to = onGround(rig, leg, to, at.up, found);
  if (found && !standsUp(rig, leg, from, level, to, at.up, looked ? &far : nullptr)) to = level + at.up * rig.reflexes.clear;
  if (found && whole) return true;
  if (!pastEdge(rig, leg, from, to, at.up, found ? ahead : Vec3::sZero(), worth)) return true;
  if (worth) to = onGround(rig, leg, to, at.up, found);
  return worth;
}

/// Where the capture point `xi`, running from `runs` while both soles stand, runs from once `leg`
/// leaves the ground (`runsFrom`): through the other planted sole alone — a walk's too —; where
/// `leg` or the other stands not, from `runs` still. Read from the edge of the sole that leaves, a
/// step to its side forecasts that point, and the centre that carries the other leg's hip, a
/// stance's width short of where they run from once it left — that width grown e^(ω·t) by its
/// landing.
Vec3 runsWithout(Rig &rig, const Leg &leg, Vec3 xi, Vec3 runs, const Pendulum &at) {
  const Reflexes &r = rig.reflexes;
  const Leg &stays = r.legs[1 - legSide(r, leg)];
  if (!leg.planted || !stays.planted) return runs;
  Polygon sole;
  soleFootprint(rig, stays, at.up, sole);
  float out;
  return runsFrom(sole, xi, at, true, out);
}

/// Whether planted leg `s` bears a swing of the other leg as quick as `step.shortest` (`bears`),
/// `xi` running from `runs` while both stand — a leg in the air bears none to ask.
bool bearsSwing(Rig &rig, int s, Vec3 xi, Vec3 runs, const Pendulum &at) {
  const Leg &stands = rig.reflexes.legs[s];
  if (!stands.planted) return true;
  float quick = rig.tuned[TUNE_STEP_SHORTEST];
  return bears(rig, stands, xi, runsWithout(rig, rig.reflexes.legs[1 - s], xi, runs, at), at, quick) >= quick;
}

/// Whether the foot named to close `rig`'s stance (`Reflexes::closing`) can take the catch of `xi`:
/// `xi` no farther past the sole that stays, across the body's `right` on that sole's own side, than
/// `balance.leanWithin` of the named sole's rounding — past it, the named foot, held on its own
/// side of the other (`ownSide`), could not set its foot past `xi`, and the foot that stays steps
/// out —, as the side's leg is weighed against the other (`chooseLeg`).
bool closingTakes(const Rig &rig, Vec3 xi, Vec3 right, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  int stays = 1 - r.closing;
  float within = rig.tuned[TUNE_BALANCE_LEAN_WITHIN] * rig.parts[soleOf(r.legs[r.closing])].radius;
  return flat(xi - ankleNow(rig, r.legs[stays]), up).Dot(right) * signOf(stays) <= within;
}

/// The leg that steps to catch `xi`, running from `runs` while both soles stand: on one foot, the
/// one in the air — the foot it stands on stays down —; walking (`walking`), the one that did not
/// step last — a walk takes its legs in turn: its legs chosen as a stumble's, a tired walker whose
/// pelvis had drifted 0.11 m aside stepped the leg on that side twice running, 0.17 then 0.25 m,
/// the other left behind, and its knees gave way —; its stance open, the foot named to close it
/// (`Reflexes::closing`) where it can take it (`closingTakes`; else the one that stays) — the one
/// that caught the body bears it and stays: the catch is the step that closes, taken further
/// (`closeStance`), as a closing step on its way becomes it (`followClosing`) —; else the one on
/// its side — `xi` past `step.aside` of its stance's width from its middle —, else the one farther
/// from it, else — the two `step.even` of that width as far — the one that did not step last.
/// Chosen as from a closed stance while it stood open, the foot that had caught a body on calves'
/// ends shoved toward its front at 40 N·s caught again 0.61 m on as its capture point passed that
/// sole by 1.4 cm, the foot it left behind still 0.5 m back: its feet 1.02 m apart, it went back
/// and fell. Its side's leg stepped last in this stumble, the other goes first where it can set its
/// foot past `xi` on its own side
/// of that foot — `xi` no farther past that foot across the body's right than `balance.leanWithin`
/// of its own sole's rounding, what its place keeps between its feet (`caughtPlace`) —, and where
/// it could not bear that leg's next swing (`bearsSwing`) — its place then held on its own side
/// (`ownSide`): no leg crossing the other. Stepped out again, the side's would leave the body on a
/// foot left ever farther behind, past its leg's reach: shoved aside at 1.6 legs a second, a 1.8 m
/// body stepped its side's foot out again in the frame it landed, its other leg already as far from
/// its hip as it stands on, and its knees gave way. So a body carried sideways walks, its legs
/// taking turns. Sent first as `xi` stood within half its stance's width past the side's foot, the
/// other could not reach past it — held on its own side of that foot —: shoved aside at a leg a
/// second, its stance just closed, a 1.8 m body stepped the foot that had caught it 7.6 cm back
/// toward the other, gaining nothing, then the other 0.58 m back.
int chooseLeg(Rig &rig, Vec3 xi, Vec3 runs, const Pendulum &at) {
  const Reflexes &r = rig.reflexes;
  Vec3 up = at.up;
  if ((r.legs[0].on != 0) != (r.legs[1].on != 0)) return r.legs[0].on ? 1 : 0;
  if (walking(r) && r.steps > 0) return r.last == 0 ? 1 : 0;
  Vec3 right = flat(rightNow(rig), up).NormalizedOr(Vec3::sZero());
  if (r.closing >= 0) return closingTakes(rig, xi, right, up) ? r.closing : 1 - r.closing;
  Vec3 a = flat(ankleNow(rig, r.legs[0]), up), b = flat(ankleNow(rig, r.legs[1]), up);
  float lateral = (xi - (a + b) * 0.5f).Dot(right), width = std::abs((b - a).Dot(right));
  if (std::abs(lateral) > rig.tuned[TUNE_STEP_ASIDE] * width) {
    int side = lateral > 0 ? 1 : 0;
    float within = rig.tuned[TUNE_BALANCE_LEAN_WITHIN] * rig.parts[soleOf(r.legs[1 - side])].radius;
    float past = (xi - (side ? b : a)).Dot(right) * signOf(side);
    bool other = r.steps > 0 && r.last == side && (past <= within || !bearsSwing(rig, 1 - side, xi, runs, at));
    return other ? 1 - side : side;
  }
  float da = (xi - a).Length(), db = (xi - b).Length();
  if (std::abs(da - db) < rig.tuned[TUNE_STEP_EVEN] * width) return r.last == 0 ? 1 : 0;
  return da > db ? 0 : 1;
}

/// The leg that steps to catch `xi` (`chooseLeg`), what it stands in holding none it would step
/// with past what it pulls it out with (`FeetAsk::stuck`, law 16: mud): the other then, held by
/// both, -1 — it stays there.
int stepLeg(Rig &rig, Vec3 xi, Vec3 runs, const Pendulum &at) {
  int k = chooseLeg(rig, xi, runs, at);
  const Acts &a = rig.reflexes.acts;
  if (!a.live.any() || !a.feet.stuck[k]) return k;
  return a.feet.stuck[1 - k] ? -1 : 1 - k;
}

/// The casts a proof of the ground makes at most (`provedGround`): one at each corner of its
/// square.
constexpr int PROOF_CORNERS = 4;

/// Whether one convex piece of a static body — a solid, a triangle of a mesh or a field — stands
/// under every point of the square `reach` (its half side) about `end` across `up`, within its
/// sole's cast (`standsOn`) shortened that much at each end: the casts at the square's corners,
/// through static bodies alone, meet that same piece, which then meets every cast from within the
/// square, started up to half that reach higher or lower. Nothing that moves can take it away, a
/// body added only adds to what a cast meets, and what changes what stands still is counted
/// (`World::staticEpoch`). Proved, that piece is what the sole stands on (`ground`, `metBy`).
bool provedGround(const Rig &rig, Vec3 end, Vec3 up, float radius, float reach, Met &ground) {
  if (2 * radius <= reach) return false;
  Vec3 a = up.GetNormalizedPerpendicular() * reach, b = up.Cross(a);
  Vec3 from = end + up * (radius - reach), way = up * -(SOLE_CAST_RADII * radius - 2 * reach);
  RayCastResult first;
  for (int k = 0; k < PROOF_CORNERS; ++k) {
    RayCastResult hit;
    if (!castStatic(rig, from + (k & 1 ? a : -a) + (k & 2 ? b : -b), way, hit)) return false;
    if (k == 0) first = hit;
    else if (!onePiece(hit.mBodyID, hit.mSubShapeID2, first.mBodyID, first.mSubShapeID2))
      return false;
  }
  ground = metBy(first, from - a - b + way * first.mFraction, way, up);
  return true;
}

/// Half `rig`'s `step.groundSpan`: how far a sole's end moves, across up or along it, and still
/// stands where it was looked for (`stillAt`), on what a one-span proof proved (`provedGround`).
float halfSpan(const Rig &rig) { return 0.5f * rig.tuned[TUNE_STEP_GROUND_SPAN]; }

/// Whether a sole's end at `end` still stands where it stood, `at`, as the world's static epoch was
/// `epoch`: within `within` of it, across `up` and along it, nothing that stands still changed
/// since — what was found under it there is under it still.
bool stillAt(Vec3 end, Vec3 at, uint32_t epoch, Vec3 up, float within) {
  Vec3 moved = end - at;
  float along = moved.Dot(up);
  return epoch == world().staticEpoch && std::abs(along) <= within && (moved - up * along).LengthSq() <= within * within;
}

/// Whether a sole's end at `end` stands somewhere new since what was found under it at `at`, the
/// world's static epoch then `epoch` (`stillAt`, `within` of it): `at` and `epoch` are then set to
/// now — what stands there is looked for anew.
bool movedOn(Vec3 &at, uint32_t &epoch, Vec3 end, Vec3 up, float within) {
  if (stillAt(end, at, epoch, up, within)) return false;
  epoch = world().staticEpoch;
  at = end;
  return true;
}

/// The frame of `floor`'s centre of mass now, inverted, into `frame` — a point of the world into
/// the floor's own —: whether the floor is there.
bool floorFrame(BodyID floor, RMat44 &frame) {
  BodyLockRead lock(world().system->GetBodyLockInterfaceNoLock(), floor);
  if (!lock.Succeeded()) return false;
  frame = lock.GetBody().GetInverseCenterOfMassTransform();
  return true;
}

/// How many `step.groundSpan`s the square a proof of the ground under the end of `leg`'s sole at
/// `end` reaches about it (`provedGround`, `PROOF_CORNERS`) for that end, moving at its sole's
/// speed there, to stay within half of it (`stillAt`) for as many world steps as the proof casts —
/// each a step its sole's one cast would have looked for its ground (`standsOn`): one for an end
/// that stays within half a span; as many as its way asks for one moving on faster, as long as its
/// sole's cast, shortened by that square's half side at each end, still reaches some way (`radius`,
/// its rounding: `provedGround`) and `Leg::proved` counts them; 0 past that — no proof pays, and
/// one cast a step looks for it. Proved anew each time they had moved half a span, the planted
/// soles' ends of four bodies shoved back at a leg a second cast 944 times through their stumble,
/// of the 1092 casts it made: proofs made again, four casts each, for ends that moved on as soon as
/// they were proved. Proved only where they stayed within half a span, any faster cast for once a
/// step, the first of them cast at each of the 39 frames from its first foot's landing to its rest,
/// one to eight casts a frame.
int proofSpans(const Rig &rig, const Leg &leg, Vec3 end, float radius) {
  float half = halfSpan(rig), far = speedAt(rig.parts[soleOf(leg)], end).Length() * world().fixedStep * PROOF_CORNERS;
  float spans = std::max(std::ceil(far / half), 1.0f), most = float(std::numeric_limits<int8_t>::max());
  bool reaches = spans * rig.tuned[TUNE_STEP_GROUND_SPAN] < 2 * radius && spans <= most;
  return spans <= 1 || reaches ? int(spans) : 0;
}

/// Whether end `e` of `leg`'s sole, at `end`, stands on ground proved under it (`Leg::proved`):
/// still within half the square it was proved over (`stillAt`); else proved anew where it stands,
/// `anew` then set, over as many spans as its way asks (`proofSpans`), the piece proved given in
/// `ground` and `e`'s bit set in `fresh`, for what the sole stands on (`meetEnds`) — once: a proof
/// that failed is tried again when the end has left half the square it was tried over, when what
/// stands still has moved on, or when the end asks a narrower one, whose casts reach farther along
/// up (`provedGround`); meanwhile, past one wider than a span, the end is looked for as one no
/// proof pays for —; where none pays, an end moving on faster is looked for by its sole's one cast
/// (`standsOn`), its ground met anew, and seen there unproved (`Leg::provedEpoch` 0: never), to be
/// asked again at the next step. Held until it left half the square that failed, a planted sole's
/// end whose proof six spans wide failed at its first corner, its casts there 1.7 cm long where one
/// span's are 12, was cast for at each of the 123 frames left of its stumble, its body standing
/// still.
bool onProved(const Rig &rig, const Leg &leg, int e, Vec3 end, Vec3 up, float radius, bool &anew,
              Met &ground, uint32_t &fresh) {
  int8_t &proof = leg.proved[e];
  // Proved, it stands on it while it stays within half its square: its way is read only past that.
  if (proof > 0 && stillAt(end, leg.provedAt[e], leg.provedEpoch[e], up, halfSpan(rig) * float(proof))) return true;
  int asked = proofSpans(rig, leg, end, radius), spans = proof > 0 ? proof : proof < 0 ? -proof : std::max(asked, 1);
  bool narrower = asked > 0 && asked < -proof;
  if (!narrower && stillAt(end, leg.provedAt[e], leg.provedEpoch[e], up, halfSpan(rig) * float(spans))) {
    anew = anew || proof < 0;
    return proof > 0;
  }
  anew = true;
  leg.provedAt[e] = end;
  leg.provedEpoch[e] = asked ? world().staticEpoch : 0;
  bool proved = asked && provedGround(rig, end, up, radius, rig.tuned[TUNE_STEP_GROUND_SPAN] * float(asked), ground);
  proof = int8_t(proved ? asked : asked > 1 ? -asked : 0);
  if (proved) fresh |= 1u << e;
  return proved;
}

/// What `leg`'s sole stands on as its ends were read (`standsOn`), `on` those that stand, as
/// `planted`: of what it stood on, under those of its ends that stand and were not read anew —
/// none for a sole coming down —, and the ground under each end of `fresh` read anew, met in turn
/// with `found`, each under its own end (`meetGround`), the one that holds it best, whatever order
/// they are met in — at a tie, the one met last —: a sole set on two faces holds by the better.
/// Two ends on one piece are met as one, under both, as the second's: one sweep reads the slope
/// the sole rests on there (`ragdollGround.cpp` restingSlope).
void meetEnds(const Rig &rig, const Leg &leg, Met (&found)[2], uint32_t fresh, uint32_t on,
              bool planted, Vec3 up) {
  leg.ground.ends = uint8_t(planted ? leg.ground.ends & on & ~fresh : 0);
  if (fresh == BOTH_ENDS && onePiece(found[0].body, found[0].sub, found[1].body, found[1].sub)) {
    found[1].ends = BOTH_ENDS;
    return meetGround(rig, leg, found[1], up);
  }
  for (int e = 0; e < 2; ++e) {
    if (!(fresh & (1u << e))) continue;
    found[e].ends = uint8_t(1u << e);
    meetGround(rig, leg, found[e], up);
  }
}

}  // namespace

void hullOf(Polygon &poly, Vec3 up) {
  if (poly.n < 3) return;
  Vec3 hull[Polygon::MOST], e = up.GetNormalizedPerpendicular();
  int h = 0, start = 0;
  for (int i = 1; i < poly.n; ++i)
    if (poly.at[i].Dot(e) < poly.at[start].Dot(e)) start = i;
  int p = start;
  do {
    hull[h++] = poly.at[p];
    int q = (p + 1) % poly.n;
    for (int i = 0; i < poly.n; ++i) {
      float turn = (poly.at[q] - poly.at[p]).Cross(poly.at[i] - poly.at[p]).Dot(up);
      bool farther = turn == 0 && (poly.at[i] - poly.at[p]).LengthSq() > (poly.at[q] - poly.at[p]).LengthSq();
      if (turn < 0 || farther) q = i;
    }
    p = q;
  } while (p != start && h < Polygon::MOST);
  for (int i = 0; i < h; ++i) poly.at[i] = hull[i];
  poly.n = h;
}

float outside(const Polygon &poly, Vec3 p, Vec3 up, Vec3 &nearest) {
  nearest = p;
  if (poly.n == 0) return 1e9f;
  if (poly.n == 1) return (p - (nearest = poly.at[0])).Length();
  // Inside it, it is 0 away: no edge's nearest point is sought.
  bool inside = poly.n >= 3;
  for (int i = 0; inside && i < poly.n; ++i)
    inside = (poly.at[(i + 1) % poly.n] - poly.at[i]).Cross(p - poly.at[i]).Dot(up) >= 0;
  if (inside) return 0.0f;
  float best = 1e18f;
  for (int i = 0; i < (poly.n == 2 ? 1 : poly.n); ++i) {
    Vec3 a = poly.at[i], edge = poly.at[(i + 1) % poly.n] - a;
    float t = Clamp((p - a).Dot(edge) / std::max(edge.LengthSq(), 1e-12f), 0.0f, 1.0f);
    float d = (p - a - edge * t).LengthSq();
    if (d < best) best = d, nearest = a + edge * t;
  }
  return std::sqrt(best);
}

// At each end, its rim's points its radius out — a foot's to either side of its length, a calf's
// round end's every way across up — with ground under them as under the end itself, else the end
// alone (`Polygon::pad` left as it is); cast through the static scene for a sole on static ground
// (`Acts::rims`), through all of it on a floor that moves.
void rimFootprint(Rig &rig, const Leg &leg, uint32_t on, Vec3 up, Polygon &poly) {
  const RagdollPartState &sole = rig.parts[soleOf(leg)];
  Rims &rims = rig.reflexes.acts.rims;
  int s = legSide(rig.reflexes, leg);
  Vec3 ends[] = {nowAt(sole, sole.endA), nowAt(sole, sole.endB)};
  // A foot's rim to either side of its length; a calf's round end, every way across up from the
  // body's right.
  Vec3 across = leg.foot >= 0 ? up.Cross(flat(ends[1] - ends[0], up)) : Vec3::sZero();
  if (across.IsNearZero()) across = flat(rightNow(rig), up);
  if (across.IsNearZero()) across = up.GetNormalizedPerpendicular();
  across = across.Normalized() * sole.radius;
  Vec3 out[] = {-across, across, up.Cross(across), across.Cross(up)};
  int ways = leg.foot >= 0 ? 2 : 4;
  // Found under an end still where it was, on ground that stays — static, or a floor at rest —, a
  // rim stands with no cast; else looked for anew, as `standsOn` looks under the end itself:
  // through the static scene on static ground, through all of it on a floor that moves.
  bool stays = !leg.ground.moves || leg.floorStill;
  for (int e = 0; e < 2; ++e) {
    if (!(on & (1u << e))) continue;
    uint32_t &found = rims.found[s][e];
    if (movedOn(rims.at[s][e], rims.epoch[s][e], ends[e], up, halfSpan(rig)) || !stays) {
      found = 0;
      for (int k = 0; k < ways; ++k) {
        Vec3 from = ends[e] + out[k] + up * sole.radius;
        Vec3 way = up * (-SOLE_CAST_RADII * sole.radius);
        RayCastResult hit;
        if (leg.ground.moves ? castHit(rig, from, way, hit) : castStatic(rig, from, way, hit)) found |= 1u << k;
      }
    }
    // No more corners than `poly` holds (`Polygon::MOST`).
    for (int k = 0; k < ways; ++k)
      if ((found & (1u << k)) && poly.n < Polygon::MOST) poly.at[poly.n++] = flat(ends[e] + out[k], up);
    // Ground under its middle alone: it stands on that point.
    if (!found && poly.n < Polygon::MOST) poly.at[poly.n++] = flat(ends[e], up);
  }
}

uint32_t standsOn(const Rig &rig, const Leg &leg, Vec3 up, float *gap) {
  const RagdollPartState &sole = rig.parts[soleOf(leg)];
  // Where its lowest point stood: as planted (`Leg::plantLow`), else as the animation holds it,
  // at the level its feet last stood (`Reflexes::level`).
  float stood = leg.planted ? leg.plantLow : lowest(sole, sole.at, sole.atTurn, up) + rig.reflexes.level;
  // Its capsule's ends now: the lower one, less its radius, is its lowest point.
  Vec3 ends[] = {nowAt(sole, sole.endA), nowAt(sole, sole.endB)};
  float low = std::min(ends[0].Dot(up), ends[1].Dot(up)), reach = SOLE_CAST_RADII * sole.radius;
  if (low - sole.radius - stood >= rig.tuned[TUNE_BODY_TOUCH_GAP]) return 0;
  // A planted sole asks only whether ground stands under it; coming down — `gap` asked —, or a
  // planted end looked for anew, what its ends' casts met is what it stands on (`meetEnds`).
  bool planted = !gap && leg.planted, anew = gap != nullptr, moves = planted && leg.ground.moves;
  // On a floor that moves — the static ground under it no ground of its —, its ends are read in
  // that floor's own frame: one still where it was cast for on it stands as it was found, however
  // the floor goes; one moved on it is cast for, and what it finds kept (`Leg::proved`).
  RMat44 toFloor;
  bool held = moves && floorFrame(leg.ground.body, toFloor);
  Vec3 floorUp = held ? toFloor.Multiply3x3(up) : up;
  bool proofs = planted && !moves;
  uint32_t on = 0, fresh = 0, cast = 0;
  Met found[2];
  RayCastResult rays[2];
  for (int e = 0; e < 2; ++e) {
    if (ends[e].Dot(up) - low > sole.radius) continue;
    // On ground proved there, no cast.
    if (proofs && onProved(rig, leg, e, ends[e], up, sole.radius, anew, found[e], fresh)) {
      on |= 1u << e;
      continue;
    }
    if (held && !movedOn(leg.provedAt[e], leg.provedEpoch[e], Vec3(toFloor * RVec3(ends[e])), floorUp, halfSpan(rig))) {
      if (leg.proved[e]) on |= 1u << e;
      continue;
    }
    bool hits = castHit(rig, ends[e] + up * sole.radius, up * -reach, rays[e]);
    if (moves) leg.proved[e] = hits;
    anew = anew || moves;
    if (!hits) continue;
    on |= 1u << e;
    cast |= 1u << e;
    if (gap) *gap = std::min(*gap, rays[e].mFraction * reach - 2 * sole.radius);
  }
  // What each end's cast met, as it was looked for anew: one piece under both read once.
  for (int e = 1; anew && e >= 0; --e) {
    if (!(cast & (1u << e))) continue;
    fresh |= 1u << e;
    const RayCastResult &ray = rays[e], &other = rays[1];
    bool bothCast = e == 0 && (cast & END_B);
    if (bothCast && onePiece(ray.mBodyID, ray.mSubShapeID2, other.mBodyID, other.mSubShapeID2))
      found[0] = found[1];
    else
      found[e] = metBy(ray, ends[e] + up * (sole.radius - reach * ray.mFraction), up * -reach, up);
  }
  meetEnds(rig, leg, found, fresh, on, planted, up);
  return on;
}

bool groundUnder(const Rig &rig, const Leg &leg, Vec3 up, float under, Met *ground) {
  const RagdollPartState &sole = rig.parts[soleOf(leg)];
  Vec3 a = nowAt(sole, sole.endA), b = nowAt(sole, sole.endB), low = a.Dot(up) < b.Dot(up) ? a : b;
  return low.Dot(up) - sole.radius < under && castScene(rig, low, up * -(sole.radius + rig.tuned[TUNE_BODY_TOUCH_GAP]), ground, up) >= 0;
}

bool soleOnGround(const Rig &rig, Vec3 up, float under, bool gives) {
  for (const Leg &leg : rig.reflexes.legs) {
    Met met;
    if (leg.calf >= 0 && groundUnder(rig, leg, up, under, gives ? &met : nullptr) && (!gives || met.gives)) return true;
  }
  return false;
}

Vec3 runsFrom(const Polygon &support, Vec3 xi, const Pendulum &at, bool touching, float &out) {
  Vec3 caught;
  out = outside(support, xi, at.up, caught) - support.pad;
  if (touching && out <= 0) return xi;
  return (touching ? caught + (xi - caught).NormalizedOr(Vec3::sZero()) * support.pad : at.centre) + at.pushed;
}

Vec3 landsAt(Vec3 xi, Vec3 runs, const Pendulum &at, float left) {
  return flat(runs + (xi - runs) * std::exp(at.omega * std::max(left, 0.0f)), at.up);
}

float legInertia(const Rig &rig, const Leg &leg) {
  const RagdollPartState &thigh = rig.parts[leg.thigh];
  Vec3 hip = thigh.restAt + thigh.restTurn * thigh.joint;
  int s = legSide(rig.reflexes, leg);
  float turned = 0;
  for (const RagdollPartState &part : rig.parts)
    if (part.leg == s && !part.torn) turned += part.mass * (part.restAt + part.restTurn * part.centre - hip).LengthSq() + part.turning;
  return turned;
}

// Led l ahead of its centre, a walk goes ω·l (`walkBehind`): the steps of its two legs, T₀ and T₁
// long — a step's time (`stepSpan`) at each leg's pace (`FeetAsk::stepTime`) —, carry its centre
// ω·l·(T₀ + T₁), and each foot as far, from as far behind the other as it lands ahead of it, in its
// own step: no farther than its leg carries it then (`swingFar`), l ≤ push·T² / (2·ω·(T₀ + T₁)) —
// a leg its hip's muscle moves none bounding nothing (`swingTime`). Led as a sound walker is, a
// limp's leg spared to 15 % of its muscle — 6.6 m/s² where the sound one gives 44 — would be asked
// 0.72 m in its 0.37 s step, where it carries its foot 0.44.
float walkCarried(const Rig &rig, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  const float *pace = r.acts.feet.stepTime;
  float omega = omegaNow(rig, up), span = stepSpan(rig, omega), both = span * (pace[0] + pace[1]);
  float most = std::numeric_limits<float>::infinity();
  for (int s = 0; s < 2; ++s)
    if (float push = swingPush(rig, r.legs[s]); push > 0 && both > 0) most = std::min(most, swingFar(push, span * pace[s]) / (omega * both));
  return most;
}

namespace {

/// How far ahead of `rig`'s centre its walk (`walking`) leads its capture point across `up`: to the
/// point its feet are brought over (`FeetAsk::over`), as far as its share asks.
Vec3 walkLead(const Rig &rig, Vec3 up) {
  const FeetAsk &feet = rig.reflexes.acts.feet;
  float share = feet.overShare;
  return share > 0 ? flat(feet.over / share - rig.reflexes.centre, up) * std::min(share, 1.0f) : Vec3::sZero();
}

/// How far behind where its capture point stands as its foot comes down a walk's step (`walking`)
/// sets its ankle, across up, the step `whole` seconds from leaving to landing, T: what keeps its
/// walk at the pace its lead asks — l ahead of its centre (`walkLead`), its speed ω·l —, the
/// pendulum's own gait: that point stands b past where the ground's force passes as each foot
/// lands, runs to b·e^(ω·T) by the next, which lands b behind it again, a stride of ω·l·T, so
/// b = l·ω·T / (e^(ω·T) − 1) — l for quick steps. That force passes under its ankle, the joint its
/// weight comes down through — a calf's rounded end stands centred under it —, a foot's sole left
/// whole about it to press on ahead as behind. Set its sole's reach farther back — the force at
/// its toes —, a long foot's ankle would land a sole short of where its walk asks it, none of its
/// sole ahead to take the body coming over it. Set where that point stood as its foot
/// left — behind where it comes to by what it runs through the swing —, each step left it
/// e^(0.6·ω·T)·(e^(0.4·ω·T) − 1) times as far past the foot as the last, its target following
/// that point over 60 % of its time (`step.retarget`): under 1 for steps quicker than some 1.06 / ω,
/// past it for slower ones — 2.3 for a worn-out walker's 0.48 s steps, ω·T 1.6. Read, that walker's
/// capture point stood 0.1 m out of its soles as its first foot left, 0.15 as its second, 0.5 once
/// that one was up, and it fell in that step.
Vec3 walkBehind(const Rig &rig, const Pendulum &at, float whole) {
  float grows = at.omega * std::max(whole, 0.0f);
  return walkLead(rig, at.up) * (grows > 0 ? grows / std::expm1(grows) : 1.0f);
}

/// Where a step of `leg` is aimed to catch `xi`, `left` seconds before its foot comes down — of
/// `whole` from leaving to landing —, and the way that point runs (`way`: a unit vector, none where
/// its soles hold it): where that point lands (`landsAt`, from `runs`), and past it along its way by
/// its sole's rounding — the point at its sole's near rim, the whole sole ahead of it to stand on:
/// what it misjudged of that point still falls on its sole; a walk's, behind where it lands by what
/// keeps the walk going (`walkBehind`). Aimed at the point itself, each foot came down a few
/// centimetres short of where the body stopped, and the next after it: shoved back at 1.2 m/s, a
/// 1.8 m body took four steps, each half as short as the last, and gave up almost still, its
/// capture point 1.5 cm past its heels.
Vec3 aimedFor(const Rig &rig, const Leg &leg, Vec3 xi, Vec3 runs, const Pendulum &at, float left, float whole, Vec3 &way) {
  Vec3 lands = landsAt(xi, runs, at, left);
  way = flat(lands - runs, at.up).NormalizedOr(Vec3::sZero());
  if (walking(rig.reflexes)) return lands - walkBehind(rig, at, whole);
  return lands + way * rig.parts[soleOf(leg)].radius;
}

/// Where a step of `leg` leaves from: its plant, else where the step before aimed its ankle — a leg
/// let go of, on its way to hang, or a closing step become the catch (`closeStance`) —, else where
/// it is.
Vec3 leavesFrom(const Rig &rig, const Leg &leg) {
  if (leg.planted) return leg.ankle;
  const RagdollPartState &calf = rig.parts[leg.calf];
  return rig.reflexes.aimedLast ? aimedBefore(calf, calf.tip) : ankleNow(rig, leg);
}

/// Sets the step `plan` of `leg` to catch `xi` — its time (`Planned::span`) and its target
/// together — to what its leg carries its foot over the share of that time it carries it
/// (`swingFar`, `Planned::carried`), the way its ankle is then asked (`swingDone`): aimed where its
/// capture point stands as its foot comes down (`aimedFor`, `placed`); farther than its leg carries
/// its foot in that time, a longer step, that point's forecast made for the longer time, as long as
/// `bear` at most; past what its leg carries it in that, the step of that time, its target as far
/// along its way as its leg carries its foot then: it lands where it is aimed, and the next step
/// catches what it left. Asked a metre in 0.2 s, a 0.78 m leg's foot came down 0.22 m short of its
/// target and 0.175 m outward, planted there: the stance it then stood in was 0.77 m wide. Its
/// leg's push read once, kept for what reads the step after (`Planned::push`).
void fitSwing(const Rig &rig, const Leg &leg, Vec3 xi, const Pendulum &at, float bear, Planned &plan) {
  plan.push = swingPush(rig, leg);
  float push = plan.push, pace = plan.pace, carried = pace * plan.carried;
  auto aim = [&](float span) {
    bool reached;
    Vec3 way, lands = aimedFor(rig, leg, xi, plan.runs, at, span * pace, span * pace, way);
    return placed(rig, leg, lands, way, at, reached);
  };
  auto swings = [&](float span, Vec3 to) { return flat(to - plan.from, at.up).Length() <= swingFar(push, span * carried); };
  plan.target = aim(plan.span);
  if (push <= 0 || carried <= 0 || swings(plan.span, plan.target)) return;
  Vec3 far = aim(bear);
  if (!swings(bear, far)) {
    plan.span = bear;
    plan.target = withinSwing(push, plan.from, far, bear * carried, at.up);
    return;
  }
  // The shortest time its leg swings its foot to where that time's forecast aims it.
  float quick = plan.span, slow = bear;
  plan.target = far;
  for (int k = 0; k < PLACE_HALVINGS; ++k) {
    float span = 0.5f * (quick + slow);
    Vec3 to = aim(span);
    if (swings(span, to)) slow = span, plan.target = to;
    else quick = span;
  }
  plan.span = slow;
}

/// The step of leg `k` to catch `xi`, running from `runs` while both soles stand, as it would leave
/// now (`Planned`).
Planned planStep(Rig &rig, int k, Vec3 xi, Vec3 runs, const Pendulum &at) {
  const Reflexes &r = rig.reflexes;
  const Leg &leg = r.legs[k], &stands = r.legs[1 - k];
  Planned plan;
  // Once it leaves, the ground's force passes through the sole it leaves the body on alone: its
  // capture point, and the centre that carries that leg's hip, run from there (`runsWithout`).
  plan.runs = runsWithout(rig, leg, xi, runs, at);
  plan.from = leavesFrom(rig, leg);
  // How long it takes: as many times as long as an act asks (`FeetAsk::stepTime`: a slow gait, a
  // limp); the step that answers a foot caught is quick (law 14); wary of its footing, quicker.
  float shortest = rig.tuned[TUNE_STEP_SHORTEST], longest = rig.tuned[TUNE_STEP_LONGEST];
  float span = stepSpan(rig, at.omega), bear = span;
  float pace = r.acts.live.any() ? r.acts.feet.stepTime[k] : 1.0f;
  if (r.tripped) pace *= rig.tuned[TUNE_TRIP_QUICK];
  if (r.wary > 0) pace *= 1 + (rig.tuned[TUNE_SLIP_QUICK] - 1) * r.wary;
  // No swing outlasts the leg it leaves the body on (`bears`), never quicker than `step.shortest`
  // for it: down later, that leg asks its pelvis lower than its knees hold as the foot lands —
  // shoved back at 1.6 legs a second, a 1.8 m body's centre ran some 0.6 m past the ankle it stood
  // on through a 0.3 s swing, and its balance went as the foot came down.
  if (stands.planted && pace > 0) {
    bear = std::max(bears(rig, stands, xi, plan.runs, at, longest * pace) / pace, shortest);
    span = std::min(span, bear);
  }
  plan.span = span;
  plan.pace = pace;
  plan.carried = carriedShare(rig, r.tripped ? Swing::Recovery : Swing::Step);
  // It is aimed at where its capture point stands as the foot comes down (`landsAt`), as far as the
  // leg reaches: one that point asks for past its reach still lands a leg's reach on — a person
  // shoved hard strides as far as it can, then again, and is lost by what a stumble loses it by
  // (its trunk's tilt, its legs' drop, its steps that no longer gain on that point), not at the
  // shove with no step tried. Its time and that target are what its leg swings its foot
  // (`fitSwing`): longer as far as the leg it leaves the body on bears it, shorter past that.
  fitSwing(rig, leg, xi, at, bear, plan);
  return plan;
}

/// Keeps `plans` while they were made for the capture point `xi` running from `runs`, `rig`'s trip
/// standing as it stood then (`StepPlans`); else empties them, to be made for these anew.
void keepFor(const Rig &rig, StepPlans &plans, Vec3 xi, Vec3 runs) {
  bool tripped = rig.reflexes.tripped;
  if (plans.xi == xi && plans.runs == runs && plans.tripped == tripped) return;
  plans.xi = xi;
  plans.runs = runs;
  plans.tripped = tripped;
  plans.picked = plans.made[0] = plans.made[1] = false;
}

/// The step of leg `k` to catch `xi`, running from `runs` while both soles stand (`planStep`), as
/// `plans` made it at this step — made there now, else.
const Planned &planned(Rig &rig, StepPlans &plans, int k, Vec3 xi, Vec3 runs, const Pendulum &at) {
  keepFor(rig, plans, xi, runs);
  if (!plans.made[k]) {
    plans.plan[k] = planStep(rig, k, xi, runs, at);
    plans.made[k] = true;
  }
  return plans.plan[k];
}

/// The leg that steps to catch `xi`: `with` (-1: the one `stepLeg` chooses, once for that point in
/// `plans`); none (-1) where what it stands in holds it past what it pulls it out with — mud
/// (law 16).
int steppingLeg(Rig &rig, Vec3 xi, Vec3 runs, const Pendulum &at, int with, StepPlans &plans) {
  const Acts &a = rig.reflexes.acts;
  if (with >= 0) return a.live.any() && a.feet.stuck[with] ? -1 : with;
  keepFor(rig, plans, xi, runs);
  if (!plans.picked) {
    plans.chosen = stepLeg(rig, xi, runs, at);
    plans.picked = true;
  }
  return plans.chosen;
}

/// Whether a step of planted `leg` to `target` is one in place: its sole covers that target
/// already (`soleCovers`), no act asking its own steps of its feet (`FeetAsk`). Taken, steps of 0
/// to 2 cm went on for 4 s: shoved toward its front at 2.5 legs a second, a cooked 0.78 m-legged
/// body caught itself in one step and closed its stance, then stepped fourteen times where it stood,
/// its capture point within its feet, its pelvis 0.17 m low.
bool inPlace(const Rig &rig, const Leg &leg, Vec3 target, Vec3 up) {
  const Acts &a = rig.reflexes.acts;
  return leg.planted && !(a.live.any() && a.feet.asked) && soleCovers(rig, leg, leg.ankle, target, up);
}

/// The steps in a row its stumble has taken that did not gain on its capture point, with the one it
/// takes now, that point `out` past its soles: the last gained on it — that point less far past them
/// now than any step of the stumble found it as it was taken (`Reflexes::lead`) —, this one is the
/// first; else one more. A stumble's first step is its first, and so is the first taken while a
/// foot is named to close its stance (`Reflexes::closing`): its steps had brought that point within
/// its soles — they caught it —, and a row begins anew (`startStep`). Read against the step before
/// alone, steps that gain and lose by turns, nearer by none, would go on for ever. Read on from a
/// closing step become a catch with that point within its soles — 1 mm in, its lead read −0.001 m
/// —, every catch after it counted as one more that did not gain.
int ungainedWith(const Reflexes &r, float out) { return r.steps > 0 && r.closing < 0 && out >= r.lead ? r.ungained + 1 : 1; }

/// How far past the ankle of `stands`, the leg a step of `leg` leaves the body on, that step sets
/// its own along `way` (a unit vector) at most, its foot leaving `behind` metres behind that ankle
/// along it and carried `carried` seconds: as far as its leg carries its foot then (`swingFar`, its
/// muscles' `push`) less that, none back, no farther than its stride (`strideOf`) — a leg its hip's
/// muscle moves none, its stride —; and where `way` runs toward the other leg's side of the body's
/// right, as far as it runs along the body's front alone: no leg crosses over the other
/// (`ownSide`), and a body carried straight aside gains nothing on its way by the leg on the far
/// side, which comes up beside the other (`chooseLeg`).
float gainOf(const Rig &rig, const Leg &leg, const Leg &stands, float push, float behind, float carried, Vec3 way, Vec3 up) {
  float stride = strideOf(rig, leg, stands, up);
  float gain = push > 0 && carried > 0 ? Clamp(swingFar(push, carried) - behind, 0.0f, stride) : stride;
  Vec3 right = flat(rightNow(rig), up).NormalizedOr(Vec3::sZero());
  float across = way.Dot(right) * signOf(legSide(rig.reflexes, leg));
  return across < 0 ? gain * std::sqrt(std::max(1 - across * across, 0.0f)) : gain;
}

/// Whether its stumble goes on with the step `plan` of leg `k` to catch `xi`, the `run`-th in a row
/// that does not gain on its capture point (`ungainedWith`), that point `out` past its soles and the
/// step's foot down `wait` seconds from now: no more of them than `step.most`, and that point within
/// what the steps its legs take in turn from this one could catch, each doing what its leg can in
/// that step's time (T, the time the leg it leaves the body on bears it: `planStep`) — this one
/// from where its foot leaves, the next of the other leg from as far behind as this one set its
/// foot past it, and so on (`gainOf`, L₁, L₂, L₃): that point runs from the soles as e^(ω·t) until
/// a foot comes down, and each step sets one its L past the last — d₁ = out·e^(ω·wait) − L₁,
/// dₙ₊₁ = dₙ·e^(ω·T) − Lₙ₊₁. A foot leaving far behind gains little, and leaves the next one leaving
/// as little behind: from the second on, legs alike, the same two L come by turns, the map of the
/// pair from d₁ to d₃ is that of every pair after, and it catches that point — d₁, d₂ or d₃ at or
/// under 0, or d₃ under d₁: each pair gains on it, and more than the last — or never: it gives up.
/// Read as every step of it this first one, each leaving as far behind, a body on calves' ends
/// shoved toward its front at 1.6 legs a second gave up as its trailing sole stood 0.55 m behind
/// the one that had caught it, after a step that had halved how far past its soles that point stood
/// (0.652 → 0.316 m) — where, its strides read whole, it caught that shove in five steps; and read
/// with strides a leg's whole reach long in `step.shortest`, it counted steps no leg carries its
/// foot through in that time.
bool goesOn(const Rig &rig, int k, int run, float out, const Pendulum &at, float wait, Vec3 xi, const Planned &plan) {
  const Reflexes &r = rig.reflexes;
  if (float(run) > rig.tuned[TUNE_STEP_MOST]) return false;
  // Its stumble's first step is always tried: a person shoved steps, whatever comes of it, and the
  // steps after it are judged on what it did (`ungainedWith`). Judged before it, a test body shoved
  // back at 2 legs a second lost its balance in the frame of the shove, no foot lifted.
  if (r.steps == 0) return true;
  const Leg &leg = r.legs[k], &stands = r.legs[1 - k];
  Vec3 up = at.up, way = flat(xi - plan.runs, up).NormalizedOr(Vec3::sZero());
  Vec3 base = stands.planted ? stands.ankle : ankleNow(rig, stands);
  float time = plan.span * plan.pace, grows = std::exp(at.omega * time);
  // This step, its foot carried over its share of its time (`carriedShare`); the next two, steps
  // of the stumble carried all theirs — each leg's push read once (`Planned::push`).
  float push = swingPush(rig, stands);
  float first = gainOf(rig, leg, stands, plan.push, flat(base - plan.from, up).Dot(way), time * plan.carried, way, up);
  float second = gainOf(rig, stands, leg, push, first, time, way, up);
  float third = gainOf(rig, leg, stands, plan.push, second, time, way, up);
  float landed = out * std::exp(at.omega * wait) - first, next = landed * grows - second;
  return landed <= 0 || next <= 0 || next * grows - third < landed;
}

/// How long, before its pace, the step `plan` of `leg` drawn back before an edge from the `asked`
/// metres to the `went` takes: as much quicker as it is shorter, no quicker than `step.shortest`
/// nor than its leg carries its foot there (`swingTime`, `Planned::push`).
float drawnSpan(const Rig &rig, const Planned &plan, float asked, float went) {
  float span = std::max(rig.tuned[TUNE_STEP_SHORTEST], plan.span * went / asked), carried = plan.pace * plan.carried;
  return carried > 0 ? std::max(span, swingTime(plan.push, went) / carried) : span;
}

}  // namespace

bool canStep(Rig &rig, Vec3 xi, Vec3 runs, const Pendulum &at, float out, StepPlans &plans) {
  const Reflexes &r = rig.reflexes;
  int k = steppingLeg(rig, xi, runs, at, -1, plans);
  if (k < 0) return false;
  if (r.acts.drawn) return true;
  const Planned &plan = planned(rig, plans, k, xi, runs, at);
  float wait = std::max(reactionOf(rig) - r.reacting, 0.0f) + plan.span * plan.pace;
  return goesOn(rig, k, ungainedWith(r, out), out, at, wait, xi, plan);
}

bool stepsInPlace(Rig &rig, Vec3 xi, Vec3 runs, const Pendulum &at, StepPlans &plans, int with) {
  int k = steppingLeg(rig, xi, runs, at, with, plans);
  // A leg in the air comes down wherever it lands: no plan is read for it.
  if (k < 0 || !rig.reflexes.legs[k].planted) return false;
  return inPlace(rig, rig.reflexes.legs[k], planned(rig, plans, k, xi, runs, at).target, at.up);
}

bool startStep(Rig &rig, Vec3 xi, Vec3 runs, const Pendulum &at, float out, StepPlans &plans, int with) {
  Reflexes &r = rig.reflexes;
  // A leg what it stands in holds past what it pulls it out with — mud — steps not (law 16): the
  // other steps; held by both, none. The leg asked for (`with`) steps or none does.
  int k = steppingLeg(rig, xi, runs, at, with, plans);
  if (k < 0) return false;
  Leg &leg = r.legs[k];
  const Planned &plan = planned(rig, plans, k, xi, runs, at);
  // A stumble goes on while its steps gain on its capture point, however many it takes: it gives up
  // after `step.most` in a row that do not, or once no steps such as this one could catch that
  // point (`goesOn`) — a body its steps only keep up with is carried on by its stance's push off the
  // ground, its pressure at the edge of the sole it stands on, faster at each step: it falls. Every
  // step counted alike, a 1.8 m body shoved toward its front at 1.6 m/s gave up after its fourth at
  // 0.3 m/s, its capture point a few centimetres past its soles, each step having halved its speed.
  // Drawn along (`Acts::drawn`), its steps follow, however many, and none is its stumble's: let go,
  // it stumbles on from the first.
  int run = ungainedWith(r, out);
  if (!r.acts.drawn && !goesOn(rig, k, run, out, at, plan.span * plan.pace, xi, plan)) return false;
  // A planted foot whose sole covers where it would land already stays (`inPlace`).
  if (inPlace(rig, leg, plan.target, at.up)) return false;
  // It leaves from where its ankle is aimed (`leavesFrom`).
  Vec3 from = plan.from, to = plan.target;
  // No step lands past a drop's edge: a shorter one before it, or none.
  if (!landing(rig, leg, from, at, to)) return false;
  r.swing = r.last = k;
  r.swingTime = 0;
  // Drawn back before an edge, it is as much quicker as it is shorter than the step asked, as its
  // leg carries its foot there (`drawnSpan`).
  float asked = flat(plan.target - from, at.up).Length(), went = flat(to - from, at.up).Length();
  r.swingSpan = (asked > went ? drawnSpan(rig, plan, asked, went) : plan.span) * plan.pace;
  // The step that answers a foot caught lifts its foot high (law 14); wary of its footing, its
  // feet go lower.
  r.swingKind = r.tripped ? Swing::Recovery : Swing::Step;
  r.swingLift = r.tripped ? rig.tuned[TUNE_TRIP_LIFT] : 1.0f;
  if (r.wary > 0) r.swingLift *= 1 + (rig.tuned[TUNE_SLIP_LIFT] - 1) * r.wary;
  r.tripped = r.felt = false;
  r.swingFrom = from;
  r.swingTo = to;
  leg.planted = false;
  r.lead = r.steps > 0 && !r.acts.drawn && r.closing < 0 ? std::min(r.lead, out) : out;
  r.ungained = r.acts.drawn ? 0 : run;
  ++r.steps;
  r.acts.stepped = true;
  r.bits |= RAGDOLL_STATUS_STUMBLING;
  // A catch opens its stance again: it closes once this one is caught (`closeStance`).
  r.closing = -1;
  r.closed = false;
  return true;
}

void soleFootprint(Rig &rig, const Leg &leg, Vec3 up, Polygon &sole) {
  footprint(rig, leg, leg.on, up, sole, false);
  // Planted, its ends read off the ground at this step: it stands at its ankle.
  if (sole.n == 0) {
    sole.at[sole.n++] = flat(leg.ankle, up);
    sole.pad = rig.parts[soleOf(leg)].radius;
  }
  hullOf(sole, up);
}

Vec3 soleMiddle(Rig &rig, const Leg &leg, Vec3 up, Polygon &sole) {
  soleFootprint(rig, leg, up, sole);
  Vec3 sum = Vec3::sZero();
  for (int i = 0; i < sole.n; ++i) sum += sole.at[i];
  return sum / float(sole.n);
}

namespace {

/// Where `leg`'s ankle stands beside its other, planted one as the pose holds the two apart: the
/// animation's ankles' offset across up, turned with the stance (`turn`), at the animation's height
/// over the level its feet stand at (`Reflexes::level`).
Vec3 besideOther(const Rig &rig, const Leg &leg, Vec3 up, Quat turn) {
  const Reflexes &r = rig.reflexes;
  const Leg &other = r.legs[1 - legSide(r, leg)];
  Vec3 ankle = ankleClip(rig, leg), apart = turn * flat(ankle - ankleClip(rig, other), up);
  return flat(other.ankle, up) + apart + up * (ankle.Dot(up) + r.level);
}

/// The stance a closing step of `leg` closes — the sole that stays, `sole`, and its own set at `to`
/// (`placedSole`) —, into `stance`, its hull; and where the capture point `xi` stands as its foot
/// comes down, `span` seconds on: through the swing that point runs as that sole alone holds it
/// (`landsAt`) — from where it touches the ground, its ends flat, none of its rounding:
/// a capsule on the ground touches it under its axis alone, a foot along the line from its heel to
/// its toes, a calf's end at one point, and its rounding stands off the ground every way, bearing
/// nothing. Read as held within its rounding every way, a closing foot left a body shoved aside
/// with its capture point 0.135 m from the middle of the sole that stays, 0.116 m its foot's radius:
/// that point ran back toward the foot in the air at 1.45 m/s, the step became a catch 0.6 to 0.9 m
/// back out, and its soles swapped sides 1 m apart four or five times. Over a foot's length, a
/// capture point stood still through a closing swing; 0.18 m across it, it ran 0.22 m away in
/// 0.15 s. That point is read as the balance reads it, a steady push's lean in it
/// (`Pendulum::pushed`), and runs from the nearest of where that sole touches itself: the push goes
/// on through the swing as the balance carries it on. Run from there moved on by that lean too, as
/// a catch's is (`runsFrom`: a push may end as its foot comes down), a point the sole that stays
/// held under a steady push read as running off it against that push by its lean grown
/// e^(ω·t) − 1, and the foot left behind could never leave.
Vec3 closedOn(const Rig &rig, const Leg &leg, const Polygon &sole, Vec3 to, Vec3 xi, const Pendulum &at, Quat turn,
              float span, Polygon &stance) {
  // Where it touches: the sole's corners, which `outside` reads with none of its rounding.
  Vec3 runs;
  outside(sole, xi, at.up, runs);
  stance = sole;
  placedSole(rig, leg, to, at.up, turn, stance);
  hullOf(stance, at.up);
  return landsAt(xi, runs, at, span);
}

/// How far past the rounding of the stance a closing step of `leg` closes, set at `to`, the capture
/// point `xi` stands as its foot comes down, `span` seconds on (`closedOn`); moving at `rate` across
/// up (m/s, where asked), the farther of that and where it lands as the ground's force goes on
/// passing where it passes now — ξ − ξ'/ω, law 1 read backward off its own motion (`openRate`):
/// what the leg that caught it still does to the body, which no sole's forecast holds. Kept down
/// till that point stood within half that sole's rounding — the pressure that brings it the rest of
/// the way within the sole —, the foot a body on calves' ends left behind, shoved back at a leg a
/// second, stood a fifth of a second after the catch 0.7 m behind it, its pelvis sinking 0.1 m.
float closedOut(const Rig &rig, const Leg &leg, const Polygon &sole, Vec3 to, Vec3 xi, const Pendulum &at, Quat turn,
                float span, const Vec3 *rate = nullptr) {
  Polygon stance;
  Vec3 lands = closedOn(rig, leg, sole, to, xi, at, turn, span, stance), nearest;
  float out = outside(stance, lands, at.up, nearest) - stance.pad;
  if (!rate) return out;
  Vec3 goes = landsAt(xi, xi - *rate / at.omega, at, span);
  return std::max(out, outside(stance, goes, at.up, nearest) - stance.pad);
}

/// How its capture point `xi` moves across `up` now, m/s, into `rate`: from where it stood at the
/// world's step before (`Reflexes::openSeen`), its stance open to a closing step then too — on a
/// floor it rides, over that floor (`Reflexes::floorVelocity`) —; `xi` kept for the next. False
/// where it was not read then — a step on its way, off its feet, its stance closed —: none is
/// known, and none is forecast from it. Its closing forecast by the sole that stays alone, the
/// 0.78 m-legged body shoved aside at 1.6 legs a second lifted the foot it left behind as the other
/// landed: braked from 1.28 to 0.42 m/s by that leg, 32° off upright — 7.4 m/s² across, past the
/// 5.7 a pendulum on its sole gives —, its capture point ran 0.45 m back where 0.14 was forecast,
/// and four catches back out followed, its soles swapping sides.
bool openRate(Reflexes &r, Vec3 xi, Vec3 up, Vec3 &rate) {
  uint32_t now = world().step;
  bool seen = r.openSeenAt + 1 == now && world().fixedStep > 0;
  Vec3 floor = (r.afoot & AFOOT_RIDES) && r.rode ? r.floorVelocity : Vec3::sZero();
  rate = seen ? flat((xi - r.openSeen) / world().fixedStep - floor, up) : Vec3::sZero();
  r.openSeen = xi;
  r.openSeenAt = now;
  return seen;
}

/// How long `leg`'s closing step to `to` takes: a step's time (`step.time`), no less than its leg
/// takes to carry its foot there from rest to rest, its muscles' `push` read so (`swingTime`,
/// `closingPush`).
float closingSpan(const Rig &rig, const Leg &leg, float push, Vec3 to, const Pendulum &at) {
  float span = stepSpan(rig, at.omega);
  return std::max(span, swingTime(push, flat(to - leg.ankle, at.up).Length()));
}

/// Where `leg`'s closing step sets its ankle: its place beside the other (`besideOther`, turned with
/// the stance, `turn`), within its reach (`stepReach`) — never carried toward where the capture
/// point lands: a closing step sets the stance as the pose holds it, and leaves only once the
/// stance there holds that point (`closeStance`); where it would not as its foot comes down, the
/// step is that catch (`followClosing`). Carried toward where that point would land past that
/// stance, the foot a body on calves' ends left behind, shoved toward its front at a leg a second,
/// came down 4 cm before the one that had caught it; on feet shoved aside, 6 cm wide of its place,
/// that point running on past it: each was followed by a step back of 0.35 to 0.38 m.
Vec3 closingPlace(const Rig &rig, const Leg &leg, Vec3 up, Quat turn) {
  Vec3 to = besideOther(rig, leg, up, turn), hip = flat(nowAt(rig.parts[leg.thigh], rig.parts[leg.thigh].joint), up);
  Vec3 moved = flat(to, up) - hip;
  float reach = stepReach(rig, leg, up);
  if (moved.Length() > reach) moved = moved.Normalized() * reach;
  return hip + moved + up * to.Dot(up);
}

/// Where `leg`'s closing step, leaving now, sets its ankle, its time into `span`: its place beside
/// the other (`closingPlace`, turned with the stance, `turn`), as far as its leg swings its foot in
/// that time from rest to rest (`withinSwing`, `closingPush`) — a step's time, no less than its leg
/// takes to carry its foot there (`closingSpan`). What its leaving is judged on (`closedOut`) and
/// where it goes are one.
Vec3 closingTarget(const Rig &rig, const Leg &leg, const Pendulum &at, Quat turn, float &span) {
  Vec3 to = closingPlace(rig, leg, at.up, turn);
  float push = closingPush(rig, leg);
  span = closingSpan(rig, leg, push, to, at);
  return withinSwing(push, leg.ankle, to, span, at.up);
}

/// Starts the closing step of `rig`'s leg `k` to `to` over `span` seconds (`Swing::Closing`): before
/// a drop's edge none (`landing`) — its stance stands as it is, closed. Else its stance is closed once
/// it stands as the pose holds it (`nameClosing`): one left wider — the foot short of its place,
/// past its reach (`closingPlace`) — the other foot closes in turn, foot after foot. Its way leaves
/// from where its ankle stands, no lower than its plant (`Leg::ankle`): a foot left behind rolls
/// onto its toes as the body goes on over the other, its heel and ankle up and on over its toes
/// (`aimOnToes`), and its way is counted from where its ankle is. Counted from under that ankle,
/// its first aims pressed its toes into the ground they leave as its way began: a footed body
/// shoved harder lifted the ankle of the foot it left behind 3.3 cm over its plant and aimed it
/// 2.9 cm under that, its toes 1.1 cm into the ground, pitched 0.35 to 0.65 rad down, dragged it
/// 0.13 m before its sole was 2 cm up. Counted from behind it, at its plant, they drew it back as
/// its way began: that ankle 8 mm on along its way, they took it back at 0.11 m/s, and its toes,
/// 1.1 cm in the ground, went 5 mm back.
void leaveClosing(Rig &rig, int k, Vec3 to, float span, const Pendulum &at) {
  Reflexes &r = rig.reflexes;
  Leg &leg = r.legs[k];
  if (!landing(rig, leg, leg.ankle, at, to)) {
    r.closed = true;
    r.closing = -1;
    return;
  }
  r.swing = r.last = k;
  r.swingTime = 0;
  r.swingSpan = span;
  r.swingKind = Swing::Closing;
  // The step that answers a foot caught lifts its foot high (law 14), the closing one as any.
  r.swingLift = r.tripped ? rig.tuned[TUNE_TRIP_LIFT] : 1.0f;
  r.tripped = r.felt = false;
  Vec3 ankle = ankleNow(rig, leg);
  r.swingFrom = ankle + at.up * std::max((leg.ankle - ankle).Dot(at.up), 0.0f);
  r.swingTo = to;
  leg.planted = false;
}

/// Names the foot `rig`'s stumble left behind to close its stance (`Reflexes::closing`): the one
/// that did not take its last step — the body comes onto the foot that caught it, which stays where
/// it stands. False, none named, where that foot's sole stands over its place beside the other
/// already (`besideOther`, turned with the stance, `turn`; `soleCovers`): its stance stands as the
/// pose holds it (`Reflexes::closed`). A foot named is aimed rolled on its toes from then
/// (`aimOnToes`), its aims starting at rest (`Leg::anchored`). Named as the foot farther from the
/// capture point, the one that caught it was at times brought back to the other: stopped by a
/// face, a stepping ankle came back from it at 2.5 m/s.
bool nameClosing(Rig &rig, Vec3 up, Quat turn) {
  Reflexes &r = rig.reflexes;
  int k = r.last == 0 ? 1 : 0;
  Leg &leg = r.legs[k];
  if (soleCovers(rig, leg, leg.ankle, besideOther(rig, leg, up, turn), up)) {
    r.closed = true;
    return false;
  }
  // A foot's aims roll it on its toes from this step (`aimOnToes`): they start there at rest.
  if (leg.foot >= 0) leg.anchored = true;
  r.closing = k;
  return true;
}

/// Moves the closing step on its way on (`Swing::Closing`): over its first `step.retarget`, its
/// target follows its place beside the other as the stance turns (`closingPlace`), no farther from
/// where it left than its leg swings its foot in its time (`withinSwing`); and where the stance it
/// closes there would leave the capture point `xi` past its rounding, as its foot comes down in
/// what is left of its swing (`closedOut`) — that point runs on through the swing as the body goes,
/// not as it was forecast as the foot left —, by more than its trunk brings back (`held`) and
/// `step.slack` — a catch, as the balance reads one (`balance`), the moment it landed —, it is that
/// catch (`startStep`): taken anew from where its foot is aimed, that point running from the sole
/// that stays. Refused — no step before a drop's edge, a stumble given up —, it goes on.
void followClosing(Rig &rig, Vec3 xi, float held, const Pendulum &at, Quat turn) {
  Reflexes &r = rig.reflexes;
  const Leg &leg = r.legs[r.swing];
  Polygon sole;
  soleFootprint(rig, r.legs[1 - r.swing], at.up, sole);
  float left = r.swingSpan - r.swingTime, slack = rig.tuned[TUNE_STEP_SLACK];
  if (r.swingTime < rig.tuned[TUNE_STEP_RETARGET] * r.swingSpan) {
    Vec3 to = withinSwing(swingPush(rig, leg), r.swingFrom, closingPlace(rig, leg, at.up, turn), r.swingSpan, at.up);
    if (landing(rig, leg, r.swingFrom, at, to)) r.swingTo = to;
  }
  if (closedOut(rig, leg, sole, r.swingTo, xi, at, turn, left) <= held + slack) return;
  float out;
  Vec3 runs = runsFrom(sole, xi, at, true, out);
  StepPlans plans;
  startStep(rig, xi, runs, at, out, plans, r.swing);
}

/// The share of its way across up the swinging ankle of `rig`'s step, `leg`'s, has gone: how far it
/// stands along that way from where it left (`Reflexes::swingFrom`), over the whole of it — past
/// where it lands (`Reflexes::swingTo`), all; behind where it left, none; a way of none, all. Read
/// as all of it less what was left from that ankle to where it lands, a foot carried past its
/// landing read as lagging it, and was held up: on feet at an edge, a step drawn back before it set
/// its toes 2.5 cm past the edge.
float wayOver(const Rig &rig, const Leg &leg, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  Vec3 way = flat(r.swingTo - r.swingFrom, up);
  float whole = way.LengthSq();
  return whole > 0 ? Clamp(flat(ankleNow(rig, leg) - r.swingFrom, up).Dot(way) / whole, 0.0f, 1.0f) : 1.0f;
}

/// The share of its way by which the swinging ankle of `rig`'s step, `leg`'s, is set down at the
/// share `s` of its time: what it has gone of its way (`wayOver`) while that ankle goes on along it —
/// a foot that lags as it goes is held up till it comes over where it lands —; going on along it no
/// more — what stands in its way holds it —, its time too, whichever is further: it comes down where
/// it was stopped as its time runs out. Held up by its way alone, the stepping foot of a body shoved
/// at a face, stopped by it, came down 0.48 s after it rose — its step's time 0.3 s — and was kicked
/// back from the face at 2.3 m/s.
float setDown(const Rig &rig, const Leg &leg, float s, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  Vec3 going = speedAt(rig.parts[leg.calf], ankleNow(rig, leg));
  float over = wayOver(rig, leg, up);
  return going.Dot(flat(r.swingTo - r.swingFrom, up)) > 0 ? over : std::max(over, std::min(s, 1.0f));
}

/// Ends the way of `rig`'s closing step (`Swing::Closing`), `leg`'s, at the share `s` of its time,
/// where its ankle has come over where it lands before its time (`wayOver`): what is left of its
/// way is none — it leaves from where it lands (`Reflexes::swingFrom`) —, its aim stands there, set
/// down on it (`liftAt`), and its leg's aims start there anew at this step, moving as its body
/// moves (`Leg::anchored`, `anchorLegs`): where its foot stands and where its aim stands are read
/// at the same instant, and the aim no longer runs on along a way its foot has gone. It still comes
/// down by its time, as its sole touches (`comesDown`). A step from rest to rest comes to rest at
/// its place however its hold follows its aim. Carried on its way to the end of its time, a body on
/// calves' ends shoved toward its front at a leg a second closed 0.83 m in 0.27 s: its ankle came
/// over its place at 0.86 of its time at 3.2 m/s, 7.4 cm past its aim then, ran on 5.3 cm past its
/// place in the air, and the other foot stepped those 5.3 cm after it; on feet shoved aside, a 0.96
/// m closing came over its place at 0.86 of its time at 3.3 m/s, its sole 5 mm over the ground, and
/// came down 6.9 cm past it.
void wayEnds(Rig &rig, Leg &leg, float s, Vec3 up) {
  Reflexes &r = rig.reflexes;
  bool goes = flat(r.swingTo - r.swingFrom, up).LengthSq() > 0;
  if (r.swingKind != Swing::Closing || s >= 1 || !goes || wayOver(rig, leg, up) < 1) return;
  r.swingFrom = r.swingTo;
  leg.anchored = true;
}

/// How high over its way the swinging ankle of `rig`'s step, `leg`'s, is lifted at the share `s` of
/// its time, set down by the share `over` of its way (`setDown`): it leaves the ground by its time
/// and comes down on it by its way — held up while it is carried, as long as it lags its way as it
/// goes, and set down from above as it comes over where it lands: `step.lift` of its leg at most,
/// as many times as high as an act asks (`FeetAsk::stepLift`: dragged feet) and as its swing does
/// (`Reflexes::swingLift`). The step that answers a foot caught rises over its first `step.climb`
/// and comes down over its last, as a step up a kerb and down again: high early, over what caught
/// the other foot. Any other rises from rest by a sine's square over the first half of its time,
/// as a straight leg's knee could follow no faster, and comes down by a sine of what is left of
/// its way over the last half of it: it meets the ground at π·lift a unit of its way, as fast along
/// up as its way still goes across — a heel set down on the ground, not laid along it. A step its
/// leg's push carries all its way (`swingWay`) lands at 2/T a unit of it, T its time, so at
/// 2π·lift/T along up: some 1.7 m/s for a 0.93 m leg lifting 0.074 m in a 0.28 s step, which the
/// ground meets along up and takes nothing of across; a closing step's way ends at rest
/// (`closingWay`), and its foot comes down at rest. A foot at rest along up while its way still
/// goes skims the ground over the last of it, whatever its shape — brought to rest over the last
/// hundredths of its way, it crosses them within a world's step, faster than its hold follows its
/// aim (`muscle.frequency`) —, and its hold lays it there late: set down by a sine's square, 0.10
/// of its lift at 0.9 of its way (0.31 by a sine), 0.02 at 0.95 (0.16), a walk's foot touched the
/// ground at 1.2 to 2.9 m/s still carried, its hold stopped it, and its walk lost 6 to 10 N·s a
/// landing. Set down by its time alone, a test body's foot asked a 0.75 m catch lagged its way
/// 0.19 m as its time ran out, came down on the ground short of where it landed, and slid those
/// 0.19 m there, its sole within 1.6 cm of the ground.
float liftAt(const Rig &rig, const Leg &leg, float s, float over) {
  const Reflexes &r = rig.reflexes;
  float climbs = rig.tuned[TUNE_STEP_CLIMB], rises, sets;
  if (r.swingKind == Swing::Recovery) {
    rises = smooth(s / climbs);
    sets = 1 - smooth((over - (1 - climbs)) / climbs);
  } else {
    rises = Square(std::sin(JPH_PI * std::min(s, 0.5f)));
    sets = std::sin(JPH_PI * std::min(1 - over, 0.5f));
  }
  float lift = rig.tuned[TUNE_STEP_LIFT] * (r.acts.live.any() ? r.acts.feet.stepLift : 1.0f) * legOf(leg);
  return lift * std::min(rises, sets) * r.swingLift;
}

/// How much higher than its lift (`liftAt`), `lift` at this step, the swinging ankle of `rig`'s
/// step, `leg`'s, is raised along `up`: as far as its sole hangs now under where the animation
/// holds it under that ankle (`ankleOver`) — a foot left far behind, its toes pitched down —, by
/// the share of its lift risen then: its sole, not its ankle alone, leaves the ground as its lift
/// asks, from rest, and comes down flat as its lift is set down; none where its lift is none
/// (`FeetAsk::stepLift`: dragged feet). Lifted at its ankle alone, a footed body shoved harder
/// dragged its toes all the 0.67 m of its closing step — its ankle rose 6.4 cm, its sole never 1
/// cm, pitched 0.41 to 0.58 rad toes down —; on calves' ends, the catch after a row's first,
/// leaving as the first landed, its way 1.16 m, kept its sole's lowest point within 2 cm of the
/// ground 0.2 s, its ankle 5.6 cm up, its pelvis 0.3 m low. None in a walk (`walking`): a walk
/// leaves no foot behind — each lands behind where its capture point comes to by what keeps it at
/// its pace (`walkBehind`), within the stride its legs carry (`walkCarried`), and the next leaves
/// from there —, so what its sole hangs under its ankle as it swings is its own gait's, its shin
/// tilted and its foot rolled over its toes by its stride, some millimetres where a foot left
/// behind hangs 5 to 10 cm. Raised by that hang too, a crowd body walking its way alone turned its
/// trunk as under a press (`Reflexes::pressed`).
float toesHung(const Rig &rig, const Leg &leg, float lift, Vec3 up) {
  float most = liftAt(rig, leg, 0.5f, 0.5f);
  if (most <= 0 || walking(rig.reflexes)) return 0.0f;
  float hangs = ankleNow(rig, leg).Dot(up) - ankleOver(rig, leg, up) - lowestNow(rig.parts[soleOf(leg)], up);
  return std::max(hangs, 0.0f) * lift / most;
}

/// Whether the swinging `leg`, its step's time over, comes down at this step: its sole touches where
/// it stands once down, its ankle at `down` (`onGround`: on the ground under it, as far over it as
/// the soles it stood on stood, `Reflexes::clear`) — its lowest point now (`lowestNow`) no higher
/// than its sole's there, as the animation holds it under that ankle (`ankleOver`), by more than
/// the world's contact distance (`mSpeculativeContactDistance`: what the world meets a contact
/// within) —, any body alike, on feet or on calves' ends; still in the air, once as long past that
/// time as its leg takes to swing its foot to where its step lands from where it is (`swingTime`) —
/// held up short of it, it comes down where it is. Planted by the clock with its sole still up, a
/// foot read nothing under it and was the one in the air to step again (`chooseLeg`): shoved aside
/// at 1.6 legs a second, a body on calves' ends planted its first catch a frame before its sole came
/// down, stepped that leg again 0.11 m, and its knees gave way. Read as ground within `body.touchGap`
/// under the sole, it was false both ways: a body on calves' ends, whose soles stood 5 cm over the
/// ground as its animation held them, read none to the end of its swing, its ankle 1 cm under where
/// it had left; a cooked foot hanging toes down read ground all its swing, its ankle 5.5 cm up.
bool comesDown(const Rig &rig, const Leg &leg, Vec3 down, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  if (lowestNow(rig.parts[soleOf(leg)], up) <= down.Dot(up) - ankleOver(rig, leg, up) + contactDistance()) return true;
  return r.swingTime - r.swingSpan >= swingTime(swingPush(rig, leg), (r.swingTo - ankleNow(rig, leg)).Length());
}

/// Names anew the foot that closes `rig`'s stance (`Reflexes::closing`) where its weight goes back
/// over it: its centre moving toward that foot faster than it stands steady
/// (`balance.steadySpeed`) — pushed back off a wall its hands stopped it on, or come back past
/// where it stopped —, the other, the foot it now leaves behind (`leftBehind`), closes on it, and
/// the one its weight comes back to stays. Kept named, a body staggered into a wall a step and an
/// arm off, its arms pushing it back off it, took the named foot's catch 0.25 m farther back, its
/// other foot 1.2 m ahead, and its knees gave way. Only a stance its feet stand wider in than the
/// pose holds them apart leaves a foot behind: in one narrower — a closing foot come down past its
/// place, toward the other —, the foot behind would go back to its place, away from the foot its
/// weight goes over, against the way it goes; the foot named closes it, out along that way.
/// Renamed there, a body on feet shoved aside at a leg a second, its closing foot down 7 cm past
/// its place, stepped that same foot 7 cm back against the shove.
void renameClosing(Rig &rig, const Pendulum &at) {
  Reflexes &r = rig.reflexes;
  bool rides = (r.afoot & AFOOT_RIDES) && r.rode;
  Vec3 moving = flat(rides ? r.velocity - r.floorVelocity : r.velocity, at.up);
  float steady = rig.tuned[TUNE_BALANCE_STEADY_SPEED];
  if (moving.LengthSq() <= steady * steady) return;
  // Its planted ankles no farther apart than the animation holds them: no foot left behind.
  float stands = flat(r.legs[0].ankle - r.legs[1].ankle, at.up).LengthSq();
  if (stands <= flat(ankleClip(rig, r.legs[0]) - ankleClip(rig, r.legs[1]), at.up).LengthSq()) return;
  if (int behind = leftBehind(rig, at, moving); behind >= 0 && behind != r.closing) {
    // Its feet's aims change at this step, the one named rolled on its toes, the other as planted
    // (`aimOnToes`): they start where they are aimed, at rest.
    for (Leg &leg : r.legs) leg.anchored = leg.anchored || leg.foot >= 0;
    r.closing = behind;
  }
}

/// Carries the swinging ankle of `rig`'s step, `leg`'s — its aim at this step (`Leg::ankle`) —,
/// round the other planted leg: beside it, out to its own side as far as the two legs stand apart
/// there (`besideApart`), back on its way once past it — the foot goes round the leg, as a person's
/// does, not through it. None for a step an act asks of its feet (`FeetAsk`: in line on a beam, a
/// walk's own place), nor for a foot caught (`Swing::Lowered`: it comes down where it was stopped),
/// nor for one that left from the far side of that ankle: it goes back the way it came. Carried
/// straight to its landing, a footed test body shoved back at a leg a second brought its legs
/// within the world's contact distance of each other through its second step — its feet touching,
/// its shins within a millimetre.
void roundOther(const Rig &rig, Leg &leg, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  int s = legSide(r, leg);
  const Leg &other = r.legs[1 - s];
  if (!other.planted || r.swingKind == Swing::Lowered || (r.acts.live.any() && r.acts.feet.asked)) return;
  Vec3 out = sideOut(rig, s, up), base = flat(other.ankle, up), aim = flat(leg.ankle, up);
  if ((flat(r.swingFrom, up) - base).Dot(out) < 0) return;
  float shortfall = besideApart(rig, leg, other, aim, out, up) - (aim - base).Dot(out);
  if (shortfall > 0) leg.ankle += out * shortfall;
}

}  // namespace

float swingDone(const Rig &rig) {
  const Reflexes &r = rig.reflexes;
  if (r.swingKind == Swing::Closing) return closingWay(r.swingTime / r.swingSpan);
  float carried = carriedShare(rig, r.swingKind);
  return swingWay((r.swingTime / r.swingSpan - (1 - carried)) / carried);
}

void closeStance(Rig &rig, Vec3 xi, float held, const Pendulum &at, Quat turn) {
  Reflexes &r = rig.reflexes;
  // A step on its way is its own — a closing one keeps its leg named till it lands (`swingStep`),
  // its target following its place beside the other, unless it becomes the catch
  // (`followClosing`).
  if (r.swing >= 0) {
    if (r.swingKind == Swing::Closing) followClosing(rig, xi, held, at, turn);
    return;
  }
  bool open = r.steps > 0 && !r.closed && r.legs[0].planted && r.legs[1].planted && !r.edged;
  if (!open) {
    r.closing = -1;
    return;
  }
  // How its capture point moves, read at every step its stance stands open (`openRate`).
  Vec3 rate;
  bool seen = openRate(r, xi, at.up, rate);
  // Named at once, the body still moving onto the foot that caught it: its weight goes on over that
  // foot as its own speed carries it there. Named once it had come to rest between its feet, a
  // 1.8 m body shoved toward its front at a leg a second was first brought to a stop half a stride
  // short of the foot that caught it, then carried back onto it from rest, the foot it left behind
  // 0.7 m back all that while: its pelvis sank 0.4 m, held there half a second.
  if (r.closing < 0 && !nameClosing(rig, at.up, turn)) return;
  // Its weight gone back over the foot named, the other closes instead (`renameClosing`).
  renameClosing(rig, at);
  // It leaves once the sole that stays bears the body alone through its swing: its capture point,
  // running from where that sole touches the ground, comes down within the rounding of the stance it
  // closes, its foot set at its place beside the other (`closedOut`, `closingTarget`), in a step's
  // time and no less than its leg takes to carry its foot there (`closingSpan`) — no foot lifted
  // while the body tips onto it further than that stance holds it —, and as that point moves now as
  // well, read since the step before (`openRate`): the body come to rest on the sole that stays
  // first (`closingOver`), then the other foot comes. Till then it stays down, and the stance brings
  // its weight over the other (`balance`). Shoved aside at a leg a second, a body on feet closed
  // 0.95 m in 0.28 s, its capture point came to stand 0.11 m behind both soles as that foot came
  // down, and it stepped back. Judged with its foot at its place beside the other where its step's
  // time did not take it there, a body on calves' ends shoved toward its front at a leg a second kept
  // the foot it left behind down 0.32 s, its capture point within its soles all along, till its
  // knees could keep it down no longer: a catch then strode that foot 0.79 m, 0.2 m past its centre,
  // and it tipped back. Its capture point's motion not read yet, none of it is worked out.
  if (!seen) return;
  Polygon sole;
  soleFootprint(rig, r.legs[1 - r.closing], at.up, sole);
  float span;
  Vec3 to = closingTarget(rig, r.legs[r.closing], at, turn, span);
  if (closedOut(rig, r.legs[r.closing], sole, to, xi, at, turn, span, &rate) > 0) return;
  leaveClosing(rig, r.closing, to, span, at);
}

int leftBehind(const Rig &rig, const Pendulum &at, Vec3 moving) {
  const Reflexes &r = rig.reflexes;
  if (r.swing >= 0 || !r.legs[0].planted || !r.legs[1].planted) return -1;
  int s = flat(r.legs[0].ankle - r.legs[1].ankle, at.up).Dot(moving) < 0 ? 0 : 1;
  return flat(r.legs[s].ankle - at.centre, at.up).Dot(moving) < 0 ? s : -1;
}

bool closeBehind(Rig &rig, Vec3 xi, Vec3 runs, const Pendulum &at, float out, Vec3 moving, Quat turn, StepPlans &plans) {
  Reflexes &r = rig.reflexes;
  int behind = leftBehind(rig, at, moving);
  if (behind < 0) return false;
  // An act on its feet asks its own steps of them (`FeetAsk`): the foot it left behind takes its
  // walk's next (`startStep`).
  if (r.acts.live.any() && r.acts.feet.asked) return startStep(rig, xi, runs, at, out, plans, behind);
  r.closing = behind;
  float span;
  Vec3 to = closingTarget(rig, r.legs[behind], at, turn, span);
  leaveClosing(rig, behind, to, span, at);
  return r.swing == behind;
}

void swingStep(Rig &rig, Vec3 xi, Vec3 runs, const Pendulum &at, float dt) {
  Reflexes &r = rig.reflexes;
  Leg &leg = r.legs[r.swing];
  // Held back by what stands in its way, its foot is caught: it comes down where it was stopped
  // (`ragdollGround.cpp`), and is aimed nowhere else — felt for once a swing.
  if (!r.felt && r.swingKind != Swing::Lowered) catchSwing(rig, leg, at);
  float s = (r.swingTime += dt) / r.swingSpan, climbs = rig.tuned[TUNE_STEP_CLIMB];
  // A closing foot come over its place before its time goes no farther along its way (`wayEnds`).
  wayEnds(rig, leg, s, at.up);
  // Its target follows the capture point for the first `step.retarget` of the step: where it
  // stands as the foot comes down, in what is left of the step (`landsAt`), no farther from where
  // it left than its leg carries its foot in the time it carries it (`withinSwing`,
  // `carriedShare`). A closing step's follows its place beside the other as the stance turns
  // (`closingPlace`, `followClosing`), not the point itself.
  if (s < rig.tuned[TUNE_STEP_RETARGET] && r.swingKind != Swing::Lowered && r.swingKind != Swing::Closing) {
    bool reached;
    Vec3 way, aimed = aimedFor(rig, leg, xi, runs, at, r.swingSpan - r.swingTime, r.swingSpan, way);
    Vec3 to = placed(rig, leg, aimed, way, at, reached);
    to = withinSwing(swingPush(rig, leg), r.swingFrom, to, r.swingSpan * carriedShare(rig, r.swingKind), at.up);
    if (landing(rig, leg, r.swingFrom, at, to)) r.swingTo = to;
  }
  // Its foot leaves the ground by its time and comes down on it by its way, from above as it comes
  // over where it lands — stopped, by its time too (`liftAt`, `setDown`) —, its sole lifted, not
  // its ankle alone (`toesHung`).
  float over = setDown(rig, leg, s, at.up), lift = liftAt(rig, leg, s, over);
  lift += toesHung(rig, leg, lift, at.up);
  // Up a kerb its foot rises to the landing's height early, over its first `step.climb` of its time,
  // down one it comes down late, over the last of its way: it crosses the edge above the higher
  // side. Across up it goes the way its leg's push carries it, from rest and gathering speed all
  // along — the step that closes its stance from rest to rest (`swingDone`); the step that answers
  // a catch lifts its foot before it carries it on, from half its rise: what caught the other may
  // stand at its toes.
  Vec3 span = r.swingTo - r.swingFrom;
  float climb = span.Dot(at.up), climbed = climb > 0 ? smooth(s / climbs) : smooth((over - (1 - climbs)) / climbs);
  leg.ankle = r.swingFrom + flat(span, at.up) * swingDone(rig) + at.up * (climb * climbed + lift);
  // Beside the other planted leg, its foot goes round it (`roundOther`).
  roundOther(rig, leg, at.up);
  if (s < 1) return;
  // It stands where its foot came down — one stopped short of its landing is not dragged on to
  // it; asked the way its leg goes, it comes down where it was aimed —, on the ground there: before
  // a kerb it did not climb it stands on the road, not in the air at the kerb's height. Come down
  // on none — past an edge —, it stands on its other foot.
  // Its sole still in the air, its ankle stays aimed where it lands till it comes down
  // (`comesDown`). What it came down on is what it stands on (`meetGround`).
  bool found;
  Met ground;
  Vec3 down = onGround(rig, leg, r.swingTo + flat(ankleNow(rig, leg) - r.swingTo, at.up), at.up, found, &ground);
  if (found && !comesDown(rig, leg, down, at.up)) return;
  r.swing = r.closing = -1;
  if (!found) return letGo(leg, ankleNow(rig, leg), r.own);
  plant(rig, leg, down, at.up);
  meetGround(rig, leg, ground, at.up);
  if (leg.foot >= 0) leg.footTurn = rig.parts[leg.foot].atTurn;
  // What its new ground asks of the step, read at once (`plantFeet` reads it anew at the next).
  r.afoot |= afootOf(rig, leg);
  if (!leg.ground.body.IsInvalid()) r.holds = std::min(r.holds, r.soleHolds[legSide(r, leg)]);
}

}  // namespace trillion
