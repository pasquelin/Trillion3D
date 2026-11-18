// The world's vehicles: Jolt's own `VehicleConstraint` on a body, driven by its wheeled, motorcycle
// or tracked controller — engine, gearbox, differentials, suspension and anti-roll bars are
// the physics module's, never rewritten, set from the page's machine (`vehicleSettings.cpp`) and
// set again in place by its tunes (`vehicleTune.cpp`). Here only the driver's pedals, wheel and gear
// become the controller's input, the wheels meet the ground's own friction, and each step's wheels —
// their poses and their tyres — are written back for the page. Word layouts:
// `packages/sdk-core/src/physics/vehicle/vehicleLayout.ts` (VEHICLE, VEHICLE_TUNE, UNVEHICLE, DRIVE).
#include "binding.h"
#include "slotLists.h"
#include "terrain.h"
#include "vehicleSettings.h"
#include "words.h"

#include <Jolt/Physics/Body/BodyLock.h>
#include <Jolt/Physics/Vehicle/TrackedVehicleController.h>
#include <Jolt/Physics/Vehicle/VehicleConstraint.h>
#include <Jolt/Physics/Vehicle/WheeledVehicleController.h>

#include <algorithm>
#include <cmath>

using namespace JPH;

namespace trillion {

/// The friction a wheel meets on its ground: Jolt's own rule — the root of the tyre's by the
/// ground's — with the ground's read where the wheel touches it, a terrain's quad's material, else
/// the body's own (`frictionAt`), where Jolt's reads the body's alone. A wheel's grip scale is in
/// its tyre's own (`vehicleWheelsTune.cpp` carried). A plain function of its arguments alone:
/// Jolt copies it for each wheel at each step, a copy that allocates nothing.
void combineFriction(uint, float &longitudinal, float &lateral, const Body &ground, const SubShapeID &part) {
  const float friction = frictionAt(ground, part);
  longitudinal = Sqrt(longitudinal * friction);
  lateral = Sqrt(lateral * friction);
}

namespace {

/// Below this forward speed a vehicle stands still: the brake pedal then backs it up, and a
/// tracked vehicle steered turns on the spot (m/s; 0.1 and 1).
constexpr float STOPPED = 0.1f, PIVOT = 1.0f;
/// Writes of a resting vehicle's state before it goes quiet until it moves: the step it fell
/// asleep measured its wheels before, the next after; the page keeps the last one.
constexpr uint32_t REST_WRITES = 2;

std::vector<Vehicle> vehicles;
/** The VEHICLE or VEHICLE_TUNE being run, read: its wheel list keeps its storage. */
VehicleWords words;
/** The vehicles (their index in `vehicles`) on each body slot: a body's removal takes out its own
 *  without walking every vehicle (PHY-15). */
SlotLists<uint32_t> onBody;
/** After a step, the vehicles' state (`VEHICLE_STATE_WORDS`, then `WHEEL_POSE_WORDS` per wheel,
 *  then `WHEEL_TYRE_WORDS` per wheel). */
std::vector<uint32_t> state;

void remove(Vehicle &vehicle) {
  if (vehicle.constraint) {
    if (const uint32_t *moved = onBody.removeAt(vehicle.body, vehicle.onBodyAt)) vehicles[*moved].onBodyAt = vehicle.onBodyAt;
    world().system->RemoveStepListener(vehicle.constraint);
    world().system->RemoveConstraint(vehicle.constraint);
    reshape(*vehicle.constraint->GetVehicleBody(), vehicle.shape, vehicle.shape);
  }
  vehicle = Vehicle();
}

void add(const VehicleWords &v) {
  const uint32_t *w = v.w;
  uint32_t id = w[VEHICLE_AT_ID], index = id & INDEX_MASK, engine = w[VEHICLE_AT_BODY], slotIndex = engine & INDEX_MASK;
  if (index >= vehicles.size()) vehicles.resize(index + 1);
  remove(vehicles[index]);
  const std::vector<Slot> &slots = world().slots;
  // A body refused or gone since the page wrote the vehicle: the page takes it out in turn.
  if (v.kind() > TRACKED || slotIndex >= slots.size() || !slots[slotIndex].used || slots[slotIndex].engine != engine) return;
  BodyLockWrite lock(world().system->GetBodyLockInterfaceNoLock(), slots[slotIndex].id);
  if (!lock.Succeeded() || !lock.GetBody().IsDynamic() || !lock.GetBody().IsRigidBody()) return;
  Vehicle &vehicle = vehicles[index];
  vehicle.shape = lock.GetBody().GetShape();
  lower(lock.GetBody(), v);
  vehicle.id = id, vehicle.body = slotIndex, vehicle.kind = v.kind();
  vehicle.constraint = new VehicleConstraint(lock.GetBody(), settingsOf(v, vehicle));
  vehicle.constraint->SetCombineFriction(combineFriction);
  tuneVehicle(vehicle, v);
  // It starts at idle, its tune having held Jolt's own start to its speeds.
  VehicleEngine &started = engineOf(vehicle);
  started.SetCurrentRPM(started.mMinRPM);
  vehicle.onBodyAt = onBody.add(slotIndex, index);
  world().system->AddConstraint(vehicle.constraint);
  world().system->AddStepListener(vehicle.constraint);
}

/// The body's speed along its forward axis, m/s: negative rolling back.
float forwardSpeed(const Body &body) { return (body.GetRotation().Conjugated() * body.GetLinearVelocity()).Dot(FORWARD); }

/// Hands the driver's input to the controller, its pedals and its wheel as the foot and the hand
/// have moved them so far (`pressPedals`): the brake pedal backs a vehicle up once it stands
/// still, the accelerator brakes one rolling back first — an automatic gearbox's; a manual one's
/// driver shifts to reverse himself —, and a steered tracked vehicle slows its
/// inner track, or turns on the spot at a standstill. Parked — not driven
/// since it was made or since it last stood still with its pedals released — a vehicle holds its
/// brakes: set down on a slope it stays where it landed instead of rolling down it forever, and
/// Jolt lets it sleep (`parkedVehicles.test.ts`). Driven then released, it slows until it stops
/// (`slowVehicle`), its steered wheels held to their grip (`steerInput`).
/// Jolt lets a vehicle sleep only once its engine idles (`VehicleEngine::AllowSleep`): left to spin
/// down from 2,500 rpm for seven seconds, a car braked to a stop stayed awake, its body shaking
/// 0.4 mm a step on its brakes, so a parked one idles at once. A tracked vehicle pivoting on the
/// spot is parked too, but drives: its engine runs.
void applyInput(Vehicle &v, float dt) {
  Body &body = *v.constraint->GetVehicleBody();
  float speed = forwardSpeed(body);
  pressPedals(v, dt);
  float forward = v.pressed, brake = v.braked;
  if (forward > 0 || brake > 0) v.parked = false;
  else if (std::abs(speed) < STOPPED) v.parked = true;
  // An engine of no torque (`maxTorque` 0) drives nothing: Jolt holds an engine at its idle whatever its torque
  // (`VehicleEngine::ClampRPM`), which in gear would creep the vehicle. It stays in neutral.
  VehicleEngine &engine = engineOf(v);
  bool drives = engine.mMaxTorque > 0;
  if (!drives) forward = 0;
  else if (!v.manual && brake > 0 && forward == 0 && speed < STOPPED) forward = -brake, brake = 0;
  else if (!v.manual && forward > 0 && speed < -STOPPED) brake = forward, forward = 0;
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
  } else slowVehicle(v, body, forward, brake, dt);
  forward = tractionThrottle(v, forward, dt);
  if (v.kind == TRACKED)
    return static_cast<TrackedVehicleController *>(controller)->SetDriverInput(forward, left, right, std::max(brake, v.handbrake));
  // Leaned from the gravity it falls in, a motorcycle brakes less, or it slides out from under its
  // rider.
  if (v.kind == MOTORCYCLE && brake > 0) {
    Vec3 up = body.GetRotation() * UP, ahead = body.GetRotation() * FORWARD;
    float lean = std::abs(-gravityOf(v, body).NormalizedOr(-UP).Cross(up).Dot(ahead));
    brake *= (1 - lean) * (1 - lean);
  }
  static_cast<WheeledVehicleController *>(controller)->SetDriverInput(forward, steerInput(v, body), brake, v.handbrake);
}

/// The vehicle the page's id `id` names, or none: taken out, or its slot another's since.
Vehicle *vehicleOf(uint32_t id) {
  const uint32_t index = id & INDEX_MASK;
  return index < vehicles.size() && vehicles[index].constraint && vehicles[index].id == id ? &vehicles[index] : nullptr;
}

}  // namespace

