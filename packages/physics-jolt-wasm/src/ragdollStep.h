// What the balance stands on and how it steps (`ragdollStep.cpp`, `ragdollReflexes.h` control law
// 1): the convex polygon of the planted feet, and a leg's step out to the capture point when it
// leaves them (`ragdollBalance.cpp`).
#pragma once

#include "ragdollShared.h"

#include <limits>

namespace trillion {

/// A convex polygon across up: its corners, flat, counter-clockwise about up — as many as two soles'
/// rims give at most (`rimFootprint`) —; its rounding.
struct Polygon {
  static constexpr int MOST = 16;
  JPH::Vec3 at[MOST];
  int n = 0;
  float pad = 0;
};

/// `poly`'s corners reduced to their convex hull, counter-clockwise about `up` (gift wrapping:
/// a few points).
void hullOf(Polygon &poly, JPH::Vec3 up);
/// How far the flat point `p` lies outside `poly` (0 inside), and its nearest point of it.
float outside(const Polygon &poly, JPH::Vec3 p, JPH::Vec3 up, JPH::Vec3 &nearest);

/// What a step reads: the centre of mass and the animation's, across up; the pendulum's rate, and
/// the pull of gravity on the body, m/s² — the share its acts leave it (`Acts::weigh`).
struct Pendulum {
  JPH::Vec3 up, centre, clipCentre;
  float omega, pull;
};

/// The ankle of `leg`: its calf's far end, now and where the animation holds it.
inline JPH::Vec3 ankleNow(const Rig &rig, const Leg &leg) { return nowAt(rig.parts[leg.calf], rig.parts[leg.calf].tip); }
inline JPH::Vec3 ankleClip(const Rig &rig, const Leg &leg) { return clipAt(rig.parts[leg.calf], rig.parts[leg.calf].tip); }

/// The part a leg stands on: its foot, else its calf.
inline int soleOf(const Leg &leg) { return leg.foot >= 0 ? leg.foot : leg.calf; }

/// Whether part `i` of `rig` stays where its leg stands: the sole of a planted leg.
inline bool fixedPart(const Rig &rig, int i) {
  int s = rig.parts[size_t(i)].leg;
  return s >= 0 && rig.reflexes.legs[s].planted && i == soleOf(rig.reflexes.legs[s]);
}

/// Whether `rig` has two legs, each down to its shin — a thigh and a calf a side, found at the make
/// (`ragdollReflexes.h` law 13) —: what its balance and the acts on its feet stand on, and what a
/// mantle and a ladder climb with; with none, it is passive (`Rig::passive`, read once).
inline bool twoLegs(const Rig &rig) { return rig.passive == 0; }
/// Whether `rig` has two arms, each down to its forearm, found at the make: what the acts by both
/// hands and on the ground (a rise, a crawl, a carry) work with.
inline bool twoArms(const Rig &rig) { return rig.reflexes.arms[0].lower >= 0 && rig.reflexes.arms[1].lower >= 0; }

/// `leg`'s side in `r` (0 the left, 1 the right): the other is `r.legs[1 - legSide(r, leg)]`.
inline int legSide(const Reflexes &r, const Leg &leg) { return &leg == &r.legs[0] ? 0 : 1; }
/// `leg`'s length from its hip to its ankle, metres.
inline float legOf(const Leg &leg) { return leg.upper + leg.lower; }
/// The legs' mean length, from hip to ankle.
inline float legLength(const Reflexes &r) { return 0.5f * (r.legs[0].upper + r.legs[0].lower + r.legs[1].upper + r.legs[1].lower); }

/// The rate its pendulum falls at, 1/s (law 1), its centre of mass `height` over its soles under a
/// pull of `pull`: ω = √(pull / h), h no less than a quarter of its legs.
inline float omegaOf(const Reflexes &r, float height, float pull) { return std::sqrt(pull / std::max(height, 0.25f * legLength(r))); }

/// The lowest point along `up` of `part` placed at `position`, `turn`: its capsule's lower end
/// less its radius.
inline float lowest(const RagdollPartState &part, JPH::Vec3 position, JPH::Quat turn, JPH::Vec3 up) {
  return std::min((position + turn * part.endA).Dot(up), (position + turn * part.endB).Dot(up)) - part.radius;
}
/// The lowest point along `up` of `part` where it stands now (`lowest`).
inline float lowestNow(const RagdollPartState &part, JPH::Vec3 up) { return lowest(part, part.now, part.nowTurn, up); }

/// The lowest sole of `rig` along `up`, where it stands now or (`clip`) where the animation holds
/// it — its pelvis's height there with no leg found.
inline float solesLowest(const Rig &rig, JPH::Vec3 up, bool clip) {
  float low = 1e9f;
  for (const Leg &leg : rig.reflexes.legs) {
    if (leg.calf < 0) continue;
    const RagdollPartState &sole = rig.parts[soleOf(leg)];
    low = std::min(low, clip ? lowest(sole, sole.at, sole.atTurn, up) : lowestNow(sole, up));
  }
  const RagdollPartState &pelvis = rig.parts[rig.reflexes.pelvis];
  return low < 1e8f ? low : (clip ? pelvis.at : pelvis.now).Dot(up);
}
/// The lowest sole of `rig` along `up` where it stands now (`solesLowest`).
inline float feetHeight(const Rig &rig, JPH::Vec3 up) { return solesLowest(rig, up, false); }
/// The lowest sole of `rig` along `up` where the animation holds it (`solesLowest`): what its
/// stance's level is counted from (`Reflexes::level`).
inline float clipFeetHeight(const Rig &rig, JPH::Vec3 up) { return solesLowest(rig, up, true); }

/// How high the animation holds `leg`'s ankle over its sole's lowest point, along `up`: where its
/// ground is looked for from.
inline float ankleOver(const Rig &rig, const Leg &leg, JPH::Vec3 up) {
  const RagdollPartState &sole = rig.parts[soleOf(leg)];
  return ankleClip(rig, leg).Dot(up) - lowest(sole, sole.at, sole.atTurn, up);
}

/// Plants `leg`, its ankle at `ankle`: its sole's lowest point where the animation holds it under
/// that ankle (`Leg::plantLow`), its aims anchored there at this step (`Leg::anchored`), still on
/// what it stands on (`Leg::slide`).
inline void plant(const Rig &rig, Leg &leg, JPH::Vec3 ankle, JPH::Vec3 up) {
  leg.planted = leg.anchored = true;
  leg.ankle = ankle;
  leg.plantLow = ankle.Dot(up) - ankleOver(rig, leg, up);
  leg.slide = JPH::Vec3::sZero();
}

/// What planted `leg`'s ground asks of `rig`'s step (`Reflexes::afoot`): it moves, or its foot lies
/// on a slope — as far as a foot is laid on one (`slip.slope`; none as made).
inline uint8_t afootOf(const Rig &rig, const Leg &leg) {
  bool laid = !leg.ground.level && leg.foot >= 0 && rig.tuned[TUNE_SLIP_SLOPE] > 0;
  return uint8_t((leg.ground.moves ? AFOOT_RIDES : 0) | (laid ? AFOOT_SLOPE : 0));
}

/// Lets go of `leg`, its ankle at `from`, the body's own centre at `own`: it leaves there from
/// rest, carried with the body — a thrown body's legs are neither held back nor whipped after
/// it —, its aims anchored there at this step (`Leg::anchored`), and comes to hang under it
/// (`Leg::loose`, `Leg::hang`).
inline void letGo(Leg &leg, JPH::Vec3 from, JPH::Vec3 own) {
  leg.planted = false;
  leg.anchored = true;
  leg.loose = from - own;
  leg.hang = 0;
}

/// The ends of `leg`'s sole that stand on the ground, as bits (1 `endA`, 2 `endB`; 0: it does not
/// touch): the sole within `body.touchGap` of the height it was planted at — the animation's, for a
/// leg not planted yet —, and each of its capsule's ends within its radius of the lower one that
/// has ground under it nearer than the sole is thick. A foot swung out over a drop stands on
/// nothing, nor does one the animation holds up; one it holds a little over the ground — a calf
/// that ends at its ankle — stands as it is held, `gap`, where asked, taking how far over it,
/// when less than it held. With no `gap` asked, a planted sole's end on ground proved under it
/// (`Leg::proved`) stands there with no cast; on a floor that moves (`Met::moves`), one still where
/// it was cast for in that floor's own frame stands as it was found, however the floor goes, and
/// one moved on it is cast for. What the last end a cast met stands on is what the sole stands on
/// (`meetGround`) — with `gap` asked, or as a planted sole's end was looked for anew: moved on, or
/// what stands still changed.
uint32_t standsOn(const Rig &rig, const Leg &leg, JPH::Vec3 up, float *gap = nullptr);
/// Whether ground stands under `leg`'s sole (its shin found): the lower end of its foot, else of its
/// shin, its lowest point under `under` along `up` (none: wherever it is), and what the ragdoll
/// collides with within `body.touchGap` under that point (`castScene`) — cast for only when that low;
/// `ground`, where asked, what it met (`Met`): a bed that gives under a bounce (`ragdollActs.h` law 16).
bool groundUnder(const Rig &rig, const Leg &leg, JPH::Vec3 up, float under = std::numeric_limits<float>::infinity(),
                 Met *ground = nullptr);
/// Whether a sole of `rig` (its shin found) has ground under it (`groundUnder`), its lowest point
/// under `under` along `up`; `gives` asks for ground that gives under it (`Met::gives`): a bed it
/// lands on.
bool soleOnGround(const Rig &rig, JPH::Vec3 up, float under = std::numeric_limits<float>::infinity(), bool gives = false);
/// Adds to `poly` what stands under the rims of `leg`'s sole at the ends `on` (`standsOn`'s bits),
/// no rounding: on narrow ground, a beam (`FeetAsk::narrow`) — its casts made for a body asked to
/// balance on a beam alone, as an end comes to stand somewhere new or what stands still changes
/// (on a floor that moves, at each step it is awake): one standing still casts none.
void rimFootprint(Rig &rig, const Leg &leg, uint32_t on, JPH::Vec3 up, Polygon &poly);
/// Adds to `poly` what of `leg`'s sole stands on the ground at the ends `on` (`standsOn`'s bits):
/// the ends, its rounding no less than the sole's radius; with an act on its feet asked (`feet`)
/// on narrow ground, what stands under their rims instead (`rimFootprint`).
inline void footprint(Rig &rig, const Leg &leg, uint32_t on, JPH::Vec3 up, Polygon &poly, bool feet) {
  if (feet && rig.reflexes.acts.feet.narrow) return rimFootprint(rig, leg, on, up, poly);
  const RagdollPartState &sole = rig.parts[soleOf(leg)];
  for (int e = 0; e < 2; ++e)
    if (on & (1u << e)) poly.at[poly.n++] = flat(nowAt(sole, e ? sole.endB : sole.endA), up);
  poly.pad = std::max(poly.pad, sole.radius);
}

/// Whether a step could catch `xi`: within the stepping leg's reach, and not one too many in a
/// row — what it stands on left aside, no cast made.
bool canStep(const Rig &rig, JPH::Vec3 xi, const Pendulum &at);
/// Starts a step to catch `xi`; false when none can: too far, or too many in a row.
bool startStep(Rig &rig, JPH::Vec3 xi, const Pendulum &at);
/// Moves the step on by `dt`, its target following `xi` early on: the swinging ankle aimed on its
/// way (`Leg::ankle`), lifted and set down from rest; landed, the leg planted where its foot came
/// down on the ground — come down on none, let go of (`letGo`), the body on its other foot.
void swingStep(Rig &rig, JPH::Vec3 xi, const Pendulum &at, float dt);
/// `ankle`, where a step would put `leg`'s, set on the ground under it: as high over what stands
/// within a drop (`teeter.drop`) of it as the animation holds the ankle over its sole, and its
/// sole over the ground it stands on — a step down a kerb lands on the road, one up it on the
/// kerb —; left where it is over none (`found` false). Where a body fills the place a step up
/// would be looked for from — a wall, a table's top —, the ground is looked for from the ankle's
/// own height, and with a body there too the step goes level, to be stopped by it. `ground`, where
/// asked, what it found there (`Met`): what a foot come down there stands on.
JPH::Vec3 onGround(const Rig &rig, const Leg &leg, JPH::Vec3 ankle, JPH::Vec3 up, bool &found, Met *ground = nullptr);

// What stands under its feet (`ragdollGround.cpp`, `ragdollReflexes.h` law 14).
/// What `leg`'s sole stands on from now: `ground` (`Leg::ground`), and its grip on it
/// (`Leg::grip`) — its sole's friction as its body has it and the ground's, met as the world meets
/// two bodies; read anew for a piece other than the one it stood on — and the lean it holds there
/// across `up` (`Reflexes::soleHolds`).
void meetGround(const Rig &rig, const Leg &leg, const Met &ground, JPH::Vec3 up);
/// Reads anew what `rig`'s planted soles grip by (`Leg::grip`): a friction changed — the page's on
/// the bodies `changed` (`World::frictionChanged`: a sole on one of them, or a sole one of them),
/// or, with none given, its acts' on its parts (`act('friction')`): every sole.
void regrip(Rig &rig, const std::vector<JPH::BodyID> *changed = nullptr);
/// Forgets what stood under its feet: no catch to answer, no floor ridden, no sole sliding, no
/// footing minded, no landing rising (`Reflexes::afoot` none) — off its feet, or its balance let go
/// of.
void forgetGround(Reflexes &r);
/// Carries each planted sole of `rig` over a step of `dt` with what moves it — its own slide over
/// the ground (`Leg::slide`), a floor that moves under it — and the step on its way with the floor;
/// reads the floor's velocity, each sole's counted by what it bears, and what the body feels of its
/// acceleration (`Reflexes::floorVelocity`, `floorFelt`), and whether each floor under a sole was
/// at rest (`Leg::floorStill`). Asked only of a body that rides, slides or stands on a floor that
/// moves: on still ground that holds its soles, nothing.
void rideGround(Rig &rig, JPH::Vec3 up, float dt);
/// The ground's push `accel` (m/s², across up) on `rig`'s centre, its pressure at `pressure`, as
/// what its planted soles stand on gives it: itself while the ground's force leans off each
/// sole's ground's normal — `slip.felt` of what it asks along the ground (none as made: itself
/// always) — no further than its grip holds (`Leg::grip`) — whatever share of it the
/// sole bears, that share leans as the whole —; past it, or sliding still, that sole slides, its
/// share of the force by where the pressure stands between two planted ankles — the ground giving
/// the body that friction alone, the leg's push past it throwing the foot (`Leg::slide`) — and the
/// body grows wary of its footing (`Reflexes::wary`), calm again over `slip.calm` once none does.
JPH::Vec3 gripGround(Rig &rig, JPH::Vec3 accel, JPH::Vec3 pressure, const Pendulum &at, float dt);
/// A push `rig` gives itself off what it bears on (law 14), over one step: each part it moves given
/// an acceleration of its centre and of its turn as the force and the torque the world integrates
/// over the step — its mass, its turning inertia in the world, times them: no velocity is written
/// (`give`) —, and the opposite of what it gave them in all to the body it pushed against, where it
/// bore on it (`back`): a force through a contact, no couple of its own; only into a body that
/// gives (`Met::gives`, dynamic) — still ground takes it, and nothing is read. One is made for one
/// push: it keeps the world's body interface and step.
class PushOff {
 public:
  explicit PushOff(const Rig &rig);
  /// Gives part `i` its centre's acceleration `accel`, m/s², and its turn's `spin`, rad/s², counted
  /// in `force`: none to a part torn off or moved kinematic. A part asleep wakes as a speed written
  /// would wake it: for a push that moves it over the world's step; awake, it sleeps as Jolt sleeps
  /// it, by how far it moved over its sleep time — the push keeps no part from sleep.
  void give(int i, JPH::Vec3 accel, JPH::Vec3 spin = JPH::Vec3::sZero());
  /// Gives `against`, the body pushed against, `share` of the opposite of `force` at `at`, where it
  /// bore on it, when it gives (`Met::gives`): one asleep bears it still — it wakes as what stands on
  /// it moves.
  void back(const Met &against, JPH::Vec3 at, float share = 1) const;
  /// What it gave its parts in all, N.
  JPH::Vec3 force = JPH::Vec3::sZero();

