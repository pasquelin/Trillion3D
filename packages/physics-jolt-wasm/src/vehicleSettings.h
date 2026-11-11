// What a vehicle is made of (`vehicleSettings.cpp`): Jolt's own vehicle constraint settings — its
// wheels and suspension, engine and gearbox, differentials and anti-roll bars, a motorcycle's lean
// or a tracked vehicle's tracks — read from the page's VEHICLE words for the body that carries it
// (`vehicles.cpp`). Word layouts: `packages/sdk-core/src/physics/vehicle/vehicleLayout.ts`.
#pragma once

#include <Jolt/Jolt.h>

#include <Jolt/Physics/Body/Body.h>
#include <Jolt/Physics/Vehicle/VehicleConstraint.h>

#include <cstdint>
#include <vector>

namespace trillion {

/// A vehicle's kind, VEHICLE's third word.
enum VehicleKind : uint32_t { CAR, MOTORCYCLE, TRACKED };
/// The engine's objects face −z, up +y: so do its vehicles, in their body's frame.
const JPH::Vec3 FORWARD(0, 0, -1), UP(0, 1, 0), RIGHT(1, 0, 0);

/// What an anti-roll bar is made of, kept to make its stiffness again at another fixed step
/// (`restepVehicles`): its strength over its wheels' springs, the mass felt at its two wheels,
/// and their springs' rate (2π f) and damping ratio.
struct BarSpring {
  float antiRoll = 0, felt = 0, omega = 0, damping = 0;
};

/// The stiffness Jolt is handed for the bar `bar` at the fixed step `dt`, s: the bar's own N/m at
/// any mass (`vehicleSettings.cpp`).
float barStiffness(const BarSpring &bar, float dt);

/// The settings of a vehicle on `body` from the VEHICLE words at `w`; its anti-roll bars' springs,
/// in their order, appended to `bars`.
JPH::VehicleConstraintSettings settingsOf(const uint32_t *w, const JPH::Body &body, std::vector<BarSpring> &bars);

}  // namespace trillion