uint32_t vehicleCommand(const uint32_t *w) {
  Vehicle *vehicle = w[0] == VEHICLE ? nullptr : vehicleOf(w[1]);
  if (w[0] == VEHICLE || w[0] == VEHICLE_TUNE) {
    readVehicle(w, words);
    // A tune of another kind, or of other wheels, is not this vehicle's: the page makes it again.
    if (w[0] == VEHICLE) add(words);
    else if (vehicle && vehicle->kind == words.kind() && vehicle->wheels.size() == words.count()) tuneVehicle(*vehicle, words);
    return w[VEHICLE_AT_WORDS];
  }
  if (w[0] == UNVEHICLE) {
    if (vehicle) remove(*vehicle);
    return UNVEHICLE_WORDS;
  }
  if (vehicle) {
    vehicle->throttle = f32(w + 2), vehicle->brake = f32(w + 3), vehicle->steer = f32(w + 4), vehicle->handbrake = f32(w + 5);
    vehicle->gear = int(f32(w + 6)), vehicle->clutch = f32(w + 7);
    if (vehicle->manual) holdGear(*vehicle);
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
    // A vehicle driven, or whose wheel still turns back or pedal still lets go, stays awake.
    if (vehicle.throttle > 0 || vehicle.brake > 0 || vehicle.handbrake > 0 || vehicle.steered != 0 || vehicle.pressed > 0 ||
        vehicle.braked > 0)
      bodies.ActivateBody(vehicle.constraint->GetVehicleBody()->GetID());
  }
}

