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
/// A walking pace, m/s: a tyre's slip is read against the ground's speed but never against less
/// — a rim turning a little faster than a car rolling off from rest is no spin —, and below it no
/// brake is eased, the whole brake holding a stopped vehicle, nor tyre held sliding
/// (`tractionThrottle`, `easeBrakes`, `vehicles.cpp` slideGrip).
constexpr float WALKING_PACE = 1.0f;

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

/// The top of a tyre's friction curve: the least slip it is met at, the friction, and the most
/// slip still meeting it, past which the friction falls — on a curve along a tyre, which
/// `setGripAlong` holds flat from slip 0 to the page's peak, that peak's slip (`slip` there 0): a
/// spin and a braked tyre's slip are read against `ends`.
struct Peak {
  float slip = 0, grip = 0, ends = 0;
};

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
  /** The accelerator and the brake pedal as the foot has pressed them so far (`pedalTime`). */
  float pressed = 0, braked = 0;
  /** Of full lock per second, and a tracked vehicle's inner track ratio (vehicleSpec.ts). */
  float steerRate = 4, trackTurn = 0.6f;
  /** Of full lock per second back to centre, and of a full pedal per second pressed (vehicleSpec.ts
   *  DRIVING). */
  float centreRate = 1 / 0.15f, pedalRate = 5;
  /** What slows it (vehicleSpec.ts DRIVING): its wheels' rolling resistance, a share of the
   *  gravity that presses it on them at each step (`slowVehicle`); its coasting brake, a
   *  deceleration, m/s²; its air drag per metre; its engine's braking at the redline, a share of
   *  its peak torque; and its gearbox's own shift down, rpm. */
  float rolling = 0, coastBrake = 0, airDrag = 0, engineBraking = 0, shiftDownRPM = 0;
  /** Its steered wheels (`vehicleDrive.cpp`): their lock, the most slip angle full steering asks of
   *  them at speed (radians; 0 steers them to their lock at any speed), and their attachments'
   *  middle in the body's frame. */
  float lock = 0, steerSlip = 0;
  JPH::Vec3 axle = JPH::Vec3::sZero();
  /** The share of its driven tyres' grip its throttle may ask; infinite, none held. */
  float traction = 0;
  /** A wheeled vehicle's tyres by wheel (`tractionThrottle`, `easeBrakes`): the peak of each one's
   *  friction along itself, set by `tuneDriving`, and the most each driven one grips at this step,
   *  N. */
  std::vector<Peak> peaks;
  std::vector<float> grips;
  /** The clutch's own strength (`clutchStrength`), which `tractionThrottle` lowers at a launch. */
  float clutchStrength = 0;
  /** How far past the slip its peak ends at (`Peak::ends`) the anti-lock holds a braked tyre's
   *  slip (`easeBrakes`); infinite, none eased. */
  float antiLock = 0;
  /** A wheeled vehicle's brake torque by wheel at full pedal, N·m, as its tune set it: each step
   *  hands Jolt its share of it (`easeBrakes`). */
  std::vector<float> brakes;
  /** By wheel, whether the anti-lock set its brake for this step: its lock within the step is its
   *  tyre's to undo (`unlockWheels`). */
  std::vector<uint8_t> antiLocking;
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
/// gravity, solver and driving (`tuneDriving`); nothing is made but a wheel cast of another kind. Its engine, gear and
/// wheels' spin go on.
void tuneVehicle(Vehicle &vehicle, const VehicleWords &words);

/// The vehicle's engine and gearbox, whichever its controller.
JPH::VehicleEngine &engineOf(Vehicle &vehicle);
JPH::VehicleTransmission &gearboxOf(Vehicle &vehicle);
/// Its gear held to its gearbox's ratios, so that no step reads a ratio past their end: a manual
/// gearbox put in the driver's gear, at his clutch.
void holdGear(Vehicle &vehicle);

/// The driving fields of `words` on the made `vehicle` (`vehicleDrive.cpp`), its wheels tuned:
/// what slows it, its pedals' and its wheel's rates, its steered wheels, its tyres' peaks and its
/// brakes' full torques, its traction limit and its anti-lock.
void tuneDriving(Vehicle &vehicle, const VehicleWords &words);
/// The pedals and the wheel moved toward the driver's over `dt` s: each pedal pressed in
/// `pedalTime`, let go twice as fast; the wheel turned in at `steerRate`, back at `centreRate`.
void pressPedals(Vehicle &vehicle, float dt);
/// The wheel the controller is handed, a share of the steered wheels' lock: as turned at a walk,
/// and past it the slip angle it asks of them from where their axle goes, held to their lock.
float steerInput(const Vehicle &vehicle, const JPH::Body &body);
/// What slows the driven `vehicle` on `body` over `dt` s, its controller handed `forward` (below 0
/// in reverse) and `brake`: its engine's braking, its automatic gearbox holding its gear while it
/// coasts, its wheels' rolling resistance — and once in neutral, coasting, its coasting brake — and
/// the air's drag.
void slowVehicle(Vehicle &vehicle, JPH::Body &body, float forward, float brake, float dt);
/// The throttle `forward` (below 0 in reverse) held to what a car's or a motorcycle's driven
/// tyres grip at their peak on their ground, its `traction` of it, under the weight the last step of
/// `dt` s left on them, with what spins up their
/// wheels and its engine as it speeds up, less for a tyre that spun at the last step; free off the
/// ground. Its clutch opened while the handbrake holds a driven wheel, the throttle let go.
float tractionThrottle(Vehicle &vehicle, float forward, float dt);
/// Each brake of a car or a motorcycle as its anti-lock eases it, at the pedal `brake` over `dt`
/// s (vehicleSpec.ts ANTI-LOCK): set in the wheels' settings Jolt reads at the step, the full
/// torque where nothing eases it; the handbrake never, nor a wheel it holds while it is pulled.
void easeBrakes(Vehicle &vehicle, const JPH::Body &body, float brake, float dt);
/// After Jolt's controller has braked the wheels of `vehicle` within its step and before its tyres
/// meet the ground (the constraint's post-step callback, `vehicles.cpp`): each wheel the anti-lock
/// braked that Jolt locked, its brake leaving its tyre no more than it grips at its slip, handed
/// to its tyre instead (vehicleSpec.ts ANTI-LOCK). Jolt brakes a wheel before its tyre grips, and
/// stops it outright under a brake past its spin's worth, whatever its tyre would give back in
/// the same step (`WheeledVehicleController::PostCollide`): below some 7 m/s, the kit's car on
/// stone, a wheel braked at its tyre's grip locked, and stayed locked. Its spin is set past rest by
/// the brake's impulse past it, for its tyre to turn it on, as Jolt does a wheel its brake slows.
void unlockWheels(Vehicle &vehicle);
/// The velocity of `body`'s point where `wheel` touches its ground over the ground's own there, in
/// the ground's plane, as Jolt reads its tyre's slips (`WheelWV::Update`); `wheel` on the ground.
JPH::Vec3 patchVelocity(const JPH::Body &body, const JPH::Wheel &wheel);
/// The friction a wheel meets on `ground` at its `part`, from its tyre's own (`vehicles.cpp`).
void combineFriction(JPH::uint wheel, float &longitudinal, float &lateral, const JPH::Body &ground,
                     const JPH::SubShapeID &part);
/// The gravity `vehicle`'s `body` falls in, read at each step as a page may change it
/// (`vehicleDrive.cpp`): the constraint's own, else the system's by the body's gravity factor.
JPH::Vec3 gravityOf(const Vehicle &vehicle, const JPH::Body &body);

}  // namespace trillion
