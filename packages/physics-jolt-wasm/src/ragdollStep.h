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

/// Starts a step to catch `xi`; false when none can: too far, or too many in a row.
bool startStep(Rig &rig, JPH::Vec3 xi, const Pendulum &at);
/// The swinging ankle's aim at this step, the step moved on by `dt`, its target following `xi`
/// early on; landed, the leg is planted there.
JPH::Vec3 swingStep(Rig &rig, JPH::Vec3 xi, const Pendulum &at, float dt);

}  // namespace trillion