namespace {

/// Writes a float word of the vehicles' state.
void put(float value) { putF32(&state.emplace_back(), value); }

/// Writes wheel `i`'s tyre after the step (`WHEEL_TYRE_AT`): whether it touches ground, its
/// compression, its slips (none on a track), its spin, where it touches and what.
void putTyre(const Vehicle &vehicle, uint32_t i) {
  const Wheel &wheel = *vehicle.constraint->GetWheel(i);
  const WheelSettings &settings = *wheel.GetSettings();
  const bool touches = wheel.HasContact();
  const float travel = std::max(settings.mSuspensionMaxLength - settings.mSuspensionMinLength, 1e-6f);
  const WheelWV *tyre = vehicle.kind == TRACKED ? nullptr : static_cast<const WheelWV *>(&wheel);
  const RVec3 at = touches ? wheel.GetContactPosition() : RVec3::sZero();
  for (float value : {touches ? 1.0f : 0.0f, (settings.mSuspensionMaxLength - wheel.GetSuspensionLength()) / travel,
                      tyre ? tyre->mLongitudinalSlip : 0.0f, tyre ? tyre->mLateralSlip : 0.0f, wheel.GetAngularVelocity(),
                      float(at.GetX()), float(at.GetY()), float(at.GetZ())})
    put(value);
  state.push_back(touches ? world().engineOf[wheel.GetContactBodyID().GetIndex()] : MISS);
}

/// Jolt's wheel, to set the part of its ground it touches, which it keeps to itself and its
/// `VehicleConstraint::SaveState` leaves out (its ground's body it carries): a class of its own
/// reaches it, as a pointer to the member of Jolt's. Never made.
struct WheelGround final : Wheel {
  static void set(Wheel &wheel, SubShapeID::Type part) {
    (wheel.*&WheelGround::mContactSubShapeID).SetValue(part);
  }
};

}  // namespace

void writeVehicles() {
  state.clear();
  for (Vehicle &vehicle : vehicles) {
    if (!vehicle.constraint) continue;
    const Body &body = *vehicle.constraint->GetVehicleBody();
    // At rest, its state is written `REST_WRITES` times, then not until it moves.
    if (world().slots[vehicle.body].rests(body.IsActive(), REST_WRITES)) continue;
    uint32_t count = uint32_t(vehicle.constraint->GetWheels().size());
    state.push_back(vehicle.id);
    state.push_back(count);
    put(forwardSpeed(body));
    put(engineOf(vehicle).GetCurrentRPM());
    put(float(gearboxOf(vehicle).GetCurrentGear()));
    for (uint32_t i = 0; i < count; ++i) {
      Mat44 pose = vehicle.constraint->GetWheelLocalTransform(i, RIGHT, UP);
      Vec3 at = pose.GetTranslation();
      Quat turn = pose.GetQuaternion();
      for (float value : {at.GetX(), at.GetY(), at.GetZ(), turn.GetX(), turn.GetY(), turn.GetZ(), turn.GetW()}) put(value);
    }
    for (uint32_t i = 0; i < count; ++i) putTyre(vehicle, i);
  }
}

bool saveVehicle(uint32_t id, StateRecorder &out) {
  const Vehicle *vehicle = vehicleOf(id);
  if (!vehicle) return false;
  vehicle->constraint->SaveState(out);
  out.Write(vehicle->steered);
  out.Write(vehicle->parked);
  out.Write(vehicle->pressed);
  out.Write(vehicle->braked);
  // What Jolt's own state leaves out of each wheel and the next step reads before it casts the
  // wheels again: the part of its ground it touches — whose friction a quad of a painted height
  // field has, Jolt's friction on a step that casts no wheel and the throttle's
  // (`tractionThrottle`) at the first — and, but on a track, the slip its tyre last met, which
  // holds back the throttle of a tyre spinning past its peak.
  for (const Wheel *wheel : vehicle->constraint->GetWheels()) {
    out.Write(wheel->GetContactSubShapeID().GetValue());
    if (vehicle->kind != TRACKED) out.Write(static_cast<const WheelWV *>(wheel)->mLongitudinalSlip);
  }
  return true;
}

bool restoreVehicle(uint32_t id, StateRecorder &in) {
  Vehicle *vehicle = vehicleOf(id);
  if (!vehicle) return false;
  vehicle->constraint->RestoreState(in);
  in.Read(vehicle->steered);
  in.Read(vehicle->parked);
  in.Read(vehicle->pressed);
  in.Read(vehicle->braked);
  for (Wheel *wheel : vehicle->constraint->GetWheels()) {
    SubShapeID::Type part = 0;
    in.Read(part);
    WheelGround::set(*wheel, part);
    if (vehicle->kind != TRACKED) in.Read(static_cast<WheelWV *>(wheel)->mLongitudinalSlip);
  }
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
