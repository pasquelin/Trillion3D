// The world's vehicles: Jolt's own `VehicleConstraint` on a body, driven by its wheeled, motorcycle
// or tracked controller — engine, gearbox, differentials, suspension and anti-roll bars are
// the physics module's, never rewritten, set from the page's machine (`vehicleSettings.cpp`) and
// set again in place by its tunes (`vehicleTune.cpp`). Here only the driver's pedals, wheel and gear
// become the controller's input, the wheels meet the ground's own friction, a locked tyre slides
// against its slide, and each step's wheels — their poses and their tyres — are written back for
// the page. Word layouts:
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

/// The most tyre `i` of the vehicle `constraint` grips along and across itself at a step, N·s
/// (Jolt's `TireMaxImpulseCallback`; `lift` the impulse its spring pressed it with, `angle` the
/// angle of its slide to the wheel): Jolt's own, its friction along and across times `lift`, each
/// by itself — but for a tyre its brakes hold still while it slides past a walking pace. A locked
/// tread slides on the ground as any block does, its friction all against its slide: its friction
/// along, its curve's at its slip, shared between along and across by the slide's angle. Each held
/// by itself, a locked tyre gripped across as one rolling, and a car steered on its locked tyres
/// turned as it did rolling. A turning wheel's tread grips the ground, its own curves' then; at a
/// walking pace and below a slide's direction is no tyre's, and the brakes hold the wheel still as
/// they would a parked vehicle. A wheel the anti-lock brakes is held still only by a brake past
/// what its tyre grips at the step (`stepDrivetrain`), a tread truly sliding.
void slideGrip(const VehicleConstraint &constraint, uint i, float &along, float &across, float lift,
               float frictionAlong, float frictionAcross, float angle) {
  along = frictionAlong * lift, across = frictionAcross * lift;
  const Wheel &wheel = *constraint.GetWheel(i);
  // Called at each of the solver's velocity steps: the slide's square against the pace's, no root.
  if (wheel.GetAngularVelocity() != 0 ||
      patchVelocity(*constraint.GetVehicleBody(), wheel).LengthSq() <= WALKING_PACE * WALKING_PACE)
    return;
  across = along * std::sin(angle), along *= std::cos(angle);
}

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
/** The length of the last step taken, s: the tyres' loads are the impulses of its springs over it. */
float stepped = 0;

