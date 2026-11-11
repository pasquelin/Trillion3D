// The world's vehicles: Jolt's own `VehicleConstraint` on a body, driven by its wheeled, motorcycle
// or tracked controller — engine, gearbox, differentials, suspension and anti-roll bars are
// the physics module's, never rewritten, set from the page's machine (`vehicleSettings.cpp`). Here
// only the driver's pedals and wheel become the controller's input, and each step's wheels are
// written back for the page to draw. Word layouts:
// `packages/sdk-core/src/physics/vehicle/vehicleLayout.ts` (VEHICLE, UNVEHICLE, DRIVE).
#include "binding.h"
#include "slotLists.h"
#include "terrain.h"
#include "vehicleSettings.h"
#include "words.h"

#include <Jolt/Physics/Body/BodyLock.h>
#include <Jolt/Physics/Collision/Shape/BoxShape.h>
#include <Jolt/Physics/Collision/Shape/OffsetCenterOfMassShape.h>
#include <Jolt/Physics/Collision/Shape/StaticCompoundShape.h>
#include <Jolt/Physics/Vehicle/TrackedVehicleController.h>
#include <Jolt/Physics/Vehicle/VehicleConstraint.h>
#include <Jolt/Physics/Vehicle/WheeledVehicleController.h>

#include <algorithm>
#include <cmath>

using namespace JPH;

