// How a vehicle answers its driver beyond Jolt's own controllers (vehicleSpec.ts DRIVING): its
// pedals and its wheel moved as a foot and a hand move them, a car's steered wheels held to their
// grip at speed, and what slows it once the throttle lets go — its engine's braking through an
// automatic gearbox that keeps its gear while it coasts, its wheels' rolling resistance, the air's
// drag, and a coasting brake that brings it to rest once that gearbox has let go in neutral —, and
// its throttle held to what its driven tyres grip, its brakes to what its tyres grip without
// locking (an anti-lock). Jolt's controllers have none of them: their
// engine has no friction but a damping of its spin, their automatic gearbox drops to neutral with
// the throttle closed below its shift down (`VehicleTransmission::Update`), and nothing but the
// body's own damping slows the body. Each number from the machine the page wrote
// (`vehicleLayout.ts`), set by `tuneVehicle`.
#include "binding.h"
#include "vehicleSettings.h"

#include <Jolt/Physics/Vehicle/WheeledVehicleController.h>

#include <algorithm>
#include <cfloat>
#include <cmath>
#include <initializer_list>
#include <utility>

using namespace JPH;

namespace trillion {

namespace {

/// An automatic gearbox coasting shifts down only below this many times its engine's idle
/// (vehicleSpec.ts COASTING).
constexpr float COAST_SHIFT = 2.0f;
/// Between these forward speeds of their axle, m/s, a car's steered wheels go from turned as the
/// wheel turns them to turned into their grip from where their axle goes (vehicleSpec.ts STEER
/// GRIP): below a walk, the way an axle goes is no tyre's.
constexpr float GRIP_FROM = 2.0f, GRIP_FULL = 5.0f;
/// How many times the slip its curve's peak ends at a driven tyre spins past before its torque is
/// cut (`tractionThrottle`).
constexpr float SPUN = 2.0f;

/// The rate of a whole travel a second that takes `time` seconds; at once for none.
float rateOf(float time) { return time > 0 ? 1.0f / time : FLT_MAX; }

/// The top of `curve`, the first point reaching it: the least slip that grips the most, however
/// the curve's flat top is written (Jolt holds a curve's last value past its last point). A curve
/// flat from slip 0 peaks at 0: it asks no slip of the steered wheels (`steerSlip` 0, steered to
/// their lock), its grip the same at any slip. None on a curve of no point, which Jolt reads as no
/// friction (its frictions are 0 or above, `vehicleWheelRefusals.ts`). Its top `ends` at the last
/// point reaching it (`Peak::ends`).
Peak peakOf(const LinearCurve &curve) {
  Peak peak;
  for (const LinearCurve::Point &point : curve.mPoints)
    if (point.mY > peak.grip) peak = {point.mX, point.mY, point.mX};
    else if (point.mY == peak.grip && peak.grip > 0) peak.ends = point.mX;
  return peak;
}

/// What tyre `at` on the ground grips along itself, N, where its own friction along it is
/// `friction`: that friction met on its ground (`combineFriction`), times the weight the last step
/// of `dt` s left on it. Not the friction it met at the last step, which follows its slip: none at
/// a launch, more as it spins.
float gripOf(const WheelWV &wheel, size_t at, float friction, float dt) {
  float aside = 0;
  if (const Body *ground = groundOf(wheel)) combineFriction(uint(at), friction, aside, *ground, wheel.GetContactSubShapeID());
  return friction * liftOf(wheel) / dt;
}

/// The speed of the ground under `wheel` of `body` along the wheel, m/s, as Jolt reads its slip
/// (`WheelWV::Update`): positive rolling forward; `wheel` on the ground.
float groundAlong(const Body &body, const Wheel &wheel) {
  return patchVelocity(body, wheel).Dot(wheel.GetContactLongitudinal());
}

/// The foot brake, N·m, the anti-lock hands wheel `at` of `v` on `body` for a step of `dt` s, the
/// pedal's `full` at most (vehicleSpec.ts ANTI-LOCK); below 0 where it leaves the pedal's whole: off
/// the ground, at a walking pace or below, or turning against the ground under it. Read once Jolt's
/// controller has turned the wheel this step — damped, and a driven one brought toward its engine
/// by the clutch (`WheeledVehicleController::PostCollide`) —, before its tyre meets the ground: the
/// torque that brings that spin to the ground's under it short by the slip it holds, its peak's
/// end and `antiLock`, within the step. Its tyre grips back what it grips at that slip (its curve
/// there on its ground, under the weight the last step left on it): so that grip at its radius,
/// and the spin to take off past it. A wheel left past that slip is braked less at the next step,
/// one short of it more.
float antiLockTorque(const Vehicle &v, const Body &body, size_t at, float full, float dt) {
  const auto &wheel = static_cast<const WheelWV &>(*v.constraint->GetWheel(uint(at)));
  if (!wheel.HasContact()) return -1;
  const WheelSettingsWV &tyre = *wheel.GetSettings();
  const float ground = groundAlong(body, wheel), pace = std::abs(ground);
  // Its spin the way the ground goes, and the spin it is brought to.
  const float rolled = std::copysign(1.0f, ground) * wheel.GetAngularVelocity();
  if (pace <= WALKING_PACE || rolled < 0) return -1;
  const float slip = std::min(v.peaks[at].ends + v.antiLock, 1.0f);
  const float target = (1 - slip) * pace / tyre.mRadius;
  const float grip = gripOf(wheel, at, tyre.mLongitudinalFriction.GetValue(slip), dt) * tyre.mRadius;
  return Clamp(grip + (rolled - target) * tyre.mInertia / dt, 0.0f, full);
}

/// Whether the handbrake holds a wheel the engine of `v` drives.
bool handbrakeDrives(const Vehicle &v) {
  const auto &controller = *static_cast<const WheeledVehicleController *>(v.constraint->GetController());
  for (const VehicleDifferentialSettings &d : controller.GetDifferentials())
    for (int at : {d.mLeftWheel, d.mRightWheel})
      if (d.mEngineTorqueRatio > 0 && at >= 0 && static_cast<const WheelSettingsWV &>(*v.wheels[at]).mMaxHandBrakeTorque > 0)
        return true;
  return false;
}

/// Jolt's wheeled controller, to read the length of its last step it keeps to itself, which scales
/// the ground's torque on each wheel it reckons with at the next (`PostCollide`). Never made.
struct LastStep final : WheeledVehicleController {
  static float of(const WheeledVehicleController &controller) { return controller.*&LastStep::mPreviousDeltaTime; }
};

/// A driven wheel's spin as Jolt's controller damps it first within a step of `dt` s
/// (`WheelWV::Update`).
float dampedSpin(const Wheel &wheel, float dt) {
  return wheel.GetAngularVelocity() * std::max(0.0f, 1.0f - static_cast<const WheelSettingsWV &>(*wheel.GetSettings()).mAngularDamping * dt);
}

/// The clutch strength, N·m·s/rad, at which Jolt's clutch hands the driven wheels of `v` `taken`
/// N·m within the step of `dt` s, its engine handed `torque` N·m at full clutch, the foot brake at
/// `brake`; below 0 where none holds it: the clutch open, or no strength handing that much.
/// Jolt solves the engine's and the driven wheels' spins at the step's end at once, implicitly
/// (`WheeledVehicleController::PostCollide`): its clutch hands `S · G'`, `S` its friction by its
/// strength and `G'` the engine's spin less the wheels' at the clutch at the step's end, the mean
/// of each wheel's spin by its gearing `R`. With `F` the share of the clutch's torque a wheel is
/// handed, `Iw` its inertia, `Ie` the engine's, `T` the engine's torque and `τ` the impulse on a
/// wheel beside the clutch's — its brakes against its spin, and its ground's of the last step by
/// this step's length over that one's —, over the `N` driven wheels:
///   G' = G + dt·(T − S·G')/Ie − (1/N)·Σ R·(dt·R·F·S·G' − τ)/Iw,
/// `G` the gap once Jolt has damped the engine and the wheels. The clutch hands `taken` where
///   S·G' = taken:  G' = G + dt·(T − taken)/Ie − dt·taken·(1/N)·Σ R²·F/Iw + (1/N)·Σ R·τ/Iw.
/// The ground's last impulse weighs the most: at a launch near what the clutch hands, it keeps the
/// gap open the clutch closes. Read at the step's start, the gap alone, the clutch handed the
/// wheels less than they take; held to the engine's whole torque, its spin-up in it, some 22 %
/// past the traction limit.
float clutchHolding(const Vehicle &v, const WheeledVehicleController &controller, float taken, float torque, float brake, float dt) {
  const VehicleTransmission &gearbox = controller.GetTransmission();
  const VehicleEngine &engine = controller.GetEngine();
  const float friction = gearbox.GetClutchFriction(), ratio = gearbox.GetCurrentRatio();
  if (friction <= 0 || ratio == 0) return -1;
  // An automatic gearbox's engine pulls by its clutch's friction while it shifts.
  if (gearbox.mMode == ETransmissionMode::Auto) torque *= friction;
  const float rpm = VehicleEngine::cAngularVelocityToRPM;
  const float revs = Clamp(engine.GetCurrentRPM() * std::max(0.0f, 1.0f - engine.mAngularDamping * dt), engine.mMinRPM, engine.mMaxRPM) / rpm;
  const float last = LastStep::of(controller), scale = last > 0 ? dt / last : 0;
  const Wheels &wheels = v.constraint->GetWheels();
  // Over the driven wheels: their count, their spins at the clutch, `Σ R²·F/Iw` and `Σ R·τ/Iw`.
  float count = 0, clutched = 0, yielding = 0, slowed = 0;
  for (const VehicleDifferentialSettings &d : controller.GetDifferentials()) {
    const float gearing = ratio * d.mDifferentialRatio;
    float left = 1, right = 1;
    if (d.mLeftWheel >= 0 && d.mRightWheel >= 0)
      d.CalculateTorqueRatio(dampedSpin(*wheels[d.mLeftWheel], dt), dampedSpin(*wheels[d.mRightWheel], dt), left, right);
    for (const auto [at, share] : {std::pair{d.mLeftWheel, left}, std::pair{d.mRightWheel, right}}) {
      if (at < 0) continue;
      const Wheel &wheel = *wheels[at];
      const auto &tyre = static_cast<const WheelSettingsWV &>(*wheel.GetSettings());
      const float spin = dampedSpin(wheel, dt);
      const float braking = brake * tyre.mMaxBrakeTorque + v.handbrake * tyre.mMaxHandBrakeTorque;
      float outside = braking > 0 ? (spin != 0 ? Sign(spin) : Sign(ratio)) * dt * braking : 0;
      if (wheel.HasContact()) outside += scale * wheel.GetLongitudinalLambda() * tyre.mRadius;
      ++count;
      clutched += gearing * spin;
      yielding += gearing * gearing * d.mEngineTorqueRatio * share / tyre.mInertia;
      slowed += gearing * outside / tyre.mInertia;
    }
  }
  if (count == 0) return -1;
  const float gap = revs - clutched / count + dt * (torque - taken) / engine.mInertia + (slowed - dt * taken * yielding) / count;
  return gap > 0 ? taken / gap / friction : -1;
}

}  // namespace

Vec3 gravityOf(const Vehicle &v, const Body &body) {
  return v.constraint->IsGravityOverridden()
             ? v.constraint->GetGravityOverride()
             : world().system->GetGravity() * body.GetMotionProperties()->GetGravityFactor();
}

void tuneDriving(Vehicle &vehicle, const VehicleWords &v) {
  vehicle.steerRate = rateOf(v.at(VEHICLE_AT_STEER_TIME));
  vehicle.pedalRate = rateOf(v.at(VEHICLE_AT_PEDAL_TIME));
  vehicle.centreRate = rateOf(v.at(VEHICLE_AT_CENTRE_TIME));
  vehicle.rolling = v.at(VEHICLE_AT_ROLLING_RESISTANCE);
  vehicle.coastBrake = v.at(VEHICLE_AT_COAST_BRAKE);
  vehicle.airDrag = v.at(VEHICLE_AT_AIR_DRAG);
  vehicle.engineBraking = v.at(VEHICLE_AT_ENGINE_BRAKING);
  vehicle.shiftDownRPM = v.at(VEHICLE_AT_SHIFT_DOWN_RPM);
  vehicle.traction = v.at(VEHICLE_AT_TRACTION_LIMIT);
  vehicle.clutchStrength = v.at(VEHICLE_AT_CLUTCH);
  vehicle.antiLock = v.at(VEHICLE_AT_ANTI_LOCK);
  // Each tyre's peak friction along itself and the slips it is met at (`tractionThrottle`,
  // `antiLockTorque`), its brake as its tune set it, and the steered wheels, a tracked vehicle
  // having none: their lock, the middle of their attachments, and the least slip their lateral grip
  // peaks at (Jolt reads it in degrees).
  vehicle.lock = 0, vehicle.axle = Vec3::sZero();
  float peak = FLT_MAX, steered = 0;
  if (vehicle.kind != TRACKED) {
    vehicle.peaks.resize(vehicle.wheels.size());
    vehicle.grips.resize(vehicle.wheels.size());
    vehicle.brakes.resize(vehicle.wheels.size());
    vehicle.antiLocking.assign(vehicle.wheels.size(), 0);
    for (size_t at = 0; at < vehicle.wheels.size(); ++at) {
      const auto &tyre = static_cast<const WheelSettingsWV &>(*vehicle.wheels[at]);
      vehicle.peaks[at] = peakOf(tyre.mLongitudinalFriction);
      vehicle.brakes[at] = tyre.mMaxBrakeTorque;
      const float lock = std::abs(tyre.mMaxSteerAngle);
      if (lock <= 0) continue;
      vehicle.lock = std::max(vehicle.lock, lock);
      vehicle.axle += tyre.mPosition, ++steered;
      peak = std::min(peak, DegreesToRadians(peakOf(tyre.mLateralFriction).slip));
    }
  }
  if (steered > 0) vehicle.axle /= steered;
  // The friction a tyre meets is the root of its own by the ground's (`vehicles.cpp`
  // combineFriction): `steerGrip` of its grip on any ground is the square of it of its own, so
  // much of the slip to its peak on a curve rising straight to it, as the default one does.
  const float grip = v.at(VEHICLE_AT_STEER_GRIP);
  vehicle.steerSlip = vehicle.kind == CAR && steered > 0 ? grip * grip * peak : 0;
}

Vec3 patchVelocity(const Body &body, const Wheel &wheel) {
  const Vec3 normal = wheel.GetContactNormal();
  const Vec3 moving = body.GetPointVelocity(wheel.GetContactPosition()) - wheel.GetContactPointVelocity();
  return moving - normal * normal.Dot(moving);
}

const Body *groundOf(const Wheel &wheel) {
  return world().system->GetBodyLockInterfaceNoLock().TryGetBody(wheel.GetContactBodyID());
}

float liftOf(const Wheel &wheel) { return std::max(wheel.GetSuspensionLambda(), 0.0f); }

void takeBrakes(Vehicle &v, const Body &body, float brake) {
  v.footBrake = brake;
  const bool easing = brake > 0 && v.antiLock < FLT_MAX;
  for (size_t at = 0; at < v.wheels.size(); ++at) {
    auto &tyre = static_cast<WheelSettingsWV &>(*v.wheels[at]);
    const Wheel &wheel = *v.constraint->GetWheel(uint(at));
    // A wheel the handbrake holds, pulled, is the driver's to lock, for a slide: its foot brake
    // with it, Jolt's. So is one off the ground or at a walking pace at the last step, the whole
    // pedal holding it: a stopped vehicle brakes as Jolt brakes it.
    const bool pulled = v.handbrake > 0 && tyre.mMaxHandBrakeTorque > 0;
    const bool held = easing && !pulled && v.brakes[at] > 0 && wheel.HasContact() &&
                      std::abs(groundAlong(body, wheel)) > WALKING_PACE;
    tyre.mMaxBrakeTorque = held ? 0 : v.brakes[at];
    v.antiLocking[at] = held;
  }
}

void antiLockWheels(Vehicle &v, float dt) {
  if (dt <= 0) return;
  const Body &body = *v.constraint->GetVehicleBody();
  for (size_t at = 0; at < v.antiLocking.size(); ++at) {
    if (!v.antiLocking[at]) continue;
    auto &wheel = static_cast<WheelWV &>(*v.constraint->GetWheel(uint(at)));
    const WheelSettingsWV &tyre = *wheel.GetSettings();
    const float full = v.footBrake * v.brakes[at];
    // Its spin as Jolt's controller left it this step; the pedal's whole where the anti-lock leaves
    // it (off the ground, at a walking pace, turning against the ground).
    const float eased = antiLockTorque(v, body, at, full, dt), torque = eased >= 0 ? eased : full;
    const float spin = wheel.GetAngularVelocity(), stops = std::abs(spin) * tyre.mInertia / dt;
    // Jolt's own brake (`WheeledVehicleController::PostCollide`): a torque short of the spin's
    // worth slows the wheel.
    if (torque <= stops) {
      wheel.SetAngularVelocity(spin - std::copysign(torque * dt / tyre.mInertia, spin));
      wheel.mBrakeImpulse = 0;
      continue;
    }
    // Past it, Jolt stops the wheel and hands its tyre the impulse left over, a tread sliding. A
    // brake the anti-lock set leaves its tyre no more than the tyre grips at its slip this step: its
    // impulse past the spin turns the wheel back past rest, the ground's way, for its tyre to turn
    // it on within the step (`SolveLongitudinalAndLateralConstraints`), as Jolt does a wheel its
    // brake only slows; Jolt's stop locked it, below some 7 m/s on the kit's car on stone, where
    // the tyre's grip at its radius over its inertia, times the step, passes its spin.
    const float past = (torque - stops) * dt / tyre.mRadius;
    if (eased >= 0 && past <= wheel.mCombinedLongitudinalFriction * liftOf(wheel)) {
      wheel.SetAngularVelocity(-std::copysign(past * tyre.mRadius / tyre.mInertia, groundAlong(body, wheel)));
      wheel.mBrakeImpulse = 0;
    } else {
      wheel.SetAngularVelocity(0);
      wheel.mBrakeImpulse = past;
    }
  }
}

void pressPedals(Vehicle &v, float dt) {
  const float press = dt * v.pedalRate, lift = 2 * press;
  v.pressed += Clamp(v.throttle - v.pressed, -lift, press);
  v.braked += Clamp(v.brake - v.braked, -lift, press);
  // Back toward the centre — let go, eased off, or turned the other way — the wheel goes at its
  // centring rate, and stops at the centre the step it reaches it: past it, it turns in.
  const float at = v.steered, to = v.steer;
  const bool back = at * to < 0 || std::abs(to) < std::abs(at);
  const float turn = dt * (back ? v.centreRate : v.steerRate);
  const float next = at + Clamp(to - at, -turn, turn);
  v.steered = at * to < 0 && next * at < 0 ? 0 : next;
}

float steerInput(const Vehicle &v, const Body &body) {
  if (v.steerSlip <= 0) return v.steered;
  // Where the steered axle goes, from the body's forward, positive to its right as the wheel is.
  const Quat turn = body.GetRotation();
  const Vec3 moving = body.GetPointVelocity(body.GetWorldTransform() * v.axle);
  const float ahead = moving.Dot(turn * FORWARD), aside = moving.Dot(turn * RIGHT);
  const float grip = Clamp((ahead - GRIP_FROM) / (GRIP_FULL - GRIP_FROM), 0.0f, 1.0f);
  if (grip == 0) return v.steered;
  const float pointed = v.steered * v.lock;
  const float gripped = Clamp(std::atan2(aside, ahead) + v.steered * v.steerSlip, -v.lock, v.lock);
  return (pointed + grip * (gripped - pointed)) / v.lock;
}

void slowVehicle(Vehicle &v, Body &body, float forward, float brake, float dt) {
  // The engine brakes through the gear it is in: none at its idle, the most at its redline, less
  // as the throttle opens; in neutral, it only falls back to its idle.
  VehicleEngine &engine = engineOf(v);
  const float span = std::max(engine.mMaxRPM - engine.mMinRPM, 1.0f);
  const float revs = Clamp((engine.GetCurrentRPM() - engine.mMinRPM) / span, 0.0f, 1.0f);
  const float held = v.engineBraking * engine.mMaxTorque * revs * (1 - std::min(std::abs(forward), 1.0f));
  if (held > 0) engine.ApplyTorque(-held, dt);
  // Both pedals released, an automatic gearbox holds its gear down to twice its idle, then lets go
  // in neutral; under a pedal it shifts down at its own.
  const bool coasting = !v.manual && forward == 0 && brake == 0;
  VehicleTransmission &gearbox = gearboxOf(v);
  if (!v.manual) gearbox.mShiftDownRPM = coasting ? std::min(v.shiftDownRPM, COAST_SHIFT * engine.mMinRPM) : v.shiftDownRPM;
  if (!body.IsActive()) return;
  // Its wheels on the ground resist its rolling, along its forward, never past a stop, by the
  // gravity that presses it on them; the air drags it whichever way it goes.
  const Wheels &wheels = v.constraint->GetWheels();
  float touching = 0;
  for (const Wheel *wheel : wheels) touching += wheel->HasContact() ? 1.0f : 0.0f;
  const bool free = coasting && gearbox.GetCurrentGear() == 0;
  const float weight = std::max(-gravityOf(v, body).Dot(body.GetRotation() * UP), 0.0f);
  const float resisted = touching / float(std::max<size_t>(wheels.size(), 1)) * (v.rolling * weight + (free ? v.coastBrake : 0));
  MotionProperties &motion = *body.GetMotionProperties();
  Vec3 velocity = motion.GetLinearVelocity();
  const Vec3 ahead = body.GetRotation() * FORWARD;
  const float along = velocity.Dot(ahead);
  velocity -= ahead * std::copysign(std::min(std::abs(along), resisted * dt), along);
  velocity /= 1 + v.airDrag * velocity.Length() * dt;
  motion.SetLinearVelocityClamped(velocity);
}

float tractionThrottle(Vehicle &v, float forward, float brake, float dt) {
  if (v.kind == TRACKED) return forward;
  // The clutch at its own strength, unless the limit below holds it to what the tyres take, or
  // open: an automatic gearbox's while the handbrake holds a driven wheel, the throttle let go, as
  // a driver's foot opens it for a handbrake turn (vehicleSpec.ts ANTI-LOCK). Held, Jolt's clutch
  // solve (`WheeledVehicleController::PostCollide`) tied the wheel to an engine it never lets fall
  // below its idle (`VehicleEngine::ClampRPM`).
  VehicleTransmission &gearbox = gearboxOf(v);
  const bool opened = forward == 0 && v.handbrake > 0 && !v.manual && handbrakeDrives(v);
  gearbox.mClutchStrength = opened ? 0 : v.clutchStrength;
  if (forward == 0 || !(v.traction < FLT_MAX)) return forward;
  const auto &controller = *static_cast<const WheeledVehicleController *>(v.constraint->GetController());
  const float ratio = std::abs(controller.GetTransmission().GetCurrentRatio());
  const VehicleEngine &engine = controller.GetEngine();
  const float full = engine.GetTorque(1.0f);
  if (ratio == 0 || full <= 0) return forward;
  // What each driven tyre on the ground grips at most, N (`grips`): its curve's peak (`gripOf`);
  // below 0 off the ground.
  const Wheels &wheels = v.constraint->GetWheels();
  // How fast the body speeds up, its driven tyres pushing it with their share of their grip and
  // gravity along the way it goes.
  const Body &body = *v.constraint->GetVehicleBody();
  const MotionProperties &motion = *body.GetMotionProperties();
  float pushed = 0;
  for (const VehicleDifferentialSettings &d : controller.GetDifferentials()) {
    if (d.mEngineTorqueRatio <= 0) continue;
    for (int at : {d.mLeftWheel, d.mRightWheel}) {
      if (at < 0) continue;
      float &grip = v.grips[at];
      grip = -1;
      if (!wheels[at]->HasContact()) continue;
      grip = gripOf(static_cast<const WheelWV &>(*wheels[at]), size_t(at), v.peaks[at].grip, dt);
      pushed += grip;
    }
  }
  const float downhill = std::copysign(1.0f, forward) * gravityOf(v, body).Dot(body.GetRotation() * FORWARD);
  const float speeding = std::max(v.traction * pushed * motion.GetInverseMass() + downhill, 0.0f);
  // The most engine torque each differential's tyres on the ground take, through its gearing and
  // its share of the engine (vehicleSpec.ts TRACTION LIMIT): each tyre's share of its grip at its
  // radius and what spins up its wheel, by the share of the differential's torque it is handed
  // this step (Jolt's own split, `CalculateTorqueRatio`); the engine spun up with them; and what
  // their damping and the engine's take back at the speeds they turn at, Jolt slowing each in
  // proportion to its spin. The tyre holding the least for its share sets it: summed over both, an
  // open differential would hand the one lighter on its spring more than it grips. A differential
  // none of whose wheels touches holds nothing back. All of it a prediction from the last step,
  // which lags at a launch, the weight on each spring rocking and a limited slip differential
  // handing the torque from wheel to wheel: so a tyre spinning at the last step is handed less
  // still, by the slip it may spin at over its own, until it grips again — the loop a traction
  // control closes (vehicleSpec.ts TRACTION LIMIT).
  const float revving = engine.mAngularDamping * engine.GetAngularVelocity();
  // The engine torque allowed, and of it the clutch's torque the wheels take, N·m: the least over
  // the differentials.
  float most = FLT_MAX, taken = FLT_MAX;
  for (const VehicleDifferentialSettings &d : controller.GetDifferentials()) {
    if (d.mEngineTorqueRatio <= 0) continue;
    const float gearing = ratio * d.mDifferentialRatio;
    const bool both = d.mLeftWheel >= 0 && d.mRightWheel >= 0;
    float left = 1, right = 1;
    if (both) d.CalculateTorqueRatio(wheels[d.mLeftWheel]->GetAngularVelocity(), wheels[d.mRightWheel]->GetAngularVelocity(), left, right);
    float held = FLT_MAX, spin = 0;
    for (const auto [at, share] : {std::pair{d.mLeftWheel, left}, std::pair{d.mRightWheel, right}}) {
      if (at < 0) continue;
      const float grip = v.grips[at];
      if (grip < 0) continue;
      const auto &wheel = static_cast<const WheelWV &>(*wheels[at]);
      const WheelSettingsWV &tyre = *wheel.GetSettings();
      const float turning = speeding / tyre.mRadius;
      spin = std::max(spin, gearing * turning);
      const float damped = tyre.mAngularDamping * std::abs(wheel.GetAngularVelocity());
      // Spinning: its rim faster than the ground under it by more than twice the slip its curve's
      // peak ends at, of the ground's speed, a walking pace's at least — a tyre pushing hard rolls
      // within its peak's slip, which is no spin; Jolt's own slip, over the ground's speed alone,
      // grows without end near a stop, and is as large for a locked wheel. The ground under the
      // wheel itself, not the body's: in a tight turn the outer wheels roll faster than the body
      // goes. Its peak's end, not its first slip, 0 on every curve along a tyre (`setGripAlong`).
      const float rim = std::abs(wheel.GetAngularVelocity()) * tyre.mRadius;
      const float ground = std::abs(groundAlong(body, wheel));
      const float spun = (rim - ground) / std::max(ground, WALKING_PACE), past = SPUN * v.peaks[at].ends;
      const float gripping = past > 0 && spun > past ? past / spun : 1;
      const float torque = v.traction * grip * tyre.mRadius + tyre.mInertia * (turning + damped);
      if (share > 0) held = std::min(held, gripping * torque / share);
    }
    const float wheeled = held / (gearing * d.mEngineTorqueRatio);
    if (held < FLT_MAX) taken = std::min(taken, wheeled);
    if (spin > 0 || held < FLT_MAX) most = std::min(most, engine.mInertia * (spin + revving) + wheeled);
  }
  if (most == FLT_MAX) return forward;
  const float throttle = std::min(std::abs(forward), most / full);
  // Jolt's clutch hands the wheels its strength times how much faster the engine turns than they
  // do at the clutch, whatever the throttle: at a launch the engine is held at its idle while the
  // wheels, brought to the clutch, turn at a fifth of it, and the clutch alone spun one rear tyre
  // then the other a step at a time (a rim at 8 m/s, the car at 0.6). Held so that it hands the
  // wheels what their tyres take and no more, the clutch slips as a driver's foot lets it, the
  // engine revs up.
  if (taken < FLT_MAX) {
    const float strength = clutchHolding(v, controller, taken, throttle * full, brake, dt);
    if (strength >= 0) gearbox.mClutchStrength = std::min(v.clutchStrength, strength);
  }
  return std::copysign(throttle, forward);
}

}  // namespace trillion
