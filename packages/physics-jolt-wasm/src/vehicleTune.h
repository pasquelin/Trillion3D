// The parts of a vehicle's tune (`vehicleSettings.h` tuneVehicle): what they read of its body, and
// its wheels' and axles' (`vehicleWheelsTune.cpp`).
#pragma once

#include "vehicleSettings.h"

#include <Jolt/Physics/Vehicle/WheeledVehicleController.h>

namespace trillion {

/// What the parts read of the body: its mass, each wheel's share of it, the brakes' locking torque
/// per metre of radius at `brakeGrip` on Earth (vehicleSpec.ts BRAKES), the gravity it hangs in.
struct Load {
  float mass = 0, share = 0, lock = 0, gravity = 0;
};

/// `curve` set to the `count` points `[x, y]` at `points`, each x times `x`, each y times `y`, in
/// the room it has.
void setCurve(JPH::LinearCurve &curve, const uint32_t *points, uint32_t count, float x, float y);
/// Each wheel's spring, axes, brakes, spin and grip from `v` (the tyre's or the track's), the
/// springs kept for the bars that follow.
void tuneWheels(Vehicle &vehicle, const VehicleWords &v, const Load &load);
/// The differentials, from `v` or from the driven wheels.
void tuneDifferentials(JPH::WheeledVehicleController &controller, const VehicleWords &v);
/// The anti-roll bars, from `v` or from `antiRoll`, on the springs `tuneWheels` left.
void tuneBars(Vehicle &vehicle, const VehicleWords &v);

}  // namespace trillion
