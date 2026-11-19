// What a vehicle is made of (`vehicleSettings.cpp`, `vehicleTune.cpp`): Jolt's own vehicle
// constraint — its wheels and suspension, engine and gearbox, differentials and anti-roll bars, a
// motorcycle's lean or a tracked vehicle's tracks — made from the page's VEHICLE words for the body
// that carries it, its live fields set again in place by VEHICLE_TUNE (`vehicles.cpp`). Word
// layouts: `packages/sdk-core/src/physics/vehicle/vehicleLayout.ts`.
#pragma once

#include <Jolt/Jolt.h>

#include <Jolt/Physics/Body/Body.h>
#include <Jolt/Physics/Vehicle/MotorcycleController.h>
#include <Jolt/Physics/Vehicle/TrackedVehicleController.h>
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
/// (`vehicleDrive.cpp` tractionTorque, `stepDrivetrain`, `vehicles.cpp` slideGrip).
constexpr float WALKING_PACE = 1.0f;

/// What an anti-roll bar is made of, kept to make its stiffness again at another fixed step
/// (`restepVehicles`): its own push per metre, the mass felt at its two wheels, and their springs'
/// stiffness and damping as Jolt is handed them.
struct BarSpring {
  float own = 0, felt = 0, stiffness = 0, damping = 0;
};

/// One of Jolt's wheeled controllers, `Base`, but for its engine, clutch and brakes, this module's
/// (`stepDrivetrain`, in place of `WheeledVehicleController::PostCollide`), and its tyres, solved
/// with the drivetrain they drive (`solveTyres`): a car's and a motorcycle's alike. `index` is its
/// vehicle's in the module's list (`vehicleAt`).
template <class Base> class Driven : public Base {
public:
  template <class Settings>
  Driven(const Settings &settings, JPH::VehicleConstraint &constraint, uint32_t index)
      : Base(settings, constraint), index(index) {}

protected:
  void PostCollide(float dt, JPH::PhysicsSystem &system) override;
  bool SolveLongitudinalAndLateralConstraints(float dt) override;

private:
  uint32_t index;
};
extern template class Driven<JPH::WheeledVehicleController>;
extern template class Driven<JPH::MotorcycleController>;

/// A car's controller: Jolt's wheeled one, driven (`Driven`).
class Car final : public Driven<JPH::WheeledVehicleController> {
public:
  using Driven::Driven;
};

/// Jolt's motorcycle controller, driven as a car's (`Driven`), its lean controller Jolt's own after
/// its tyres, its greatest lean set in place: Jolt's keeps it to itself. The sum of its lean's
/// error over time, which Jolt's own state leaves out, is carried with the vehicle
/// (`saveVehicle`).
class Motorcycle final : public Driven<JPH::MotorcycleController> {
public:
  using Driven::Driven;
  void SetMaxLeanAngle(float angle) { mMaxLeanAngle = angle; }
  float &leanIntegral() { return mLeanSpringIntegratedDeltaAngle; }

protected:
  bool SolveLongitudinalAndLateralConstraints(float dt) override;

private:
  /// Jolt's lean controller's impulse within a velocity step
  /// (`MotorcycleController::SolveLongitudinalAndLateralConstraints`, after its tyres).
  bool lean(float dt);
};

