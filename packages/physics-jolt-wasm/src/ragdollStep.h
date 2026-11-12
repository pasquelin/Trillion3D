// What the balance stands on and how it steps (`ragdollStep.cpp`, `ragdollReflexes.h` control law
// 1): the convex polygon of the planted feet, and a leg's step out to the capture point when it
// leaves them (`ragdollBalance.cpp`).
#pragma once

#include "ragdollShared.h"

namespace trillion {

/// A convex polygon across up: its corners, flat, counter-clockwise about up; its rounding.
struct Polygon {
  JPH::Vec3 at[8];
  int n = 0;
  float pad = 0;
};

/// `poly`'s corners reduced to their convex hull, counter-clockwise about `up` (gift wrapping:
/// a few points).
void hullOf(Polygon &poly, JPH::Vec3 up);
/// How far the flat point `p` lies outside `poly` (0 inside), and its nearest point of it.
float outside(const Polygon &poly, JPH::Vec3 p, JPH::Vec3 up, JPH::Vec3 &nearest);

/// What a step reads: the centre of mass and the animation's, across up; the pendulum's rate.
struct Pendulum {
  JPH::Vec3 up, centre, clipCentre;
  float omega;
};

/// The ankle of `leg`: its calf's far end, now and where the animation holds it.
inline JPH::Vec3 ankleNow(const Rig &rig, const Leg &leg) { return nowAt(rig.parts[leg.calf], rig.parts[leg.calf].tip); }
inline JPH::Vec3 ankleClip(const Rig &rig, const Leg &leg) { return clipAt(rig.parts[leg.calf], rig.parts[leg.calf].tip); }

/// The part a leg stands on: its foot, else its calf.
inline int soleOf(const Leg &leg) { return leg.foot >= 0 ? leg.foot : leg.calf; }

/// The lowest point along `up` of `part` placed at `position`, `turn`: its capsule's lower end
/// less its radius.
inline float lowest(const RagdollPartState &part, JPH::Vec3 position, JPH::Quat turn, JPH::Vec3 up) {
  return std::min((position + turn * part.endA).Dot(up), (position + turn * part.endB).Dot(up)) - part.radius;
}

/// The lowest sole of `rig` along `up` where it stands now: where its feet stand — its pelvis's
/// height with no leg found.
inline float feetHeight(const Rig &rig, JPH::Vec3 up) {
  float low = 1e9f;
  for (const Leg &leg : rig.reflexes.legs) {
    if (leg.calf < 0) continue;
    const RagdollPartState &sole = rig.parts[soleOf(leg)];
    low = std::min(low, lowest(sole, sole.now, sole.nowTurn, up));
  }
  return low > 1e8f ? rig.parts[rig.reflexes.pelvis].now.Dot(up) : low;
}

/// How high the animation holds `leg`'s ankle over its sole's lowest point, along `up`: where its
/// ground is looked for from.
inline float ankleOver(const Rig &rig, const Leg &leg, JPH::Vec3 up) {
  const RagdollPartState &sole = rig.parts[soleOf(leg)];
  return ankleClip(rig, leg).Dot(up) - lowest(sole, sole.at, sole.atTurn, up);
}

/// Plants `leg`, its ankle at `ankle`: its sole's lowest point where the animation holds it under
/// that ankle (`Leg::plantLow`), its aims anchored there at this step (`Leg::anchored`).
inline void plant(const Rig &rig, Leg &leg, JPH::Vec3 ankle, JPH::Vec3 up) {
  leg.planted = leg.anchored = true;
  leg.ankle = ankle;
  leg.plantLow = ankle.Dot(up) - ankleOver(rig, leg, up);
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

/// How far above the height it stands at a sole still touches the ground, metres.
constexpr float PLANT_GAP = 0.03f;

/// The ends of `leg`'s sole that stand on the ground, as bits (1 `endA`, 2 `endB`; 0: it does not
/// touch): the sole within `PLANT_GAP` of the height it was planted at — the animation's, for a
/// leg not planted yet —, and each of its capsule's ends within its radius of the lower one that
/// has ground under it nearer than the sole is thick. A foot swung out over a drop stands on
/// nothing, nor does one the animation holds up; one it holds a little over the ground — a calf
/// that ends at its ankle — stands as it is held, `gap`, where asked, taking how far over it,
/// when less than it held. With no `gap` asked, a planted sole's end on ground proved under it
/// (`Leg::proved`) stands there with no cast.
uint32_t standsOn(const Rig &rig, const Leg &leg, JPH::Vec3 up, float *gap = nullptr);

/// Whether a step could catch `xi`: within the stepping leg's reach, and not one too many in a
/// row — what it stands on left aside, no cast made.
bool canStep(const Rig &rig, JPH::Vec3 xi, const Pendulum &at);
/// Starts a step to catch `xi`; false when none can: too far, or too many in a row.
bool startStep(Rig &rig, JPH::Vec3 xi, const Pendulum &at);
/// Moves the step on by `dt`, its target following `xi` early on: the swinging ankle aimed on its
/// way (`Leg::ankle`), lifted and set down from rest; landed, the leg planted where its foot came
/// down on the ground — come down on none, let go of (`letGo`), the body on its other foot.
void swingStep(Rig &rig, JPH::Vec3 xi, const Pendulum &at, float dt);

}  // namespace trillion