void remove(Vehicle &vehicle) {
  if (vehicle.constraint) {
    if (const uint32_t *moved = onBody.removeAt(vehicle.body, vehicle.onBodyAt)) vehicles[*moved].onBodyAt = vehicle.onBodyAt;
    world().system->RemoveStepListener(vehicle.constraint);
    world().system->RemoveConstraint(vehicle.constraint);
    // The last vehicle on its body to leave gives the body its own shape and damping back: one
    // leaving another behind gave it them while the other still drove on it.
    if (onBody.at(vehicle.body).empty()) {
      Body &body = *vehicle.constraint->GetVehicleBody();
      reshape(body, vehicle.shape, vehicle.shape);
      body.GetMotionProperties()->SetLinearDamping(vehicle.damping);
    }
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
  // The body's own shape and damping, which the first vehicle on it reads and every other takes
  // from it: a second read the first's lowered shape and its damping of none.
  const std::vector<uint32_t> &on = onBody.at(slotIndex);
  const Vehicle *first = on.empty() ? nullptr : &vehicles[on[0]];
  vehicle.shape = first ? first->shape.GetPtr() : lock.GetBody().GetShape();
  vehicle.damping = first ? first->damping : lock.GetBody().GetMotionProperties()->GetLinearDamping();
  lower(lock.GetBody(), v);
  vehicle.id = id, vehicle.body = slotIndex, vehicle.kind = v.kind();
  vehicle.constraint = new VehicleConstraint(lock.GetBody(), settingsOf(v, vehicle));
  vehicle.constraint->SetCombineFriction(combineFriction);
  if (vehicle.kind != TRACKED) {
    const VehicleConstraint *made = vehicle.constraint;
    static_cast<WheeledVehicleController *>(vehicle.constraint->GetController())
        ->SetTireMaxImpulseCallback([made](uint i, float &along, float &across, float lift, float frictionAlong,
                                           float frictionAcross, float, float angle, float) {
          slideGrip(*made, i, along, across, lift, frictionAlong, frictionAcross, angle);
        });
  }
  tuneVehicle(vehicle, v);
  // It starts at idle, its tune having held Jolt's own start to its speeds.
  setEngine(vehicle, engineOf(vehicle).mMinRPM / VehicleEngine::cAngularVelocityToRPM);
  vehicle.onBodyAt = onBody.add(slotIndex, index);
  world().system->AddConstraint(vehicle.constraint);
  world().system->AddStepListener(vehicle.constraint);
}

/// The body's speed along its forward axis, m/s: negative rolling back.
float forwardSpeed(const Body &body) { return (body.GetRotation().Conjugated() * body.GetLinearVelocity()).Dot(FORWARD); }

/// Hands the driver's input to the controller, its pedals and its wheel as the foot and the hand
/// have moved them so far (`pressPedals`): the brake pedal backs a vehicle up once it stands
/// still, and goes on backing it while it is held without the throttle, the accelerator brakes
/// one rolling back first — an automatic gearbox's; a manual one's driver shifts to reverse
/// himself —, and a steered tracked vehicle slows its inner track, or turns on the spot at a
/// standstill. Parked — not driven since it was made, or standing still with no throttle, its
/// brake pedal held or let go, but backing up on it — a vehicle holds its whole brakes: set down
/// or braked to a stop on a slope it stays where it stopped instead of creeping down it on brakes
/// a velocity constraint alone holds, and Jolt lets it sleep (`parkedVehicles.test.ts`,
/// `vehicleAntiLock.test.ts`). Driven then released, it slows until it stops (`slowVehicle`), its
/// steered wheels held to their grip (`steerInput`). Jolt lets a vehicle sleep only once its
/// engine idles (`VehicleEngine::AllowSleep`): left to spin down from 2,500 rpm for seven seconds,
/// a car braked to a stop stayed awake, its body shaking 0.4 mm a step on its brakes, so a parked
/// one idles at once. A tracked vehicle pivoting on the spot is parked too, but drives: its engine
/// runs. A car's or a motorcycle's engine, clutch and brakes, its anti-lock's among them, are its
/// controller's within the step (`stepDrivetrain`), handed its pedals as they are.
void applyInput(Vehicle &v, float dt) {
  Body &body = *v.constraint->GetVehicleBody();
  float speed = forwardSpeed(body);
  pressPedals(v, dt);
  float forward = v.pressed, brake = v.braked;
  const bool stopped = std::abs(speed) < STOPPED;
  // An engine of no torque (`maxTorque` 0) drives nothing: Jolt holds an engine at its idle whatever its torque
  // (`VehicleEngine::ClampRPM`), which in gear would creep the vehicle. It stays in neutral.
  VehicleEngine &engine = engineOf(v);
  bool drives = engine.mMaxTorque > 0;
  // The brake pedal is an automatic's reverse from a standstill on, while it is held without the
  // throttle: not past one, or a car sliding back fast after a spin, braked, had its brakes let go
  // and its reverse gear pushing the slide on. Rolling forward, it brakes: held reversing whatever
  // its way, a car stopped facing down a slope steeper than its tyres back it up (some 20° on
  // stone, 6° on ice) ran down it, its brakes let go. Rolling forward once its reverse is in and its
  // clutch grips, its reverse gave way: the pedal holds it parked until let go, where braking and
  // backing up again at each stop crept it down. While the reverse goes in, braked to a stop it
  // backs up again: on a gentle slope it rolls forward until the reverse pushes and climbs it.
  const bool backing = drives && !v.manual && brake > 0 && forward == 0;
  const VehicleTransmission &gearbox = gearboxOf(v);
  const bool engaged = gearbox.GetCurrentGear() < 0 && !gearbox.IsSwitchingGear() && gearbox.GetClutchFriction() >= 1;
  v.reverseGaveWay = backing && (v.reverseGaveWay || (v.reversing && engaged && speed >= STOPPED));
  v.reversing = backing && !v.reverseGaveWay && (stopped || (v.reversing && speed < STOPPED));
  if (forward > 0 || v.reversing || (brake > 0 && !stopped)) v.parked = false;
  else if (stopped) v.parked = true;
  if (!drives) forward = 0;
  else if (v.reversing) forward = -brake, brake = 0;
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
    if (!engine.AllowSleep()) setEngine(v, engine.mMinRPM / VehicleEngine::cAngularVelocityToRPM);
  } else slowVehicle(v, body, forward, brake, dt);
  // What a tracked vehicle's engine loses within the step, its tracks' ratios set (`holdEngine`);
  // a car's or a motorcycle's engine and clutch are its controller's (`stepDrivetrain`).
  if (v.kind == TRACKED) {
    static_cast<TrackedVehicleController *>(controller)->SetDriverInput(forward, left, right, std::max(brake, v.handbrake));
    return holdEngine(v, forward, dt);
  }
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

Vehicle &vehicleAt(uint32_t index) { return vehicles[index]; }

uint32_t vehicleCommand(const uint32_t *w) {
  Vehicle *vehicle = w[0] == VEHICLE ? nullptr : vehicleOf(w[1]);
  if (w[0] == VEHICLE || w[0] == VEHICLE_TUNE) {
    readVehicle(w, words);
    // A tune of another kind, or of other wheels, is not this vehicle's: the page makes it again.
    if (w[0] == VEHICLE) add(words);
    // A tune in place wakes its body: a parked car asleep acts on it at once — its grip set to
    // ice's on a slope, it slides —, not once something strikes it.
    else if (vehicle && vehicle->kind == words.kind() && vehicle->wheels.size() == words.count()) {
      tuneVehicle(*vehicle, words);
      world().system->GetBodyInterfaceNoLock().ActivateBody(vehicle->constraint->GetVehicleBody()->GetID());
    }
    return w[VEHICLE_AT_WORDS];
  }
  if (w[0] == UNVEHICLE) {
    if (vehicle) remove(*vehicle);
    return UNVEHICLE_WORDS;
  }
  if (vehicle) {
    const float throttle = f32(w + 2), brake = f32(w + 3), steer = f32(w + 4), handbrake = f32(w + 5), clutch = f32(w + 7);
    const int gear = int(f32(w + 6));
    // A new input wakes it: the page's drive sent again as it was, a parked vehicle sleeps on.
    const bool changed = throttle != vehicle->throttle || brake != vehicle->brake || steer != vehicle->steer ||
                         handbrake != vehicle->handbrake || gear != vehicle->gear || clutch != vehicle->clutch;
    vehicle->throttle = throttle, vehicle->brake = brake, vehicle->steer = steer, vehicle->handbrake = handbrake;
    vehicle->gear = gear, vehicle->clutch = clutch;
    if (vehicle->manual) holdGear(*vehicle);
    if (changed) world().system->GetBodyInterfaceNoLock().ActivateBody(vehicle->constraint->GetVehicleBody()->GetID());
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
  stepped = dt;
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (Vehicle &vehicle : vehicles) {
    if (!vehicle.constraint) continue;
    applyInput(vehicle, dt);
    // Past its rest writes, its wheels are not cast while inactive (0; the default 1 casts every
    // step): the running gear is part of the body's own shape (`lower`), so what moves into the
    // wheels meets the body and wakes it, and the wheels are cast again once it is awake.
    const Slot &slot = world().slots[vehicle.body];
    vehicle.constraint->SetNumStepsBetweenCollisionTestInactive(slot.restWrites >= REST_WRITES ? 0 : 1);
    // Between two casts Jolt foresees a wheel's contact from its last one; a wheel on no ground has
    // none to foresee and waits for its own turn among the wheels (`VehicleConstraint::OnStep`), its
    // spring free meanwhile: so a vehicle cast less often than each step casts every wheel at each
    // step while one of them stands on none. Cast one step in four, the car of `vehicleTread.test.ts`
    // made stood on one tyre at its first step and on its four only at its fourth, sank 15 mm,
    // rolled 5.7 mrad, fell asleep 1.5 mm above its rest still rolled, and woken bore 1 % more on
    // one tyre of an axle than on the other. An interval of 0 never casts, a wheel aloft or not.
    bool aloft = false;
    if (vehicle.castEvery > 1)
      for (const Wheel *wheel : vehicle.constraint->GetWheels()) aloft |= !wheel->HasContact();
    vehicle.constraint->SetNumStepsBetweenCollisionTestActive(aloft ? 1 : vehicle.castEvery);
    // A vehicle driven, or whose wheel still turns back or pedal still lets go, stays awake, its
    // handbrake pulled too; one its foot brake holds parked sleeps (`applyInput`).
    const bool braking = vehicle.brake > 0 || vehicle.braked > 0;
    if (vehicle.throttle > 0 || vehicle.pressed > 0 || vehicle.steered != 0 || vehicle.handbrake > 0 ||
        (braking && !vehicle.parked))
      bodies.ActivateBody(vehicle.constraint->GetVehicleBody()->GetID());
  }
}

namespace {

/// Writes a float word of the vehicles' state.
void put(float value) { putF32(&state.emplace_back(), value); }

/// The speed of `wheel`'s rim after the step, m/s, positive rolling forward: on a tracked vehicle
/// its track's, turned at its sprocket's radius, which Jolt hands its wheels only as the next step
/// starts (`WheelTV::Update`).
float rimSpeed(const Vehicle &vehicle, const Wheel &wheel) {
  if (vehicle.kind != TRACKED) return wheel.GetAngularVelocity() * wheel.GetSettings()->mRadius;
  const auto &tracked = *static_cast<const TrackedVehicleController *>(vehicle.constraint->GetController());
  const VehicleTrack &track = tracked.GetTracks()[static_cast<const WheelTV &>(wheel).mTrackIndex];
  return track.mAngularVelocity * vehicle.constraint->GetWheel(track.mDrivenWheel)->GetSettings()->mRadius;
}

/// Writes what `wheel` of `vehicle` presses and slides on after the step (`WHEEL_TYRE_AT` from
/// `normalX`): the ground's normal, the tyre's load — its spring's impulse over the step —, its
/// tread's slide along the wheel — its rim's speed less the ground's under it — and across, and the
/// rank of the terrain material it touches; none off the ground, and no slide asleep, its body
/// still whatever its wheels last turned at: a parked vehicle's last words draw no mark.
void putGround(const Vehicle &vehicle, const Wheel &wheel) {
  Vec3 normal = Vec3::sZero();
  float load = 0, along = 0, across = 0, rank = -1;
  if (wheel.HasContact()) {
    const Body &body = *vehicle.constraint->GetVehicleBody();
    normal = wheel.GetContactNormal();
    load = stepped > 0 ? liftOf(wheel) / stepped : 0;
    if (body.IsActive()) {
      const Vec3 moving = patchVelocity(body, wheel);
      along = rimSpeed(vehicle, wheel) - moving.Dot(wheel.GetContactLongitudinal());
      across = moving.Dot(wheel.GetContactLateral());
    }
    if (const Body *ground = groundOf(wheel)) rank = float(terrainRankAt(*ground, wheel.GetContactSubShapeID()));
  }
  for (float value : {normal.GetX(), normal.GetY(), normal.GetZ(), load, along, across, rank}) put(value);
}

/// Writes wheel `i`'s tyre after the step (`WHEEL_TYRE_AT`): whether it touches ground, its
/// compression, its slips (none on a track), its spin, where it touches and what, then its ground
/// (`putGround`).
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
  putGround(vehicle, wheel);
}

/// Jolt's wheel, to reach what it keeps to itself of its ground and its
/// `VehicleConstraint::SaveState` leaves out (its ground's body, the point and the normal it
/// touches it at it carries): the part of its ground it touches, that ground's velocity there, and
/// the way the wheel rolls along it — a class of its own reaches them, as pointers to the members
/// of Jolt's. Never made.
struct WheelGround final : Wheel {
  static void set(Wheel &wheel, SubShapeID::Type part) {
    (wheel.*&WheelGround::mContactSubShapeID).SetValue(part);
  }
  template <class W> static auto &moving(W &wheel) { return wheel.*&WheelGround::mContactPointVelocity; }
  template <class W> static auto &along(W &wheel) { return wheel.*&WheelGround::mContactLongitudinal; }
};

/// The controller of the motorcycle `vehicle`, its lean ours (`Motorcycle`).
Motorcycle &bikeOf(const Vehicle &vehicle) { return *static_cast<Motorcycle *>(vehicle.constraint->GetController()); }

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
    // The throttle its engine applied over the step, and its body's mass as the simulation weighs
    // it, kg — from its density where the page gave none —, which the page's knocks are weighed by.
    put(vehicle.applied);
    const float inverse = body.GetMotionProperties()->GetInverseMass();
    put(inverse > 0 ? 1 / inverse : 0.0f);
    // Whether its limiter cut its engine over the step, 1 or 0.
    put(vehicle.limiting ? 1.0f : 0.0f);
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
  out.Write(vehicle->applied);
  out.Write(vehicle->limiting);
  out.Write(vehicle->reversing);
  out.Write(vehicle->reverseGaveWay);
  // Its drivetrain's clutch as the last step left it (`Drivetrain`): engaged or not and in which
  // gear, the way it slipped, what it carried, and the engine's speed as that step started, which
  // Jolt's gearbox reads the engine against; the module replaced engages it, lets it go and shifts
  // as the fresh one does. Then the engine's own speed, which Jolt's holds within its idle and its
  // redline, and a motorcycle's lean's error summed over time, which Jolt's own state leaves out:
  // the fresh module's lean controller would push it as from none.
  out.Write(vehicle->drive.locked);
  out.Write(vehicle->drive.ratio);
  out.Write(vehicle->drive.way);
  out.Write(vehicle->drive.held);
  out.Write(vehicle->drive.readRPM);
  out.Write(vehicle->drive.spin);
  if (vehicle->kind == MOTORCYCLE) out.Write(bikeOf(*vehicle).leanIntegral());
  // The last step's length, the tyres' loads read over it: the fresh module's first run, of no
  // step, writes them as the module replaced did.
  out.Write(stepped);
  // What Jolt's own state leaves out of each wheel and is read before Jolt casts the wheels again:
  // the part of its ground it touches — whose friction a quad of a painted height field has,
  // Jolt's friction and the throttle's (`stepDrivetrain`) on a step that casts no wheel —; the
  // ground's velocity there and the way the wheel rolls along it, the ground's speed under the
  // wheel the throttle's spin cut and the anti-lock read on such a step (`groundAlong`) — left out,
  // the fresh module would read a driven wheel turning on over no ground, a spin past any slip, and
  // cut its throttle —; and, but on a track, the slip its tyre last met, which the page reads of a
  // step that takes none, the carry's own.
  for (const Wheel *wheel : vehicle->constraint->GetWheels()) {
    out.Write(wheel->GetContactSubShapeID().GetValue());
    out.Write(WheelGround::moving(*wheel));
    out.Write(WheelGround::along(*wheel));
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
  in.Read(vehicle->applied);
  in.Read(vehicle->limiting);
  in.Read(vehicle->reversing);
  in.Read(vehicle->reverseGaveWay);
  in.Read(vehicle->drive.locked);
  in.Read(vehicle->drive.ratio);
  in.Read(vehicle->drive.way);
  in.Read(vehicle->drive.held);
  in.Read(vehicle->drive.readRPM);
  in.Read(vehicle->drive.spin);
  if (vehicle->kind == MOTORCYCLE) in.Read(bikeOf(*vehicle).leanIntegral());
  in.Read(stepped);
  for (Wheel *wheel : vehicle->constraint->GetWheels()) {
    SubShapeID::Type part = 0;
    in.Read(part);
    WheelGround::set(*wheel, part);
    in.Read(WheelGround::moving(*wheel));
    in.Read(WheelGround::along(*wheel));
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
