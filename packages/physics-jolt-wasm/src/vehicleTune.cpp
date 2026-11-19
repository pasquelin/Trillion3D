// A vehicle's live fields set in place (`vehicleSettings.h` tuneVehicle), right after it is made and
// at each VEHICLE_TUNE: Jolt reads its wheels' settings, its engine, gearbox, differentials, bars,
// lean and tracks every step, so each is written where Jolt keeps it, its engine still turning, its
// gear and its wheels' spin kept. Every list was given room for the most a page may send: a tune
// allocates nothing but a wheel cast of another kind. Each number from the machine the page wrote
// (`vehicleSpec.ts`), sized to the body that carries it.
#include "binding.h"
#include "terrain.h"
#include "vehicleTune.h"

#include <Jolt/Physics/Vehicle/TrackedVehicleController.h>
#include <Jolt/Physics/Vehicle/WheeledVehicleController.h>

#include <algorithm>
#include <cmath>
#include <vector>

using namespace JPH;

namespace trillion {

namespace {

/// A track's share of the vehicle's mass, turning at its sprocket's radius (vehicleSpec.ts TRACK
/// MASS).
constexpr float TRACK_MASS = 0.05f;
/// An engine's rotating inertia per N·m of its peak torque, kg·m² (vehicleSpec.ts ENGINE): a 5.7-litre
/// V8's crank, flywheel and clutch turn with some 0.2 to 0.3 kg·m² for its 475 N·m, a 900 cm³ four's
/// crank, clutch and primary drive some 0.02 to 0.05 at its crank for its 84.
constexpr float ENGINE_INERTIA_PER_TORQUE = 5e-4f;
/// The least inertia an engine turns with, kg·m². Jolt's controller divides each step by its engine's inertia, so an engine of no
/// torque — `maxTorque` 0, no drive — keeps this one rather than none (vehicleSpec.ts ENGINE).
constexpr float MIN_ENGINE_INERTIA = 0.01f;

Load loadOf(const VehicleWords &v, const Body &body) {
  Load load;
  load.mass = 1.0f / std::max(body.GetMotionProperties()->GetInverseMass(), 1e-9f);
  load.share = load.mass / float(v.count());
  load.lock = v.at(VEHICLE_AT_BRAKE_GRIP) * load.share * STANDARD_GRAVITY;
  const bool own = v.at(VEHICLE_AT_GRAVITY) > 0;
  load.gravity = own ? vec3(v.w + VEHICLE_AT_GRAVITY + 1).Length() : world().system->GetGravity().Length();
  return load;
}

/// The engine from the machine's words: its peak torque, the absolute one where given, else per
/// kilogram of the body; its inertia where given, else a real engine's for its torque
/// (`ENGINE_INERTIA_PER_TORQUE`, vehicleSpec.ts ENGINE); its speeds, held to them at once.
void tuneEngine(VehicleEngine &engine, const VehicleWords &v, float mass) {
  const float absolute = v.at(VEHICLE_AT_MAX_TORQUE), inertia = v.at(VEHICLE_AT_ENGINE_INERTIA);
  engine.mMaxTorque = absolute > 0 ? absolute : v.at(VEHICLE_AT_TORQUE_PER_KG) * mass;
  engine.mInertia = inertia == NOT_GIVEN ? std::max(ENGINE_INERTIA_PER_TORQUE * engine.mMaxTorque, MIN_ENGINE_INERTIA) : inertia;
  engine.mAngularDamping = v.at(VEHICLE_AT_ENGINE_DAMPING);
  engine.mMinRPM = v.at(VEHICLE_AT_IDLE_RPM);
  engine.mMaxRPM = v.at(VEHICLE_AT_MAX_RPM);
  engine.mNormalizedTorque.Reserve(TORQUE_POINTS);
  setCurve(engine.mNormalizedTorque, v.torque, uint32_t(v.torqueCount), 1, 1);
  engine.SetCurrentRPM(engine.GetCurrentRPM());
}

/// The gearbox from the machine's words, its gear then held to them (`holdGear`).
void tuneGearbox(VehicleTransmission &gearbox, const VehicleWords &v, const Vehicle &vehicle) {
  gearbox.mMode = vehicle.manual ? ETransmissionMode::Manual : ETransmissionMode::Auto;
  gearbox.mShiftUpRPM = v.at(VEHICLE_AT_SHIFT_UP_RPM);
  gearbox.mShiftDownRPM = v.at(VEHICLE_AT_SHIFT_DOWN_RPM);
  gearbox.mClutchStrength = v.at(VEHICLE_AT_CLUTCH);
  gearbox.mSwitchTime = v.at(VEHICLE_AT_SWITCH_TIME);
  gearbox.mClutchReleaseTime = v.at(VEHICLE_AT_CLUTCH_RELEASE_TIME);
  gearbox.mSwitchLatency = v.at(VEHICLE_AT_SWITCH_LATENCY);
  gearbox.mGearRatios.reserve(MAX_GEARS);
  gearbox.mReverseGearRatios.reserve(MAX_GEARS);
  gearbox.mGearRatios.clear();
  gearbox.mReverseGearRatios.clear();
  for (int g = 0; g < v.gearCount; ++g) gearbox.mGearRatios.push_back(f32(v.gears + g));
  for (int g = 0; g < v.reverseCount; ++g) gearbox.mReverseGearRatios.push_back(-f32(v.reverse + g));
}

/// A motorcycle's lean controller: its spring and damper where given, else as stiff as its
/// frequency and damping ratio ask of the body's roll inertia, whatever it is.
void tuneLean(Motorcycle &bike, const VehicleWords &v, const Body &body) {
  float stiffness = v.at(VEHICLE_AT_LEAN_STIFFNESS), damping = v.at(VEHICLE_AT_LEAN_DAMPING_RATE);
  if (stiffness == NOT_GIVEN) {
    const Mat44 inverse = body.GetMotionProperties()->GetLocalSpaceInverseInertia();
    const float roll = 1.0f / std::max(FORWARD.Dot(inverse.Multiply3x3(FORWARD)), 1e-9f);
    const float omega = 2 * JPH_PI * v.at(VEHICLE_AT_LEAN_FREQUENCY);
    stiffness = roll * omega * omega;
    damping = 2 * v.at(VEHICLE_AT_LEAN_DAMPING) * omega * roll;
  }
  bike.SetMaxLeanAngle(v.at(VEHICLE_AT_MAX_LEAN));
  bike.SetLeanSpringConstant(stiffness);
  bike.SetLeanSpringDamping(damping);
  bike.SetLeanSpringIntegrationCoefficient(v.at(VEHICLE_AT_LEAN_INTEGRAL));
  bike.SetLeanSpringIntegrationCoefficientDecay(v.at(VEHICLE_AT_LEAN_INTEGRAL_DECAY));
  bike.SetLeanSmoothingFactor(v.at(VEHICLE_AT_LEAN_SMOOTHING));
  bike.EnableLeanController(v.at(VEHICLE_AT_LEAN_CONTROL) > 0);
  bike.EnableLeanSteeringLimit(v.at(VEHICLE_AT_LEAN_STEER_LIMIT) > 0);
}

/// A tracked vehicle's tracks, each turned by its sprocket: its inertia where given, else TRACK
/// MASS's at the sprocket's radius; its brake where given, else locking its side's weight.
void tuneTracks(TrackedVehicleController &controller, const Vehicle &vehicle, const VehicleWords &v, const Load &load) {
  for (VehicleTrack &track : controller.GetTracks()) {
    const float radius = vehicle.wheels[track.mDrivenWheel]->mRadius;
    const float inertia = v.at(VEHICLE_AT_TRACK_INERTIA), brake = v.at(VEHICLE_AT_TRACK_BRAKE_TORQUE);
    track.mInertia = inertia == NOT_GIVEN ? TRACK_MASS * load.mass * Square(radius) : inertia;
    track.mMaxBrakeTorque = brake == NOT_GIVEN ? load.lock * float(v.count()) / 2 * radius : brake;
    track.mAngularDamping = v.at(VEHICLE_AT_TRACK_DAMPING);
    track.mDifferentialRatio = v.at(VEHICLE_AT_FINAL_DRIVE);
  }
}

/// What casts the wheels, made anew only when its kind changes; its rounding or steepest ground
/// set in place.
void tuneCast(Vehicle &vehicle, const VehicleWords &v) {
  const uint32_t cast = uint32_t(v.at(VEHICLE_AT_WHEEL_CAST));
  const float rounding = v.at(VEHICLE_AT_WHEEL_CAST_ROUNDING), slope = v.at(VEHICLE_AT_MAX_WHEEL_SLOPE);
  if (cast != vehicle.cast) {
    const ObjectLayer layer = vehicle.constraint->GetVehicleBody()->GetObjectLayer();
    if (cast == WHEEL_CAST_RAY) vehicle.tester = new WheelRay(layer, UP, slope);
    else if (cast == WHEEL_CAST_SPHERE) vehicle.tester = new WheelSphere(layer, UP, slope);
    else vehicle.tester = new WheelCylinder(layer, rounding);
    vehicle.cast = cast;
    vehicle.constraint->SetVehicleCollisionTester(vehicle.tester);
  }
  if (cast == WHEEL_CAST_RAY) static_cast<WheelRay *>(vehicle.tester.GetPtr())->SetMaxSlope(slope);
  else if (cast == WHEEL_CAST_SPHERE) static_cast<WheelSphere *>(vehicle.tester.GetPtr())->SetMaxSlope(slope);
  else static_cast<WheelCylinder *>(vehicle.tester.GetPtr())->SetRounding(rounding);
}

/// How the solver holds the vehicle, and the gravity it falls in: its own, else the world's and its
/// body's own scale of it, which Jolt's override had set aside. Enabled, its body keeps none of its
/// own linear damping: what slows a vehicle is its rolling, the air and its engine (vehicleSpec.ts
/// DRIVING), each a real one's, where a body's 0.01 of its speed a second took 370 N off the car at
/// 90 km/h, more than the air; disabled, a plain body, it has its own back.
void tuneConstraint(Vehicle &vehicle, const VehicleWords &v) {
  VehicleConstraint &constraint = *vehicle.constraint;
  const bool enabled = v.at(VEHICLE_AT_ENABLED) > 0;
  constraint.SetMaxPitchRollAngle(v.at(VEHICLE_AT_MAX_PITCH_ROLL_ANGLE));
  constraint.SetEnabled(enabled);
  constraint.GetVehicleBody()->GetMotionProperties()->SetLinearDamping(enabled ? 0.0f : vehicle.damping);
  constraint.SetConstraintPriority(uint32_t(v.at(VEHICLE_AT_SOLVER_PRIORITY)));
  constraint.SetNumVelocityStepsOverride(uint32_t(v.at(VEHICLE_AT_VELOCITY_STEPS)));
  constraint.SetNumPositionStepsOverride(uint32_t(v.at(VEHICLE_AT_POSITION_STEPS)));
  vehicle.castEvery = uint32_t(v.at(VEHICLE_AT_WHEEL_TEST_INTERVAL));
  constraint.SetNumStepsBetweenCollisionTestActive(vehicle.castEvery);
  if (v.at(VEHICLE_AT_GRAVITY) > 0) constraint.OverrideGravity(vec3(v.w + VEHICLE_AT_GRAVITY + 1));
  else if (constraint.IsGravityOverridden()) {
    constraint.ResetGravityOverride();
    constraint.GetVehicleBody()->GetMotionProperties()->SetGravityFactor(world().slots[vehicle.body].gravityScale);
  }
  tuneCast(vehicle, v);
}

/// The differentials as the tune found them, kept to tell whether it gears the engine to its wheels
/// anew (`tuneVehicle`): room grown once, as for the most a page sends.
std::vector<VehicleDifferentialSettings> found;

/// Whether differentials `a` and `b` gear the engine to their wheels alike (`readGearing`): the same
/// wheels, ratio, split and share of its torque. Their limited slips are no gearing.
bool gearsAlike(const VehicleDifferentialSettings &a, const VehicleDifferentialSettings &b) {
  return a.mLeftWheel == b.mLeftWheel && a.mRightWheel == b.mRightWheel &&
         a.mDifferentialRatio == b.mDifferentialRatio && a.mLeftRightSplit == b.mLeftRightSplit &&
         a.mEngineTorqueRatio == b.mEngineTorqueRatio;
}

}  // namespace

void tuneVehicle(Vehicle &vehicle, const VehicleWords &v) {
  Body &body = *vehicle.constraint->GetVehicleBody();
  const Load load = loadOf(v, body);
  vehicle.trackTurn = Clamp(v.at(VEHICLE_AT_TRACK_TURN), 0.01f, 1.0f);
  vehicle.manual = uint32_t(v.at(VEHICLE_AT_GEARBOX)) == GEARBOX_MANUAL;
  tuneWheels(vehicle, v, load);
  tuneDriving(vehicle, v);
  VehicleController *controller = vehicle.constraint->GetController();
  if (vehicle.kind == TRACKED) {
    auto &tracked = *static_cast<TrackedVehicleController *>(controller);
    tuneEngine(tracked.GetEngine(), v, load.mass);
    tuneGearbox(tracked.GetTransmission(), v, vehicle);
    tuneTracks(tracked, vehicle, v, load);
  } else {
    auto &wheeled = *static_cast<WheeledVehicleController *>(controller);
    tuneEngine(wheeled.GetEngine(), v, load.mass);
    tuneGearbox(wheeled.GetTransmission(), v, vehicle);
    found.assign(wheeled.GetDifferentials().begin(), wheeled.GetDifferentials().end());
    tuneDifferentials(wheeled, v);
    // A tune that gears the engine to its wheels anew — a final drive, a split or a share of its
    // torque — lets its clutch go, the engine at its speed, and the clutch slips it onto the wheels
    // as through a shift (`settleClutch`). Held, the engine was set to the new gearing's speed at the
    // clutch, its angular momentum made from nothing: the car's final drive from 3.42 to 4.1 at
    // 5,000 rpm threw it to 5,994 rpm in a step. A gear's own ratio is the clutch's to compare.
    const WheeledVehicleController::Differentials &made = wheeled.GetDifferentials();
    if (!std::equal(found.begin(), found.end(), made.begin(), made.end(), gearsAlike)) vehicle.drive.locked = false;
    tuneBars(vehicle, v);
    if (vehicle.kind == MOTORCYCLE) tuneLean(*static_cast<Motorcycle *>(controller), v, body);
  }
  holdGear(vehicle);
  tuneConstraint(vehicle, v);
}

VehicleEngine &engineOf(Vehicle &vehicle) {
  VehicleController *controller = vehicle.constraint->GetController();
  if (vehicle.kind == TRACKED) return static_cast<TrackedVehicleController *>(controller)->GetEngine();
  return static_cast<WheeledVehicleController *>(controller)->GetEngine();
}

VehicleTransmission &gearboxOf(Vehicle &vehicle) {
  VehicleController *controller = vehicle.constraint->GetController();
  if (vehicle.kind == TRACKED) return static_cast<TrackedVehicleController *>(controller)->GetTransmission();
  return static_cast<WheeledVehicleController *>(controller)->GetTransmission();
}

void holdGear(Vehicle &vehicle) {
  VehicleTransmission &gearbox = gearboxOf(vehicle);
  const int reverse = int(gearbox.mReverseGearRatios.size()), forward = int(gearbox.mGearRatios.size());
  const int asked = vehicle.manual ? vehicle.gear : gearbox.GetCurrentGear();
  gearbox.Set(Clamp(asked, -reverse, forward), vehicle.manual ? vehicle.clutch : gearbox.GetClutchFriction());
}

}  // namespace trillion
