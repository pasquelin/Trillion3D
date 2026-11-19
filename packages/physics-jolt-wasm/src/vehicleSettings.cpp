// What a vehicle is made of (`vehicleSettings.h`): the page's VEHICLE words read, its body's centre
// of mass lowered and its running gear made solid, and the parts of Jolt's vehicle no tune changes
// — its wheels where they stand and as big as they are, their travel, its controller's kind and
// its tracks. Every live field — springs, tyres, engine, gearbox,
// differentials, bars, lean — is set right after by the one path a tune takes (`vehicleTune.cpp`).
#include "vehicleSettings.h"
#include "binding.h"

#include <Jolt/Physics/Collision/Shape/BoxShape.h>
#include <Jolt/Physics/Collision/Shape/OffsetCenterOfMassShape.h>
#include <Jolt/Physics/Collision/Shape/StaticCompoundShape.h>
#include <Jolt/Physics/Vehicle/MotorcycleController.h>
#include <Jolt/Physics/Vehicle/TrackedVehicleController.h>
#include <Jolt/Physics/Vehicle/WheeledVehicleController.h>

#include <algorithm>

using namespace JPH;

namespace trillion {

namespace {

/// Jolt's car settings, whose controller is ours (`Car`), made for the vehicle at `index`.
class CarSettings final : public WheeledVehicleControllerSettings {
public:
  explicit CarSettings(uint32_t index) : index(index) {}
  VehicleController *ConstructController(VehicleConstraint &constraint) const override {
    return new Car(*this, constraint, index);
  }

private:
  uint32_t index;
};

/// Jolt's motorcycle settings, whose controller is ours (`Motorcycle`): its lean set live.
class MotorcycleSettings final : public MotorcycleControllerSettings {
public:
  explicit MotorcycleSettings(uint32_t index) : index(index) {}
  VehicleController *ConstructController(VehicleConstraint &constraint) const override {
    return new Motorcycle(*this, constraint, index);
  }

private:
  uint32_t index;
};

/// Jolt's tracked settings, whose controller is ours (`Tracked`), made for the vehicle at `index`.
class TrackedSettings final : public TrackedVehicleControllerSettings {
public:
  explicit TrackedSettings(uint32_t index) : index(index) {}
  VehicleController *ConstructController(VehicleConstraint &constraint) const override {
    return new Tracked(*this, constraint, index);
  }

private:
  uint32_t index;
};

/// A tyre's settings, its grip curves holding as many points as a tune may give them: set again
/// in place, they never grow.
Ref<WheelSettings> tyre() {
  auto *wheel = new WheelSettingsWV;
  wheel->mLongitudinalFriction.Reserve(GRIP_POINTS);
  wheel->mLateralFriction.Reserve(GRIP_POINTS);
  return wheel;
}

/// A tracked vehicle's controller (`Tracked`), for the vehicle at `index`: each side's wheels one
/// track, driven by its sprocket — the wheel `sprockets` names on its side, else the one whose role
/// is a sprocket's.
VehicleControllerSettings *trackedOf(const VehicleWords &v, uint32_t index) {
  auto *tracked = new TrackedSettings(index);
  for (uint32_t i = 0; i < v.count(); ++i) {
    const uint32_t side = f32(v.wheels[i] + WHEEL_AT_X) < 0 ? 0 : 1;
    VehicleTrackSettings &track = tracked->mTracks[side];
    track.mWheels.push_back(i);
    const float named = v.at(VEHICLE_AT_SPROCKETS + side);
    const bool role = (uint32_t(f32(v.wheels[i] + WHEEL_AT_ROLE)) & WHEEL_ROLE_SPROCKET) != 0;
    if (named == NOT_GIVEN ? role : uint32_t(named) == i) track.mDrivenWheel = i;
  }
  return tracked;
}

}  // namespace

/// Gives `body` the shape `shape` and the mass properties the body was made with for `mass` (its
/// mass, that shape's inertia scaled to it: `commands.cpp`), keeping its origin where it is; the
/// joints on it follow their anchors.
void reshape(Body &body, const Shape *shape, const Shape *mass) {
  Vec3 moved = shape->GetCenterOfMass() - body.GetShape()->GetCenterOfMass();
  MotionProperties &motion = *body.GetMotionProperties();
  MassProperties properties = mass->GetMassProperties();
  properties.ScaleToMass(1.0f / std::max(motion.GetInverseMass(), 1e-9f));
  world().system->GetBodyInterfaceNoLock().SetShape(body.GetID(), shape, false, EActivation::Activate);
  motion.SetMassProperties(motion.GetAllowedDOFs(), properties);
  for (const Ref<Constraint> &constraint : world().system->GetConstraints())
    constraint->NotifyShapeChanged(body.GetID(), moved);
}

/// The body of the VEHICLE `v` made a vehicle's. Its centre of mass is lowered to the
/// bottom of its shape, midway between its wheels along and across (`OffsetCenterOfMassShape`): a body of even density has it at mid-height, where a
/// machine's heavy engine, floor and axles are not. And its running gear is made solid: Jolt only
/// casts its wheels, so another body would slip under the body among them. A box over the wheels'
/// footprint, from the body's bottom down to their lowest point raised by the suspension's longest
/// travel (at full bump the body sinks less than that: it never touches flat ground), joins the
/// shape; the mass and inertia stay the body's own shape's.
void lower(Body &body, const VehicleWords &v) {
  float x = 0, z = 0, count = float(v.count()), travel = 0;
  AABox gear;
  for (const uint32_t *wheel : v.wheels) {
    x += f32(wheel + WHEEL_AT_X), z += f32(wheel + WHEEL_AT_Z);
    travel = std::max(travel, f32(wheel + WHEEL_AT_SUSPENSION_TRAVEL));
    float radius = f32(wheel + WHEEL_AT_RADIUS), half = f32(wheel + WHEEL_AT_WIDTH) / 2;
    gear.Encapsulate(vec3(wheel) - Vec3(half, radius, radius));
    gear.Encapsulate(vec3(wheel) + Vec3(half, radius, radius));
  }
  const Shape &shape = *body.GetShape();
  Vec3 centre = shape.GetCenterOfMass();
  // Jolt's local bounds are about the centre of mass; the wheels are in the body's frame.
  float bottom = centre.GetY() + shape.GetLocalBounds().mMin.GetY();
  Vec3 low(x / count, bottom, z / count);
  Ref<Shape> mass = new OffsetCenterOfMassShape(&shape, low - centre);
  gear.mMin.SetY(gear.mMin.GetY() + travel);
  gear.mMax.SetY(bottom);
  if (gear.mMin.GetY() >= bottom) return reshape(body, mass, mass);
  StaticCompoundShapeSettings solid;
  solid.AddShape(Vec3::sZero(), Quat::sIdentity(), &shape);
  solid.AddShape(gear.GetCenter(), Quat::sIdentity(), new BoxShape(gear.GetExtent()));
  Ref<Shape> hull = solid.Create().Get();
  reshape(body, new OffsetCenterOfMassShape(hull, low - hull->GetCenterOfMass()), mass);
}

float barStiffness(const BarSpring &bar, float dt) {
  // Jolt adds a bar's `stiffness × travel × dt` to its wheels' suspension constraint as a
  // velocity bias, which the soft spring turns into an impulse through its effective mass
  // `1 / (1 / felt + softness)`, softness `1 / (dt (c + dt k))` (`SpringPart.h`) of the springs'
  // own stiffness `k` and damping `c`, dt the page's fixed step, the only one a vehicle is driven
  // by: the stiffness handed to Jolt is the bar's over that mass, so that the bar pushes with its
  // own N/m at any mass.
  const float softness = 1 / (dt * (bar.damping + dt * bar.stiffness));
  return bar.own * (1 / bar.felt + softness);
}

void readVehicle(const uint32_t *w, VehicleWords &into) {
  into.w = w;
  const uint32_t *at = w + VEHICLE_WORDS;
  // Each list: its count, then its items, `size` words each; a count below 0 holds none.
  auto list = [&at](const uint32_t *&items, int &count, uint32_t size) {
    count = int(f32(at++));
    items = at;
    if (count > 0) at += uint32_t(count) * size;
  };
  list(into.torque, into.torqueCount, 2);
  list(into.gears, into.gearCount, 1);
  list(into.reverse, into.reverseCount, 1);
  list(into.differentials, into.differentialCount, DIFFERENTIAL_WORDS);
  list(into.bars, into.barCount, ANTI_ROLL_BAR_WORDS);
  into.wheels.clear();
  for (uint32_t i = 0; i < into.count(); ++i) {
    into.wheels.push_back(at);
    const uint32_t points = uint32_t(f32(at + WHEEL_AT_LONGITUDINAL_GRIP)) + uint32_t(f32(at + WHEEL_AT_LATERAL_GRIP));
    at += WHEEL_WORDS + 2 * points;
  }
}

VehicleConstraintSettings settingsOf(const VehicleWords &v, Vehicle &vehicle) {
  VehicleConstraintSettings settings;
  settings.mUp = UP;
  settings.mForward = FORWARD;
  vehicle.wheels.clear();
  for (const uint32_t *p : v.wheels) {
    Ref<WheelSettings> wheel = v.kind() == TRACKED ? Ref<WheelSettings>(new WheelSettingsTV) : tyre();
    // The suspension hangs from one radius above the wheel at full bump.
    const float radius = f32(p + WHEEL_AT_RADIUS);
    wheel->mRadius = radius;
    wheel->mWidth = f32(p + WHEEL_AT_WIDTH);
    wheel->mSuspensionMinLength = radius;
    wheel->mSuspensionMaxLength = radius + f32(p + WHEEL_AT_SUSPENSION_TRAVEL);
    wheel->mSuspensionDirection = vec3(p + WHEEL_AT_SUSPENSION_DIRECTION).Normalized();
    settings.mWheels.push_back(wheel);
    vehicle.wheels.push_back(wheel);
  }
  const uint32_t index = vehicle.id & INDEX_MASK;
  if (v.kind() == TRACKED) settings.mController = trackedOf(v, index);
  else if (v.kind() == MOTORCYCLE) settings.mController = new MotorcycleSettings(index);
  else settings.mController = new CarSettings(index);
  return settings;
}

}  // namespace trillion
