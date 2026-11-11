// What a vehicle is made of (`vehicleSettings.h`): Jolt's own wheels, suspension, engine, gearbox,
// differentials and anti-roll bars, a motorcycle's lean controller or a tracked vehicle's tracks,
// each from the machine the page wrote (`vehicleSpec.ts`), sized to the body that carries it.
#include "vehicleSettings.h"
#include "contacts.h"
#include "words.h"

#include <Jolt/Physics/Vehicle/MotorcycleController.h>
#include <Jolt/Physics/Vehicle/TrackedVehicleController.h>
#include <Jolt/Physics/Vehicle/WheeledVehicleController.h>

#include <algorithm>
#include <cmath>
#include <vector>

using namespace JPH;

namespace trillion {

namespace {

enum Role : uint32_t { STEERS = 1, DRIVEN = 2, HANDBRAKE = 4, SPROCKET = 8 };
/// A motorcycle's lean controller rights it at a natural frequency and damping
/// ratio — 5,000 N·m/rad and 1,000 N·m·s on a body of 32 kg·m² about its roll axis — for any
/// body's roll inertia: rad/s, and a ratio.
constexpr float LEAN_OMEGA = 12.5f, LEAN_DAMPING = 1.25f;
/// A track's grip along and across itself on firm ground, and its share of the vehicle's mass,
/// turning at its sprocket's radius (vehicleSpec.ts TRACKS).
constexpr float TRACK_GRIP = 1.0f, TRACK_SLIDE = 0.5f, TRACK_MASS = 0.05f;
/// The least inertia an engine turns with, kg·m²: Unreal's least `EngineRevUpMOI` (its
/// `ClampMin`). Jolt's controller divides each step by its engine's inertia, so an engine of no
/// torque — `maxTorque` 0, no drive — keeps this one rather than none (vehicleSpec.ts ENGINE).
constexpr float MIN_ENGINE_INERTIA = 0.01f;

/// What the parts of a vehicle's settings read: the spec (the VEHICLE words past the header's
/// five), the kind, the wheels and their words; the body's mass, each wheel's share of it and that
/// mass as felt at each wheel; the brakes' locking torque per metre of radius; the springs' rate
/// (2π f), damping ratio and travel; the world's gravity.
struct Machine {
  const uint32_t *s = nullptr;
  uint32_t kind = 0, count = 0;
  std::vector<const uint32_t *> wheels;
  std::vector<float> felts;
  float mass = 0, share = 0, lock = 0, omega = 0, damping = 0, travel = 0, gravity = 0;
};

/// The machine of the VEHICLE words at `w` on `body`; its felt masses come with its wheels.
Machine machineOf(const uint32_t *w, const Body &body) {
  Machine m;
  m.s = w + 5, m.kind = w[2], m.count = w[4];
  m.mass = 1.0f / std::max(body.GetMotionProperties()->GetInverseMass(), 1e-9f);
  m.omega = 2 * JPH_PI * f32(m.s + 24), m.damping = f32(m.s + 25), m.travel = f32(m.s + 26);
  m.gravity = world().system->GetGravity().Length();
  // Brakes are sized on Earth, whatever the world's gravity (vehicleSpec.ts BRAKES).
  m.share = m.mass / float(m.count), m.lock = f32(m.s + 30) * m.share * STANDARD_GRAVITY;
  for (uint32_t i = 0; i < m.count; ++i) m.wheels.push_back(w + VEHICLE_WORDS + i * WHEEL_WORDS);
  return m;
}

/// The index of the wheel on the other side of `i` nearest along the body, among `wanted`, or -1
/// when none shares its axle (within its radius).
int partnerOf(const std::vector<const uint32_t *> &wheels, size_t i, uint32_t wanted) {
  int best = -1;
  float x = f32(wheels[i]), z = f32(wheels[i] + 2), gap = f32(wheels[i] + 3);
  for (size_t j = 0; j < wheels.size(); ++j) {
    float dz = std::abs(f32(wheels[j] + 2) - z);
    bool role = !wanted || (uint32_t(f32(wheels[j] + 5)) & wanted);
    if ((f32(wheels[j]) < 0) != (x < 0) && role && dz < gap) best = int(j), gap = dz;
  }
  return best;
}

/// The engine and gearbox of the spec at `s` (the VEHICLE words after the header), for a body of
/// `mass` kilograms.
void powertrainOf(VehicleEngineSettings &engine, VehicleTransmissionSettings &gearbox, const uint32_t *s, float mass) {
  // The absolute torque, the spec's word before its three shift times (the last words, past the
  // header's five), where it is given; else per kilogram of the body.
  float absolute = f32(s + (VEHICLE_WORDS - 5 - 4));
  engine.mMaxTorque = absolute > 0 ? absolute : f32(s) * mass;
  // The physics module's default engine is 0.5 kg·m² for 500 N·m; an engine's inertia, and the friction its
  // damping stands for, grow with its size (vehicleSpec.ts ENGINE).
  engine.mInertia = std::max(0.5f * engine.mMaxTorque / 500.0f, MIN_ENGINE_INERTIA);
  engine.mMinRPM = f32(s + 1);
  engine.mMaxRPM = f32(s + 2);
  engine.mNormalizedTorque.Clear();
  for (uint32_t p = 0; p < TORQUE_POINTS && f32(s + 3 + 2 * p) >= 0; ++p)
    engine.mNormalizedTorque.AddPoint(f32(s + 3 + 2 * p), f32(s + 4 + 2 * p));
  gearbox.mShiftUpRPM = f32(s + 13);
  gearbox.mShiftDownRPM = f32(s + 14);
  gearbox.mClutchStrength = f32(s + 15);
  gearbox.mGearRatios.clear();
  for (uint32_t g = 0; g < MAX_GEARS && f32(s + 16 + g) > 0; ++g) gearbox.mGearRatios.push_back(f32(s + 16 + g));
  gearbox.mReverseGearRatios = {-f32(s + 22)};
  gearbox.mSwitchTime = f32(s + (VEHICLE_WORDS - 5 - 3));
  gearbox.mClutchReleaseTime = f32(s + (VEHICLE_WORDS - 5 - 2));
  gearbox.mSwitchLatency = f32(s + (VEHICLE_WORDS - 5 - 1));
}

/// Wheel `i` of `m` on `body`: a track's road wheel, or a tyre braked, and steered by its role;
/// hung on its spring, whose felt mass `m` keeps.
Ref<WheelSettings> wheelOf(Machine &m, uint32_t i, const Body &body) {
  const uint32_t *p = m.wheels[i];
  float radius = f32(p + 3);
  uint32_t role = uint32_t(f32(p + 5));
  Ref<WheelSettings> wheel;
  if (m.kind == TRACKED) {
    auto *tv = new WheelSettingsTV;
    tv->mLongitudinalFriction = TRACK_GRIP, tv->mLateralFriction = TRACK_SLIDE;
    wheel = tv;
  }
  else {
    auto *wv = new WheelSettingsWV;
    wv->mMaxSteerAngle = role & STEERS ? f32(m.s + 28) : 0.0f;
    wv->mMaxBrakeTorque = m.lock * radius;
    wv->mMaxHandBrakeTorque = role & HANDBRAKE ? 2 * m.lock * radius : 0.0f;
    wheel = wv;
  }
  // Each spring is as stiff as its frequency asks of the body's mass as felt at that wheel,
  // about the centre of mass; under its share of the weight it sags `share g / (felt (2π f)²)`.
  // The suspension hangs from one radius above the wheel at full bump, and the wheel rests where
  // that sag leaves it: the centre the page placed it at. The stiffness and damping are handed
  // to Jolt as they are: its own frequency mode takes the arm from the body's origin
  // (`VehicleConstraint.cpp`, `SetupVelocityConstraint`), millimetres off once `lower` moved the
  // centre of mass between the wheels.
  Vec3 arm = (vec3(p) - body.GetShape()->GetCenterOfMass()).Cross(-UP);
  float felt = 1.0f / inverseMassAlong(body, body.GetRotation() * arm);
  m.felts.push_back(felt);
  float sag = m.share * m.gravity / (felt * m.omega * m.omega);
  wheel->mSuspensionMinLength = radius;
  wheel->mSuspensionMaxLength = radius + m.travel;
  wheel->mPosition = vec3(p) + UP * std::max(radius, radius + m.travel - sag);
  wheel->mSuspensionSpring = SpringSettings(ESpringMode::StiffnessAndDamping, felt * m.omega * m.omega,
                                            2 * felt * m.damping * m.omega);
  wheel->mWheelForward = FORWARD;
  wheel->mRadius = radius;
  wheel->mWidth = f32(p + 4);
  return wheel;
}

/// A tracked vehicle's controller: each side's wheels one track, driven by its sprocket.
VehicleControllerSettings *trackedOf(const Machine &m) {
  auto *tracked = new TrackedVehicleControllerSettings;
  powertrainOf(tracked->mEngine, tracked->mTransmission, m.s, m.mass);
  for (uint32_t i = 0; i < m.count; ++i) {
    VehicleTrackSettings &track = tracked->mTracks[f32(m.wheels[i]) < 0 ? 0 : 1];
    track.mWheels.push_back(i);
    if (uint32_t(f32(m.wheels[i] + 5)) & SPROCKET) {
      track.mDrivenWheel = i;
      track.mDifferentialRatio = f32(m.s + 23);
      track.mMaxBrakeTorque = m.lock * float(m.count) / 2 * f32(m.wheels[i] + 3);
      track.mInertia = TRACK_MASS * m.mass * Square(f32(m.wheels[i] + 3));
    }
  }
  return tracked;
}

/// The anti-roll bar between the left wheel `i` of `m` and its partner `j`, `antiRoll` times as
/// stiff as their springs; its springs appended to `bars`.
VehicleAntiRollBar barOf(const Machine &m, uint32_t i, int j, float antiRoll, std::vector<BarSpring> &bars) {
  VehicleAntiRollBar bar;
  bar.mLeftWheel = int(i), bar.mRightWheel = j;
  bars.push_back({antiRoll, (m.felts[i] + m.felts[j]) / 2, m.omega, m.damping});
  bar.mStiffness = barStiffness(bars.back(), world().fixedStep);
  return bar;
}

/// A car's or a motorcycle's controller — the motorcycle's lean righting its body's roll
/// inertia —, its differentials, and the anti-roll bars it adds to `settings`.
VehicleControllerSettings *wheeledOf(const Machine &m, const Body &body, VehicleConstraintSettings &settings,
                                     std::vector<BarSpring> &bars) {
  auto *wheeled = m.kind == MOTORCYCLE ? new MotorcycleControllerSettings : new WheeledVehicleControllerSettings;
  if (m.kind == MOTORCYCLE) {
    auto *bike = static_cast<MotorcycleControllerSettings *>(wheeled);
    const Mat44 inverse = body.GetMotionProperties()->GetLocalSpaceInverseInertia();
    float roll = 1.0f / std::max(FORWARD.Dot(inverse.Multiply3x3(FORWARD)), 1e-9f);
    bike->mMaxLeanAngle = f32(m.s + 32);
    bike->mLeanSpringConstant = roll * LEAN_OMEGA * LEAN_OMEGA;
    bike->mLeanSpringDamping = 2 * LEAN_DAMPING * LEAN_OMEGA * roll;
  }
  powertrainOf(wheeled->mEngine, wheeled->mTransmission, m.s, m.mass);
  float antiRoll = f32(m.s + 27);
  // One differential per driven axle, left and right; a wheel alone (a motorcycle's) drives by
  // itself. Each axle takes an even share of the engine's torque.
  for (uint32_t i = 0; i < m.count; ++i) {
    int j = partnerOf(m.wheels, i, 0);
    if (antiRoll > 0 && f32(m.wheels[i]) < 0 && j >= 0) settings.mAntiRollBars.push_back(barOf(m, i, j, antiRoll, bars));
    if (!(uint32_t(f32(m.wheels[i] + 5)) & DRIVEN)) continue;
    int k = partnerOf(m.wheels, i, DRIVEN);
    if (k >= 0 && f32(m.wheels[i]) >= 0) continue;  // the pair is made from its left wheel
    VehicleDifferentialSettings differential;
    differential.mLeftWheel = f32(m.wheels[i]) < 0 ? int(i) : -1;
    differential.mRightWheel = f32(m.wheels[i]) < 0 ? k : int(i);
    differential.mDifferentialRatio = f32(m.s + 23);
    wheeled->mDifferentials.push_back(differential);
  }
  for (VehicleDifferentialSettings &d : wheeled->mDifferentials) d.mEngineTorqueRatio = 1.0f / float(wheeled->mDifferentials.size());
  return wheeled;
}

}  // namespace

float barStiffness(const BarSpring &bar, float dt) {
  // Jolt adds a bar's `stiffness × travel × dt` to its wheels' suspension constraint as a
  // velocity bias, which the soft spring turns into an impulse through its effective mass
  // `1 / (1 / felt + softness)`, softness `1 / (dt (c + dt k))` (`SpringPart.h`), dt the
  // page's fixed step, the only one a vehicle is driven by: the stiffness handed to Jolt is the
  // bar's over that mass, so that the bar pushes with its own N/m at any mass.
  const float felt = bar.felt, omega = bar.omega;
  float softness = 1 / (felt * dt * (2 * bar.damping * omega + dt * omega * omega));
  return bar.antiRoll * felt * omega * omega * (1 / felt + softness);
}

VehicleConstraintSettings settingsOf(const uint32_t *w, const Body &body, std::vector<BarSpring> &bars) {
  Machine m = machineOf(w, body);
  VehicleConstraintSettings settings;
  settings.mUp = UP;
  settings.mForward = FORWARD;
  for (uint32_t i = 0; i < m.count; ++i) settings.mWheels.push_back(wheelOf(m, i, body));
  settings.mController = m.kind == TRACKED ? trackedOf(m) : wheeledOf(m, body, settings, bars);
  return settings;
}

}  // namespace trillion
