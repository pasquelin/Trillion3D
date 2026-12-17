// Each wheel's live fields, and the axles they make (`vehicleTune.h`): its spring, axes, brakes,
// spin and grip set in place in the settings Jolt reads every step, the differentials and the
// anti-roll bars made again between the same wheels, in lists with room for the most a page sends.
#include "binding.h"
#include "contacts.h"
#include "vehicleTune.h"

#include <Jolt/Physics/Vehicle/TrackedVehicleController.h>
#include <Jolt/Physics/Vehicle/WheeledVehicleController.h>

#include <algorithm>
#include <cmath>

using namespace JPH;

namespace trillion {

namespace {

/// A wheel's spring as Jolt is handed it, and the body's mass as felt at the wheel along it.
struct Spring {
  float felt = 0, stiffness = 0, damping = 0;
};
/// Each wheel's, in order, for its bars: kept from one tune to the next.
std::vector<Spring> springs;

/// The spring, axes and force point of a wheel of words `p` on `body`. Each spring is as stiff as
/// its frequency asks of the body's mass as felt at that wheel about the centre of mass, or as the
/// page gave it; under its share of the weight it sags `share g / stiffness`, less its preload. The
/// suspension hangs from one radius above the wheel at full bump, and the wheel rests where that sag
/// leaves it: the centre the page placed it at. The stiffness and damping are handed to Jolt as
/// they are: its own frequency mode turns a frequency `f` into the stiffness `m ω²` and damping
/// `2 m ζ ω` (`ω = 2π f`) of a mass `m` felt along an arm taken from the body's origin, millimetres
/// off once `lower` moved the centre of mass between the wheels.
Spring tuneWheel(WheelSettings &wheel, const uint32_t *p, const Load &load, const Body &body) {
  const Vec3 down = wheel.mSuspensionDirection;
  const Vec3 arm = (vec3(p) - body.GetShape()->GetCenterOfMass()).Cross(down);
  Spring spring;
  spring.felt = 1.0f / inverseMassAlong(body, body.GetRotation() * arm);
  spring.stiffness = f32(p + WHEEL_AT_SUSPENSION_STIFFNESS);
  spring.damping = f32(p + WHEEL_AT_SUSPENSION_DAMPING_RATE);
  if (spring.stiffness == NOT_GIVEN) {
    const float omega = 2 * JPH_PI * f32(p + WHEEL_AT_SUSPENSION_FREQUENCY);
    spring.stiffness = spring.felt * omega * omega;
    spring.damping = 2 * spring.felt * f32(p + WHEEL_AT_SUSPENSION_DAMPING) * omega;
  }
  const float preload = f32(p + WHEEL_AT_SUSPENSION_PRELOAD);
  const float sag = load.share * load.gravity / spring.stiffness - preload;
  const float rest = Clamp(wheel.mSuspensionMaxLength - sag, wheel.mSuspensionMinLength, wheel.mSuspensionMaxLength);
  wheel.mPosition = vec3(p) - down * rest;
  wheel.mSuspensionPreloadLength = preload;
  wheel.mSuspensionSpring = SpringSettings(ESpringMode::StiffnessAndDamping, spring.stiffness, spring.damping);
  wheel.mSteeringAxis = vec3(p + WHEEL_AT_STEERING_AXIS).Normalized();
  // Camber and toe are mirrored on the left: a positive camber tilts each top out, a toe turns
  // each front in.
  const float side = f32(p + WHEEL_AT_X) < 0 ? -1.0f : 1.0f;
  const float camber = f32(p + WHEEL_AT_CAMBER), toe = f32(p + WHEEL_AT_TOE);
  wheel.mWheelUp = Vec3(side * std::sin(camber), std::cos(camber), 0);
  wheel.mWheelForward = Vec3(-side * std::sin(toe), 0, -std::cos(toe));
  wheel.mEnableSuspensionForcePoint = f32(p + WHEEL_AT_SUSPENSION_FORCE_POINT) > 0;
  wheel.mSuspensionForcePoint = vec3(p + WHEEL_AT_SUSPENSION_FORCE_POINT + 1);
  return spring;
}

/// A tyre's or a track's grip scale `grip`, as its curves carry it: squared, since the friction a
/// wheel meets is the root of the tyre's by the ground's (Jolt's rule), so that the tyre grips
/// `grip` times what it did, and nothing is read for it during a step.
inline float carried(float grip) { return grip * grip; }

/// A tyre's friction along it by its slip, as `setCurve` sets it from the `count` points at
/// `points`, each times `grip`, but held at its peak below the slip of its peak. Jolt holds a wheel
/// rolling on its ground at each step as far as the curve's friction lets it, read at the slip the
/// step before left: next to none on a tyre that gripped, where the rising branch gives next to no
/// friction — a driven or a braked wheel then slid a step and gripped the next, one in two. Holding
/// the wheel rolling is that branch: up to its peak the tyre grips, past it it slides as the curve
/// falls.
void setGripAlong(LinearCurve &curve, const uint32_t *points, uint32_t count, float grip) {
  setCurve(curve, points, count, 1, grip);
  uint32_t top = 0;
  for (uint32_t k = 1; k < count; ++k)
    if (curve.mPoints[k].mY > curve.mPoints[top].mY) top = k;
  for (uint32_t k = 0; k < top; ++k) curve.mPoints[k].mY = curve.mPoints[top].mY;
}

/// A tyre's brakes, spin and grip from its words `p`: a brake not given locks its wheel at
/// `brakeGrip` under its share of the weight, a handbrake not given holds with twice that.
void tuneTyre(WheelSettingsWV &tyre, const uint32_t *p, const Load &load) {
  const float brake = f32(p + WHEEL_AT_BRAKE_TORQUE), handbrake = f32(p + WHEEL_AT_HANDBRAKE_TORQUE);
  tyre.mMaxSteerAngle = f32(p + WHEEL_AT_MAX_STEER_ANGLE);
  tyre.mMaxBrakeTorque = brake == NOT_GIVEN ? load.lock * tyre.mRadius : brake;
  tyre.mMaxHandBrakeTorque = handbrake == NOT_GIVEN ? 2 * load.lock * tyre.mRadius : handbrake;
  tyre.mInertia = f32(p + WHEEL_AT_WHEEL_INERTIA);
  tyre.mAngularDamping = f32(p + WHEEL_AT_WHEEL_DAMPING);
  const float grip = carried(f32(p + WHEEL_AT_GRIP));
  const uint32_t along = uint32_t(f32(p + WHEEL_AT_LONGITUDINAL_GRIP)), across = uint32_t(f32(p + WHEEL_AT_LATERAL_GRIP));
  setGripAlong(tyre.mLongitudinalFriction, p + WHEEL_WORDS, along, grip);
  // The page gives slip angles in radians, Jolt reads them in degrees.
  setCurve(tyre.mLateralFriction, p + WHEEL_WORDS + 2 * along, across, RadiansToDegrees(1.0f), grip);
}

/// The index of the wheel on the other side of `i` nearest along the body, among `wanted`, or -1
/// when none shares its axle (within its radius).
int partnerOf(const std::vector<const uint32_t *> &wheels, size_t i, uint32_t wanted) {
  int best = -1;
  float x = f32(wheels[i] + WHEEL_AT_X), z = f32(wheels[i] + WHEEL_AT_Z), gap = f32(wheels[i] + WHEEL_AT_RADIUS);
  for (size_t j = 0; j < wheels.size(); ++j) {
    float dz = std::abs(f32(wheels[j] + WHEEL_AT_Z) - z);
    bool role = !wanted || (uint32_t(f32(wheels[j] + WHEEL_AT_ROLE)) & wanted);
    if ((f32(wheels[j] + WHEEL_AT_X) < 0) != (x < 0) && role && dz < gap) best = int(j), gap = dz;
  }
  return best;
}

}  // namespace

void setCurve(LinearCurve &curve, const uint32_t *points, uint32_t count, float x, float y) {
  curve.Clear();
  for (uint32_t k = 0; k < count; ++k) curve.AddPoint(f32(points + 2 * k) * x, f32(points + 2 * k + 1) * y);
}

void tuneWheels(Vehicle &vehicle, const VehicleWords &v, const Load &load) {
  const Body &body = *vehicle.constraint->GetVehicleBody();
  springs.resize(v.count());
  for (uint32_t i = 0; i < v.count(); ++i) {
    const uint32_t *p = v.wheels[i];
    springs[i] = tuneWheel(*vehicle.wheels[i], p, load, body);
    const float grip = carried(f32(p + WHEEL_AT_GRIP));
    if (vehicle.kind != TRACKED) tuneTyre(static_cast<WheelSettingsWV &>(*vehicle.wheels[i]), p, load);
    else {
      auto &track = static_cast<WheelSettingsTV &>(*vehicle.wheels[i]);
      track.mLongitudinalFriction = f32(p + WHEEL_AT_TRACK_GRIP) * grip;
      track.mLateralFriction = f32(p + WHEEL_AT_TRACK_SLIDE) * grip;
    }
  }
}

/// The differentials the page gave, else one per driven axle, left and right — a wheel alone (a
/// motorcycle's) drives by itself —, each an even share of the engine's torque.
void tuneDifferentials(WheeledVehicleController &controller, const VehicleWords &v) {
  WheeledVehicleController::Differentials &list = controller.GetDifferentials();
  list.reserve(std::max(MAX_DIFFERENTIALS, v.count()));
  list.clear();
  for (int d = 0; d < v.differentialCount; ++d) {
    const uint32_t *p = v.differentials + d * DIFFERENTIAL_WORDS;
    VehicleDifferentialSettings &made = list.emplace_back();
    made.mLeftWheel = int(f32(p)), made.mRightWheel = int(f32(p + 1)), made.mDifferentialRatio = f32(p + 2);
    made.mLeftRightSplit = f32(p + 3), made.mLimitedSlipRatio = f32(p + 4), made.mEngineTorqueRatio = f32(p + 5);
  }
  for (uint32_t i = 0; v.differentialCount < 0 && i < v.count(); ++i) {
    const bool left = f32(v.wheels[i] + WHEEL_AT_X) < 0;
    if (!(uint32_t(f32(v.wheels[i] + WHEEL_AT_ROLE)) & WHEEL_ROLE_DRIVEN)) continue;
    const int k = partnerOf(v.wheels, i, WHEEL_ROLE_DRIVEN);
    if (k >= 0 && !left) continue;  // the pair is made from its left wheel
    VehicleDifferentialSettings &made = list.emplace_back();
    made.mLeftWheel = left ? int(i) : -1, made.mRightWheel = left ? k : int(i);
    made.mDifferentialRatio = v.at(VEHICLE_AT_FINAL_DRIVE), made.mLimitedSlipRatio = v.at(VEHICLE_AT_LIMITED_SLIP);
  }
  if (v.differentialCount < 0)
    for (VehicleDifferentialSettings &d : list) d.mEngineTorqueRatio = 1.0f / float(list.size());
  controller.SetDifferentialLimitedSlipRatio(v.at(VEHICLE_AT_CENTRE_LIMITED_SLIP));
}

/// The anti-roll bars the page gave, else one between each left wheel and its partner, `antiRoll`
/// times as stiff as their springs (vehicleSpec.ts ANTI-ROLL); their springs kept in `vehicle`.
void tuneBars(Vehicle &vehicle, const VehicleWords &v) {
  VehicleAntiRollBars &bars = vehicle.constraint->GetAntiRollBars();
  const size_t room = std::max(MAX_ANTI_ROLL_BARS, v.count());
  bars.reserve(room), vehicle.bars.reserve(room);
  bars.clear(), vehicle.bars.clear();
  const float antiRoll = v.at(VEHICLE_AT_ANTI_ROLL);
  auto add = [&](int i, int j, float own) {
    const Spring &a = springs[i], &b = springs[j];
    vehicle.bars.push_back({own, (a.felt + b.felt) / 2, (a.stiffness + b.stiffness) / 2, (a.damping + b.damping) / 2});
    VehicleAntiRollBar &bar = bars.emplace_back();
    bar.mLeftWheel = i, bar.mRightWheel = j, bar.mStiffness = barStiffness(vehicle.bars.back(), world().fixedStep);
  };
  for (int b = 0; b < v.barCount; ++b) {
    const uint32_t *p = v.bars + b * ANTI_ROLL_BAR_WORDS;
    add(int(f32(p)), int(f32(p + 1)), f32(p + 2));
  }
  for (uint32_t i = 0; v.barCount < 0 && antiRoll > 0 && i < v.count(); ++i) {
    const int j = partnerOf(v.wheels, i, 0);
    if (f32(v.wheels[i] + WHEEL_AT_X) < 0 && j >= 0)
      add(int(i), j, antiRoll * (springs[i].stiffness + springs[j].stiffness) / 2);
  }
}

}  // namespace trillion