namespace trillion {

namespace {

/// Below this forward speed a vehicle stands still: the brake pedal then backs it up, and a
/// tracked vehicle steered turns on the spot (m/s; 0.1 and 1).
constexpr float STOPPED = 0.1f, PIVOT = 1.0f;
/// Writes of a resting vehicle's state before it goes quiet until it moves: the step it fell
/// asleep measured its wheels before, the next after; the page keeps the last one.
constexpr uint32_t REST_WRITES = 2;

struct Vehicle {
  Ref<VehicleConstraint> constraint;
  /** The body's shape before its centre of mass was lowered, given back when the vehicle leaves. */
  RefConst<Shape> shape;
  /** The page's vehicle id, the body's slot, the kind, its position in `onBody`'s list there. */
  uint32_t id = 0, body = 0, kind = 0, onBodyAt = 0;
  /** The driver's input (DRIVE), and the wheel as the hand has turned it so far. */
  float throttle = 0, brake = 0, steer = 0, handbrake = 0, steered = 0;
  /** Of full lock per second, and a tracked vehicle's inner track ratio (vehicleSpec.ts). */
  float steerRate = 4, trackTurn = 0.6f;
  /** Not driven since it was made or last stood still: it holds its brakes (`applyInput`). */
  bool parked = true;
  /** Its anti-roll bars' springs, in the constraint's order: made again at a new step. */
  std::vector<BarSpring> bars;
};

std::vector<Vehicle> vehicles;
/** The vehicles (their index in `vehicles`) on each body slot: a body's removal takes out its own
 *  without walking every vehicle (PHY-15). */
SlotLists<uint32_t> onBody;
/** After a step, the vehicles' state (`VEHICLE_STATE_WORDS`, `WHEEL_STATE_WORDS` per wheel). */
std::vector<uint32_t> state;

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

/// The body of the VEHICLE command `w` made a vehicle's. Its centre of mass is lowered to the
/// bottom of its shape, midway between its wheels along and across (`OffsetCenterOfMassShape`): a body of even density has it at mid-height, where a
/// machine's heavy engine, floor and axles are not. And its running gear is made solid: Jolt only
/// casts its wheels, so another body would slip under the body among them. A box over the wheels'
/// footprint, from the body's bottom down to their lowest point raised by the suspension's travel
/// (at full bump the body sinks less than that: it never touches flat ground), joins the shape;
/// the mass and inertia stay the body's own shape's.
void lower(Body &body, const uint32_t *w) {
  const uint32_t *first = w + VEHICLE_WORDS, *end = first + w[4] * WHEEL_WORDS;
  float x = 0, z = 0, count = float(w[4]), travel = f32(w + 5 + 26);
  AABox gear;
  for (const uint32_t *wheel = first; wheel < end; wheel += WHEEL_WORDS) {
    x += f32(wheel), z += f32(wheel + 2);
    float radius = f32(wheel + 3), half = f32(wheel + 4) / 2;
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

void remove(Vehicle &vehicle) {
  if (vehicle.constraint) {
    if (const uint32_t *moved = onBody.removeAt(vehicle.body, vehicle.onBodyAt)) vehicles[*moved].onBodyAt = vehicle.onBodyAt;
    world().system->RemoveStepListener(vehicle.constraint);
    world().system->RemoveConstraint(vehicle.constraint);
    reshape(*vehicle.constraint->GetVehicleBody(), vehicle.shape, vehicle.shape);
  }
  vehicle = Vehicle();
}

void add(const uint32_t *w) {
  uint32_t id = w[1], index = id & INDEX_MASK, engine = w[3], slotIndex = engine & INDEX_MASK;
  if (index >= vehicles.size()) vehicles.resize(index + 1);
  remove(vehicles[index]);
  const std::vector<Slot> &slots = world().slots;
  // A body refused or gone since the page wrote the vehicle: the page takes it out in turn.
  if (w[2] > TRACKED || slotIndex >= slots.size() || !slots[slotIndex].used || slots[slotIndex].engine != engine) return;
  BodyLockWrite lock(world().system->GetBodyLockInterfaceNoLock(), slots[slotIndex].id);
  if (!lock.Succeeded() || !lock.GetBody().IsDynamic() || !lock.GetBody().IsRigidBody()) return;
  Vehicle &vehicle = vehicles[index];
  vehicle.shape = lock.GetBody().GetShape();
  lower(lock.GetBody(), w);
  vehicle.constraint = new VehicleConstraint(lock.GetBody(), settingsOf(w, lock.GetBody(), vehicle.bars));
  if (w[2] == TRACKED) vehicle.constraint->SetVehicleCollisionTester(new WheelRay(lock.GetBody().GetObjectLayer(), UP));
  // A motorcycle's tyre is rounded across (the whole half width as convex radius, as the
  // motorcycle's cast does): leaned, it rolls on its shoulder rather than on an edge.
  else vehicle.constraint->SetVehicleCollisionTester(new WheelCylinder(lock.GetBody().GetObjectLayer(), w[2] == MOTORCYCLE ? 1.0f : 0.1f));
  vehicle.id = id, vehicle.body = slotIndex, vehicle.kind = w[2];
  vehicle.onBodyAt = onBody.add(slotIndex, index);
  float steerTime = f32(w + 5 + 29);
  vehicle.steerRate = steerTime > 0 ? 1.0f / steerTime : FLT_MAX;
  vehicle.trackTurn = Clamp(f32(w + 5 + 31), 0.01f, 1.0f);
  world().system->AddConstraint(vehicle.constraint);
  world().system->AddStepListener(vehicle.constraint);
}

/// The body's speed along its forward axis, m/s: negative rolling back.
float forwardSpeed(const Body &body) { return (body.GetRotation().Conjugated() * body.GetLinearVelocity()).Dot(FORWARD); }

/// The vehicle's engine, whichever its controller.
VehicleEngine &vehicleEngine(Vehicle &v) {
  VehicleController *controller = v.constraint->GetController();
  if (v.kind == TRACKED) return static_cast<TrackedVehicleController *>(controller)->GetEngine();
  return static_cast<WheeledVehicleController *>(controller)->GetEngine();
}

/// The vehicle's gearbox, whichever its controller.
const VehicleTransmission &vehicleGearbox(const Vehicle &v) {
  const VehicleController *controller = v.constraint->GetController();
  if (v.kind == TRACKED) return static_cast<const TrackedVehicleController *>(controller)->GetTransmission();
  return static_cast<const WheeledVehicleController *>(controller)->GetTransmission();
}

/// Hands the driver's input to the controller: the brake pedal backs a vehicle up once it stands
/// still, the accelerator brakes one rolling back first, and a steered tracked vehicle slows its
/// inner track, or turns on the spot at a standstill. Parked — not driven
/// since it was made or since it last stood still with its pedals released — a vehicle holds its
/// brakes: set down on a slope it stays where it landed instead of rolling down it forever, and
/// Jolt lets it sleep (`parkedVehicles.test.ts`). Driven then released, it coasts until it stops.
/// Jolt lets a vehicle sleep only once its engine idles (`VehicleEngine::AllowSleep`): left to spin
/// down from 2,500 rpm for seven seconds, a car braked to a stop stayed awake, its body shaking
/// 0.4 mm a step on its brakes, so a parked one idles at once. A tracked vehicle pivoting on the
/// spot is parked too, but drives: its engine runs.
void applyInput(Vehicle &v, float dt) {
  const Body &body = *v.constraint->GetVehicleBody();
  float speed = forwardSpeed(body);
  float turn = dt * v.steerRate;
  v.steered += Clamp(v.steer - v.steered, -turn, turn);
  float forward = v.throttle, brake = v.brake;
  if (forward > 0 || brake > 0) v.parked = false;
  else if (std::abs(speed) < STOPPED) v.parked = true;
  // An engine of no torque (`maxTorque` 0) drives nothing, as Unreal's gives its wheels none
  // (`FSimpleEngineSim`): Jolt holds an engine at its idle whatever its torque
  // (`VehicleEngine::ClampRPM`), which in gear would creep the vehicle. It stays in neutral.
  VehicleEngine &engine = vehicleEngine(v);
  bool drives = engine.mMaxTorque > 0;
  if (!drives) forward = 0;
  else if (brake > 0 && forward == 0 && speed < STOPPED) forward = -brake, brake = 0;
  else if (forward > 0 && speed < -STOPPED) brake = forward, forward = 0;
  VehicleController *controller = v.constraint->GetController();
  float left = 1, right = 1;
  if (v.kind == TRACKED) {
    float amount = std::abs(v.steered);
    float &inner = v.steered > 0 ? right : left;
    if (drives && amount > 0 && forward == 0 && brake == 0 && std::abs(speed) < PIVOT) forward = amount, inner = -1;
    else inner = 1 - amount * (1 - v.trackTurn);
  }
  if (v.parked && forward == 0) {
    brake = 1;
    if (!engine.AllowSleep()) engine.SetCurrentRPM(engine.mMinRPM);
  }
  if (v.kind == TRACKED)
    return static_cast<TrackedVehicleController *>(controller)->SetDriverInput(forward, left, right, std::max(brake, v.handbrake));
  // Leaned, a motorcycle brakes less, or it slides out from under its rider.
  if (v.kind == MOTORCYCLE && brake > 0) {
    Vec3 up = body.GetRotation() * UP, ahead = body.GetRotation() * FORWARD;
    float lean = std::abs(-world().system->GetGravity().NormalizedOr(-UP).Cross(up).Dot(ahead));
    brake *= (1 - lean) * (1 - lean);
  }
  static_cast<WheeledVehicleController *>(controller)->SetDriverInput(forward, v.steered, brake, v.handbrake);
}

/// The vehicle the page's id `id` names, or none: taken out, or its slot another's since.
Vehicle *vehicleOf(uint32_t id) {
  const uint32_t index = id & INDEX_MASK;
  return index < vehicles.size() && vehicles[index].constraint && vehicles[index].id == id ? &vehicles[index] : nullptr;
}

}  // namespace

uint32_t vehicleCommand(const uint32_t *w) {
  if (w[0] == VEHICLE) {
    add(w);
    return VEHICLE_WORDS + w[4] * WHEEL_WORDS;
  }
  Vehicle *vehicle = vehicleOf(w[1]);
  if (w[0] == UNVEHICLE) {
    if (vehicle) remove(*vehicle);
    return UNVEHICLE_WORDS;
  }
  if (vehicle) {
    vehicle->throttle = f32(w + 2), vehicle->brake = f32(w + 3), vehicle->steer = f32(w + 4), vehicle->handbrake = f32(w + 5);
    world().system->GetBodyInterfaceNoLock().ActivateBody(vehicle->constraint->GetVehicleBody()->GetID());
  }
  return DRIVE_WORDS;
}

void dropVehicles(uint32_t index) {
  // A copy, since removing unlists; in the order of `vehicles`, as a walk over all of them went.
  static std::vector<uint32_t> on;
  on = onBody.at(index);
  std::sort(on.begin(), on.end());
  for (uint32_t v : on) remove(vehicles[v]);
}

void driveVehicles(float dt) {
  if (dt <= 0) return;
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (Vehicle &vehicle : vehicles) {
    if (!vehicle.constraint) continue;
    applyInput(vehicle, dt);
    // Past its rest writes, its wheels are not cast while inactive (0; the default 1 casts every
    // step): the running gear is part of the body's own shape (`lower`), so what moves into the
    // wheels meets the body and wakes it, and the wheels are cast again once it is awake.
    const Slot &slot = world().slots[vehicle.body];
    vehicle.constraint->SetNumStepsBetweenCollisionTestInactive(slot.restWrites >= REST_WRITES ? 0 : 1);
    // A vehicle driven, or whose wheel still turns back, stays awake.
    if (vehicle.throttle > 0 || vehicle.brake > 0 || vehicle.handbrake > 0 || vehicle.steered != 0)
      bodies.ActivateBody(vehicle.constraint->GetVehicleBody()->GetID());
  }
}

void writeVehicles() {
  state.clear();
  auto put = [](float value) { putF32(&state.emplace_back(), value); };
  for (Vehicle &vehicle : vehicles) {
    if (!vehicle.constraint) continue;
    const Body &body = *vehicle.constraint->GetVehicleBody();
    // At rest, its state is written `REST_WRITES` times, then not until it moves.
    if (world().slots[vehicle.body].rests(body.IsActive(), REST_WRITES)) continue;
    const VehicleEngine &engine = vehicleEngine(vehicle);
    const VehicleTransmission &gearbox = vehicleGearbox(vehicle);
    uint32_t count = uint32_t(vehicle.constraint->GetWheels().size());
    state.push_back(vehicle.id);
    state.push_back(count);
    put(forwardSpeed(body));
    put(engine.GetCurrentRPM());
    put(float(gearbox.GetCurrentGear()));
    for (uint32_t i = 0; i < count; ++i) {
      Mat44 pose = vehicle.constraint->GetWheelLocalTransform(i, RIGHT, UP);
      Vec3 at = pose.GetTranslation();
      Quat turn = pose.GetQuaternion();
      for (float value : {at.GetX(), at.GetY(), at.GetZ(), turn.GetX(), turn.GetY(), turn.GetZ(), turn.GetW()}) put(value);
    }
  }
}

bool saveVehicle(uint32_t id, StateRecorder &out) {
  const Vehicle *vehicle = vehicleOf(id);
  if (!vehicle) return false;
  vehicle->constraint->SaveState(out);
  out.Write(vehicle->steered);
  out.Write(vehicle->parked);
  return true;
}

bool restoreVehicle(uint32_t id, StateRecorder &in) {
  Vehicle *vehicle = vehicleOf(id);
  if (!vehicle) return false;
  vehicle->constraint->RestoreState(in);
  in.Read(vehicle->steered);
  in.Read(vehicle->parked);
  return true;
}

void restepVehicles() {
  for (Vehicle &vehicle : vehicles) {
    if (!vehicle.constraint) continue;
    VehicleAntiRollBars &bars = vehicle.constraint->GetAntiRollBars();
    for (size_t i = 0; i < bars.size(); ++i) bars[i].mStiffness = barStiffness(vehicle.bars[i], world().fixedStep);
  }
}

}  // namespace trillion

extern "C" {

/// The vehicles' state after the last step (`vehicleLayout.ts`): its words, then their count.
const uint32_t *jolt_vehicles() { return trillion::state.data(); }
uint32_t jolt_vehicle_words() { return uint32_t(trillion::state.size()); }

}  // extern "C"
