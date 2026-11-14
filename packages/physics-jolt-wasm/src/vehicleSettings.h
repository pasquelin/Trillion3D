// What a vehicle is made of (`vehicleSettings.cpp`, `vehicleTune.cpp`): Jolt's own vehicle
// constraint — its wheels and suspension, engine and gearbox, differentials and anti-roll bars, a
// motorcycle's lean or a tracked vehicle's tracks — made from the page's VEHICLE words for the body
// that carries it, its live fields set again in place by VEHICLE_TUNE (`vehicles.cpp`). Word
// layouts: `packages/sdk-core/src/physics/vehicle/vehicleLayout.ts`.
#pragma once

#include <Jolt/Jolt.h>

#include <Jolt/Physics/Body/Body.h>
#include <Jolt/Physics/Vehicle/MotorcycleController.h>
#include <Jolt/Physics/Vehicle/VehicleCollisionTester.h>
#include <Jolt/Physics/Vehicle/VehicleConstraint.h>
#include <Jolt/Physics/Vehicle/VehicleEngine.h>
#include <Jolt/Physics/Vehicle/VehicleTransmission.h>

#include "words.h"

#include <cstdint>
#include <vector>

namespace trillion {

/// A vehicle's kind, VEHICLE's third word.
enum VehicleKind : uint32_t { CAR, MOTORCYCLE, TRACKED };
/// The engine's objects face −z, up +y: so do its vehicles, in their body's frame.
const JPH::Vec3 FORWARD(0, 0, -1), UP(0, 1, 0), RIGHT(1, 0, 0);

/// What an anti-roll bar is made of, kept to make its stiffness again at another fixed step
/// (`restepVehicles`): its own push per metre, the mass felt at its two wheels, and their springs'
/// stiffness and damping as Jolt is handed them.
struct BarSpring {
  float own = 0, felt = 0, stiffness = 0, damping = 0;
};

/// Jolt's motorcycle controller, its greatest lean set in place: Jolt's keeps it to itself.
class Motorcycle final : public JPH::MotorcycleController {
public:
  using MotorcycleController::MotorcycleController;
  void SetMaxLeanAngle(float angle) { mMaxLeanAngle = angle; }
};

/// The stiffness Jolt is handed for the bar `bar` at the fixed step `dt`, s: the bar's own N/m at
/// any mass (`vehicleSettings.cpp`).
float barStiffness(const BarSpring &bar, float dt);

/// A VEHICLE or VEHICLE_TUNE command read: its words, and where its counted lists and its wheels
/// start. A list's count is `NOT_GIVEN` (below 0) where the module makes it from the wheels.
struct VehicleWords {
  const uint32_t *w = nullptr;
  const uint32_t *torque = nullptr, *gears = nullptr, *reverse = nullptr, *differentials = nullptr, *bars = nullptr;
  int torqueCount = 0, gearCount = 0, reverseCount = 0, differentialCount = 0, barCount = 0;
  /// Each wheel's first word (`WHEEL_AT`); its grip points follow its words.
  std::vector<const uint32_t *> wheels;
  float at(uint32_t word) const { return f32(w + word); }
  uint32_t kind() const { return w[VEHICLE_AT_KIND]; }
  uint32_t count() const { return w[VEHICLE_AT_WHEELS]; }
};
/// The command at `w` read into `into`, whose wheel list keeps its storage from one to the next.
void readVehicle(const uint32_t *w, VehicleWords &into);

/// A vehicle in the world: Jolt's constraint and what the page's commands keep beside it.
struct Vehicle {
  JPH::Ref<JPH::VehicleConstraint> constraint;
  /** The body's shape before its centre of mass was lowered, given back when the vehicle leaves. */
  JPH::RefConst<JPH::Shape> shape;
  /** The page's vehicle id, the body's slot, the kind, its position in `onBody`'s list there. */
  uint32_t id = 0, body = 0, kind = 0, onBodyAt = 0;
  /** The driver's input (DRIVE), the wheel as the hand has turned it so far, and a manual
   *  gearbox's gear and clutch. */
  float throttle = 0, brake = 0, steer = 0, handbrake = 0, steered = 0, clutch = 1;
  int gear = 1;
  /** Of full lock per second, and a tracked vehicle's inner track ratio (vehicleSpec.ts). */
  float steerRate = 4, trackTurn = 0.6f;
  /** Not driven since it was made or last stood still: it holds its brakes (`applyInput`). Its
   *  gearbox is the driver's to shift. */
  bool parked = true, manual = false;
  /** Its anti-roll bars' springs, in the constraint's order: made again at a new step. */
  std::vector<BarSpring> bars;
  /** Its wheels' settings, which the constraint's wheels read every step: set in place. */
  std::vector<JPH::Ref<JPH::WheelSettings>> wheels;
  /** What casts its wheels, and its kind (`WheelCast`): made anew only when the kind changes. */
  JPH::Ref<JPH::VehicleCollisionTester> tester;
  uint32_t cast = ~0u;
};

/// Gives `body` the shape `shape` and the mass properties the body was made with for `mass` (its
/// mass, that shape's inertia scaled to it: `commands.cpp`), keeping its origin where it is; the
/// joints on it follow their anchors.
void reshape(JPH::Body &body, const JPH::Shape *shape, const JPH::Shape *mass);
/// The body of the VEHICLE `v` lowered and made solid among its wheels (`vehicleSettings.cpp`).
void lower(JPH::Body &body, const VehicleWords &v);

/// The settings a vehicle on `body` is made with, from `words`: its wheels where they stand and as
/// big as they are, their travel, the controller of its kind and its tracks — what VEHICLE_TUNE
/// never changes; `vehicle` keeps its wheels' settings. Every live field is `tuneVehicle`'s.
JPH::VehicleConstraintSettings settingsOf(const VehicleWords &words, Vehicle &vehicle);

/// Sets every live field of the made `vehicle` to `words` in place (`vehicleTune.cpp`): its
/// springs, axes, brakes, tyres, engine, gearbox, differentials, bars, lean, tracks, wheel cast,
/// gravity and solver; nothing is made but a wheel cast of another kind. Its engine, gear and
/// wheels' spin go on.
void tuneVehicle(Vehicle &vehicle, const VehicleWords &words);

/// The vehicle's engine and gearbox, whichever its controller.
JPH::VehicleEngine &engineOf(Vehicle &vehicle);
JPH::VehicleTransmission &gearboxOf(Vehicle &vehicle);
/// Its gear held to its gearbox's ratios, so that no step reads a ratio past their end: a manual
/// gearbox put in the driver's gear, at his clutch.
void holdGear(Vehicle &vehicle);

}  // namespace trillion