 private:
  const Rig &rig;
  JPH::BodyInterface &bodies;
  float step;
};
/// Who pushes off the ground (`pushOffGround`): an act on its feet, or its balance's stance.
enum class Pusher : uint8_t { Act, Stance };
/// THE ONE PUSH A BODY GIVES ITSELF OFF THE GROUND (law 14): what `rig`'s legs push against it to
/// move its loaded centre (`Reflexes::loaded`) by `accel`, m/s² — its balance's centre of pressure
/// (`Pusher::Stance`), an act's dodge or run on its feet —, the ground's answer through its planted
/// soles alone: none planted, nothing. One budget a step (`Reflexes::pushed`), the stance's first:
/// with what its legs pushed already at this step, no harder than they push together (`legsMost`:
/// `roll.brake` times its weight under standard gravity as its strength and its weaker planted leg
/// leave it, shared with what it carries — what holds its weight, `pull` m/s², of that same push);
/// an act's across the ground no further than its soles' grip holds it, whatever it feels of it
/// (the lean every gripping sole holds, `Reflexes::holds`, of its weight and what the push lifts —
/// the stance's met by its soles already, `gripGround`), up off the ground its legs' alone.
/// Given to every simulated part but the planted soles and those torn off as a force by its mass
/// (`PushOff`), the acceleration they all get counted in `Reflexes::pushed` for their holds; its
/// opposite — the stance's with the weight its holds carry — pressed into each planted sole's
/// ground that gives (`Met::gives`), by the share that sole bears as `pressure` stands between them
/// (the centre of mass for an act's push), where the sole stands on it: still ground or none that
/// gives, nothing is read.
void pushOffGround(Rig &rig, JPH::Vec3 accel, JPH::Vec3 pressure, JPH::Vec3 up, float pull, Pusher by = Pusher::Act);
/// A blow of `impulse` (N·s, world) on part `struck` of a standing `rig`: low on a planted leg —
/// its shin or its foot —, `slip.sweep` of it (none as made: its leg takes it, its sole stays) is
/// what the ground must hold the sole against over the step it lands in, beside its share of the
/// body's weight — the ground's own friction cone and slide (`gripGround`): past what its grip
/// holds, the sole is thrown off its plant along its ground, its leg's mass moved, and slides on,
/// its friction against it. A sole that bears nothing is its leg's, and stays.
void sweepSole(Rig &rig, int struck, JPH::Vec3 impulse);
/// `to`, where a step of a body wary of its footing (`Reflexes::wary`) would put an ankle, brought
/// within what the grip of the soles it stands on lets a leg lean from the centre of mass — μ·h
/// across, h that centre's height, g/ω² — as far as it is wary.
JPH::Vec3 waryLanding(const Rig &rig, JPH::Vec3 to, const Pendulum &at);
/// `leg`'s planted foot's turn laid on the slope under it, across `up`: its own up as the animation
/// holds the foot turned onto the ground's normal, held within its ankle's own limits on its calf as
/// the stance last aimed it (`withinLimits`).
JPH::Quat fitFoot(const Rig &rig, const Leg &leg, JPH::Vec3 up);
/// Catches the swinging foot of `leg` at this step if what stands in its way holds it back, as far
/// as it is felt (law 14, `trip.felt`; none as made): its step lowered where it was stopped
/// (`Swing::Lowered`), the next answering it. Asked once a swing at most, of a step not yet felt.
void catchSwing(Rig &rig, Leg &leg, const Pendulum &at);
/// Spreads the free arms of a body wary of its footing (`Reflexes::wary`) out from its sides
/// (`slip.arms`) as far as it is wary.
void poseWary(Rig &rig);

}  // namespace trillion