/// Jolt's tracked controller, its engine, gearbox and tracks Jolt's own — their braking set before
/// the step (`holdEngine`) —, which tells whether its limiter cut once its step turned the engine:
/// driven at the redline Jolt clamps its engine to, it is limited (`Vehicle::limiting`), read at
/// the revolutions the state writes for the step, not at the step's before. `index` is its
/// vehicle's in the module's list (`vehicleAt`).
class Tracked final : public JPH::TrackedVehicleController {
public:
  Tracked(const JPH::TrackedVehicleControllerSettings &settings, JPH::VehicleConstraint &constraint, uint32_t index)
      : TrackedVehicleController(settings, constraint), index(index) {}

protected:
  void PostCollide(float dt, JPH::PhysicsSystem &system) override;

private:
  uint32_t index;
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

/// A limited slip differential's friction between two of its drivetrain's shafts over a step
/// (`vehicleDrive.cpp` readSplit, readyFrictions): its share of the impulse the clutch carries that
/// it may hold, Jolt's law at the speeds the step starts at, the impulse it holds so far, N·m·s, the
/// inverse of the drivetrain's inverse inertia along it, `1 / (hᵀ·M⁻¹·h)`, and `uᵀ·h`, `u = g/Iw`,
/// the engine's spin per N·m·s of it by `κ`.
struct SlipFriction {
  float share = 0, impulse = 0, mass = 0, along = 0;
};

/// Where the anti-lock brings a braked wheel within a step (`vehicleDrive.cpp` antiLockAim): the
/// spin it brings it to the ground's way, rad/s, what its tyre grips back there at its radius, N·m,
/// and the ground's way, 1 or −1.
struct BrakeAim {
  float target = 0, grip = 0, way = 0;
};

/// A car's or a motorcycle's drivetrain (`vehicleDrive.cpp`): its engine, clutch, gearbox and
/// differentials between its driven wheels. Turning together, the clutch engaged, its driven wheels
/// and its engine are one body of inertia `M = diag(Iw) + Ie·g·gᵀ`, `g` each wheel's gearing — the
/// engine at `Σ gᵢ·ωᵢ`, an ideal differential's —, whose inverse is `diag(1/Iw) − κ·u·uᵀ`, `u = g/Iw`
/// and `κ = Ie / (1 + Ie·Σ gᵢ²/Iwᵢ)`; the clutch slipping, each wheel turns by itself.
struct Drivetrain {
  /** By wheel, at each step: its differential's ratio; its gearing `g`, the gear's ratio by that and
   *  by its share of the clutch's torque as the differentials split it open, none out of gear or on
   *  a wheel the engine does not drive; its share by Jolt's split, its limited slips' too
   *  (`readSplit`); the most its tyre grips along itself, N (`tractionTorque`); whether the
   *  anti-lock brakes it, and where to (`BrakeAim`); room for the spins and impulses the step's
   *  torques leave (`coupledStep`); and, within the solve, the most impulse its tyre grips with
   *  along itself and across, N·s, and whether its row along is among the driven ones solved
   *  together (`solveTyres`). */
  std::vector<float> axles, gearing, shares, grips, spins, pushes, along, across;
  std::vector<uint8_t> eased, solving;
  std::vector<BrakeAim> aims;
  /** Within the solve, for the driven tyres solved together (`solveDriven`): by wheel, its row's
   *  direction along the ground, its lever on the body where its speed is read, and the body's spin
   *  per N·s of it where Jolt applies it, 9 floats; the wheels of the set; and their system, a row
   *  of `K | s` each, doubles. */
  std::vector<float> rows;
  std::vector<uint32_t> set;
  std::vector<double> system;
  /** The limited slips' frictions of the step, and by friction then wheel the impulse each wheel
   *  takes from it per N·m·s, `h`, and its spin per N·m·s of it, `M⁻¹·h`; and by differential, its
   *  share of the clutch's torque the centre limited slip moves away from it, below 0 to it
   *  (`readSplit`). */
  std::vector<SlipFriction> slips;
  std::vector<float> axes, turns, centre;
  /** `Σ gᵢ²/Iwᵢ`, kg⁻¹·m⁻², and `κ`, kg·m², none while the clutch slips. */
  float spread = 0, kappa = 0;
  /** Its clutch engaged, the engine turning with the driven wheels (saved with the vehicle), and
   *  the gear's ratio it engaged in (saved): another gear, it lets go. */
  bool locked = false;
  float ratio = 0;
  /** The way its clutch slips, the engine's spin over the wheels' at the clutch: 1 ahead, −1
   *  behind, 0 neither (saved). */
  int8_t way = 0;
  /** The angular impulse the clutch carried over the last step, N·m·s, and the engine's speed as
   *  that step started, rpm, which Jolt's gearbox reads it against (saved). */
  float held = 0, readRPM = 0;
  /** The engine's own spin, rad/s (saved): Jolt's engine is handed it held within its idle and its
   *  redline, for its torque curve and the page, but an engine its wheels turn past its redline, a
   *  manual one shifted down early, turns there, its limiter cutting its fuel. */
  float spin = 0;
  /** Engaged over the step: the most angular impulse the clutch carries over it, N·m·s, its
   *  capacity by the step, and the engine's spin at its end were the clutch to carry nothing more,
   *  rad/s: what it carries, `held`, slows it by `held / Ie` (`partClutch`). */
  float carries = 0, free = 0;
};

/// A vehicle in the world: Jolt's constraint and what the page's commands keep beside it.
struct Vehicle {
  JPH::Ref<JPH::VehicleConstraint> constraint;
  /** The body's shape before its centre of mass was lowered, and its own linear damping, which it
   *  keeps none of while the vehicle acts (`tuneVehicle`): given back when the vehicle leaves. */
  JPH::RefConst<JPH::Shape> shape;
  float damping = 0;
  /** The page's vehicle id, the body's slot, the kind, its position in `onBody`'s list there. */
  uint32_t id = 0, body = 0, kind = 0, onBodyAt = 0;
  /** The driver's input (DRIVE), the wheel as the hand has turned it so far, and a manual
   *  gearbox's gear and clutch. */
  float throttle = 0, brake = 0, steer = 0, handbrake = 0, steered = 0, clutch = 1;
  int gear = 1;
  /** The accelerator and the brake pedal as the foot has pressed them so far (`pedalTime`). */
  float pressed = 0, braked = 0;
  /** The accelerator as its engine applied it over the last step, the state's throttle word
   *  (`writeVehicles`): the share of its full-throttle torque at its speed it drove with, 0 to 1 —
   *  a car's or a motorcycle's after an automatic's shift cut, the traction limit, the limiter and
   *  a shift's blip (`stepDrivetrain`), a tracked vehicle's its pedal as handed its controller
   *  (`holdEngine`). Saved with the vehicle. */
  float applied = 0;
  /** Whether its limiter cut the engine's torque over the last step, the state's limiter word
   *  (`writeVehicles`): a car's or a motorcycle's torque cut to hold it at its redline
   *  (`stepDrivetrain`), a tracked vehicle's engine driven at the redline its controller clamps it
   *  to (`Tracked::PostCollide`). What the vehicle sounds bounce the fuel cut by. Saved with the vehicle. */
  bool limiting = false;
  /** Of full lock per second, and a tracked vehicle's inner track ratio (vehicleSpec.ts). */
  float steerRate = 4, trackTurn = 0.6f;
  /** Of full lock per second back to centre, and of a full pedal per second pressed (vehicleSpec.ts
   *  DRIVING). */
  float centreRate = 1 / 0.15f, pedalRate = 5;
  /** What slows it (vehicleSpec.ts DRIVING): its wheels' rolling resistance, a share of the
   *  gravity that presses it on them at each step (`slowVehicle`); its coasting brake, a
   *  deceleration, m/s²; its air drag per metre; its engine's braking at the redline, its throttle
   *  closed, a share of its peak torque (`closedBraking`); and its gearbox's own shift down, rpm. */
  float rolling = 0, coastBrake = 0, airDrag = 0, engineBraking = 0, shiftDownRPM = 0;
  /** Its steered wheels (`vehicleDrive.cpp`): their lock, the most slip angle full steering asks of
   *  them at speed (radians; 0 steers them to their lock at any speed), and their attachments'
   *  middle in the body's frame. */
  float lock = 0, steerSlip = 0;
  JPH::Vec3 axle = JPH::Vec3::sZero();
  /** The share of its driven tyres' grip its throttle may ask; infinite, none held. */
  float traction = 0;
  /** A wheeled vehicle's tyres by wheel: the peak of each one's friction along itself, set by
   *  `tuneDriving` (`tractionTorque`, the anti-lock). */
  std::vector<Peak> peaks;
  /** A car's or a motorcycle's drivetrain (`stepDrivetrain`, `solveTyres`). */
  Drivetrain drive;
  /** The engine speed an automatic gearbox launches at, rpm: the bottom of its torque band, below
   *  its shift down (`tuneDriving`, `stepDrivetrain`). */
  float launchRPM = 0;
  /** The engine's own damping of its spin (`engineDamping`), its throttle shut: less of it as the
   *  engine drives (`stepDrivetrain`); a tracked vehicle's whatever its throttle (`holdEngine`). */
  float engineDamping = 0;
  /** How far past the slip its peak ends at (`Peak::ends`) the anti-lock holds a braked tyre's
   *  slip (`stepDrivetrain`); infinite, none eased. */
  float antiLock = 0;
  /** Not driven since it was made, or standing still with no throttle, its brake held or let go:
   *  it holds its brakes (`applyInput`). Its gearbox is the driver's to shift. */
  bool parked = true, manual = false;
  /** An automatic gearbox's driver backing up on the brake pedal, pressed at a standstill and held
   *  since without the throttle (`applyInput`). */
  bool reversing = false;
  /** Its reverse gave way, engaged and rolled forward on, since the brake pedal was pressed: the
   *  pedal holds the brakes until it is let go (`applyInput`). */
  bool reverseGaveWay = false;
  /** Its anti-roll bars' springs, in the constraint's order: made again at a new step. */
  std::vector<BarSpring> bars;
  /** Its wheels' settings, which the constraint's wheels read every step: set in place. */
  std::vector<JPH::Ref<JPH::WheelSettings>> wheels;
  /** What casts its wheels, and its kind (`WheelCast`): made anew only when the kind changes. */
  JPH::Ref<JPH::VehicleCollisionTester> tester;
  uint32_t cast = ~0u;
  /** Steps between two casts of its wheels while all of them stand on ground and it moves
   *  (`wheelTestInterval`); while one stands on none, every step (`driveVehicles`). */
  uint32_t castEvery = 1;
};

/// Gives `body` the shape `shape` and the mass properties the body was made with for `mass` (its
/// mass, that shape's inertia scaled to it: `commands.cpp`), keeping its origin where it is; the
/// joints on it follow their anchors.
void reshape(JPH::Body &body, const JPH::Shape *shape, const JPH::Shape *mass);
/// The body of the VEHICLE `v` lowered and made solid among its wheels (`vehicleSettings.cpp`).
void lower(JPH::Body &body, const VehicleWords &v);

/// The settings a vehicle on `body` is made with, from `words`: its wheels where they stand and as
/// big as they are, their travel, the controller of its kind and its tracks — what VEHICLE_TUNE
/// never changes; `vehicle` keeps its wheels' settings, and a car's or a motorcycle's controller
/// reads it by its id (`vehicleAt`). Every live field is `tuneVehicle`'s.
JPH::VehicleConstraintSettings settingsOf(const VehicleWords &words, Vehicle &vehicle);

/// Sets every live field of the made `vehicle` to `words` in place (`vehicleTune.cpp`): its
/// springs, axes, brakes, tyres, engine, gearbox, differentials, bars, lean, tracks, wheel cast,
/// gravity, solver and driving (`tuneDriving`); nothing is made but a wheel cast of another kind. Its engine, gear and
/// wheels' spin go on.
void tuneVehicle(Vehicle &vehicle, const VehicleWords &words);

/// The vehicle's engine and gearbox, whichever its controller.
JPH::VehicleEngine &engineOf(Vehicle &vehicle);
JPH::VehicleTransmission &gearboxOf(Vehicle &vehicle);
/// The engine of `vehicle` at `spin`, rad/s: a car's or a motorcycle's own speed
/// (`Drivetrain::spin`), Jolt's held within its idle and its redline.
void setEngine(Vehicle &vehicle, float spin);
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
/// What a tracked `vehicle`'s engine loses within the step of `dt` s, its pedal at `forward` (below 0
/// in reverse), its driver's input handed to its controller: its friction and pumping, rising
/// straight with its speed and falling to none as the engine drives — in gear handed its tracks
/// through the gear as Jolt hands them its torque, out of gear set on Jolt's engine damping beside
/// its own (`engineDamping`).
void holdEngine(Vehicle &vehicle, float forward, float dt);
/// What slows the driven `vehicle` on `body` over `dt` s, its controller handed `forward` (below 0
/// in reverse) and `brake`: its automatic gearbox holding its gear while it coasts, its wheels'
/// rolling resistance — and once in neutral, coasting, its coasting brake — and the air's drag.
void slowVehicle(Vehicle &vehicle, JPH::Body &body, float forward, float brake, float dt);
/// A car's or a motorcycle's `controller` over its step of `dt` s, once its wheels have met the
/// ground, in place of Jolt's `WheeledVehicleController::PostCollide` and in its order — each
/// wheel's own update, the clutch, the gearbox, the brakes —, the last step `last` s long: its
/// clutch engaged or let slip as the last step left it, each wheel damped and its slips read
/// (`WheelWV::Update`), the engine's torque — its throttle held to what its driven tyres grip, an
/// automatic's blip through a shift, its redline's limiter —, the clutch's, and every brake, the
/// anti-lock's among them, applied once before the tyres meet the ground: engaged, the engine's
/// torque and the driven wheels' brakes and drag turn the driven wheels and the engine as one body
/// (`Drivetrain`); slipping, the clutch hands its torque to the engine and to each driven wheel by
/// the differentials' split. Then Jolt's gearbox, handed the engine's speed as the last step left
/// it.
void stepDrivetrain(JPH::WheeledVehicleController &controller, Vehicle &vehicle, float last, float dt);
/// Jolt's tyre solve (`WheeledVehicleController::SolveLongitudinalAndLateralConstraints`) at each
/// velocity step of `dt` s, the drivetrain of `vehicle` in it: the driven tyres, its clutch engaged,
/// solved together through the drivetrain's inertia, which hands each one's impulse to every other
/// driven wheel and the engine (`Drivetrain`), and the body's, which each one's push moves under
/// every other (`solveDriven`), the clutch letting go once it carries its capacity
/// over the step, and its limited slips' frictions hold their shafts together within what they
/// may; the engine is handed its speed, `Σ gᵢ·ωᵢ`, as it stands.
bool solveTyres(JPH::WheeledVehicleController &controller, Vehicle &vehicle, float dt);
/// The module's vehicle at `index` in its list (`vehicles.cpp`), as a controller reads its own.
Vehicle &vehicleAt(uint32_t index);
/// The velocity of `body`'s point where `wheel` touches its ground over the ground's own there, in
/// the ground's plane, as Jolt reads its tyre's slips (`WheelWV::Update`); `wheel` on the ground.
JPH::Vec3 patchVelocity(const JPH::Body &body, const JPH::Wheel &wheel);
/// The body `wheel` touches, none off the ground or once that body is gone.
const JPH::Body *groundOf(const JPH::Wheel &wheel);
/// The impulse `wheel`'s spring pressed its tyre on the ground with at the last step, N·s, 0 and
/// up: over that step's length, the weight on it (`vehicleDrive.cpp` gripOf, `vehicles.cpp` putGround).
float liftOf(const JPH::Wheel &wheel);
/// The friction a wheel meets on `ground` at its `part`, from its tyre's own (`vehicles.cpp`).
void combineFriction(JPH::uint wheel, float &longitudinal, float &lateral, const JPH::Body &ground,
                     const JPH::SubShapeID &part);
/// The gravity `vehicle`'s `body` falls in, read at each step as a page may change it
/// (`vehicleDrive.cpp`): the constraint's own, else the system's by the body's gravity factor.
JPH::Vec3 gravityOf(const Vehicle &vehicle, const JPH::Body &body);

}  // namespace trillion
