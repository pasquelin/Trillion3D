// How a vehicle answers its driver beyond Jolt's own controllers (vehicleSpec.ts DRIVING): its
// pedals and its wheel moved as a foot and a hand move them, a car's steered wheels held to their
// grip at speed, and what slows it once the throttle lets go — its engine's braking through an
// automatic gearbox that keeps its gear while it coasts, its wheels' rolling resistance, the air's
// drag, and a coasting brake that brings it to rest once that gearbox has let go in neutral —, and
// its throttle held to what its driven tyres grip, its brakes to what its tyres grip without
// locking (an anti-lock), and its clutch a friction clutch, which holds the engine to its wheels
// up to what it may hand and slips past it. Jolt's controllers have none of them: their
// engine has no friction but a damping of its spin, their automatic gearbox drops to neutral with
// the throttle closed below its shift down (`VehicleTransmission::Update`), their clutch is
// viscous, slipping in gear by the engine's torque over its strength, and nothing but the body's
// own damping slows the body. Each number from the machine the page wrote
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
/// A clutch's torque capacity over its engine's peak torque, its torque reserve (vehicleSpec.ts
/// CLUTCH).
constexpr float CLUTCH_RESERVE = 1.3f;
/// The most a clutch reads stuck at, its engine past its wheels at the clutch, rad/s (some 10 rpm):
/// a stiff one slips far less at its capacity (`clutchStrengthOf`); a weak one — a small `clutch` —
/// slips past it by its torque, and is never stuck.
constexpr float STUCK_SLIP = 1.0f;
/// The least share of the throttle the traction limit leaves a pressed pedal, so that Jolt's
/// automatic gearbox, which reads the throttle it is handed as the driver's, never shifts down to
/// neutral under it (`VehicleTransmission::Update`) while the engine is cut to land on its wheels.
constexpr float LEAST_THROTTLE = 1e-4f;
/// The share of its peak torque an engine's launch speed is where its full-throttle curve first
/// reaches: the bottom of its torque band (vehicleSpec.ts LAUNCH, `launchRPMOf`).
constexpr float LAUNCH_BAND = 0.9f;
/// What an engine brakes with, its throttle closed, at no speed over what it brakes with at its
/// redline (vehicleSpec.ts ENGINE BRAKING): the affine law's intercept, 0.92 bar of mean effective
/// pressure against 4.2 at the redline.
constexpr float BRAKING_AT_REST = 0.22f;

/// The rate of a whole travel a second that takes `time` seconds; at once for none.
float rateOf(float time) { return time > 0 ? 1.0f / time : FLT_MAX; }

/// What the engine of `v` brakes with, its throttle closed, N·m (vehicleSpec.ts ENGINE BRAKING): its
/// friction and its pumping, rising straight with its speed from `BRAKING_AT_REST` of its redline's,
/// which is `engineBraking` of its peak torque.
float closedBraking(const Vehicle &v, const VehicleEngine &engine) {
  const float revs = Clamp(engine.GetCurrentRPM() / std::max(engine.mMaxRPM, 1.0f), 0.0f, 1.0f);
  return v.engineBraking * engine.mMaxTorque * (BRAKING_AT_REST + (1 - BRAKING_AT_REST) * revs);
}

/// Hands Jolt's damping of the engine of `v` what it loses within the step (`holdEngine`) at the
/// speed it turns at now: `engineDamped` of its spin a second and `engineHeld` N·m. Jolt damps the
/// engine as its step starts, before its clutch's solve (`VehicleEngine::ApplyDamping`), so its
/// automatic gearbox, which shifts up only while the engine speeds up over the step
/// (`WheeledVehicleController::PostCollide`), reads the engine slowing as it does. Handed to the
/// engine ahead of the step, its braking left the engine's speed the same over Jolt's step through
/// a shift, its torque cut: that gearbox shifted up again at each step of a shift past its shift up.
void dampEngine(const Vehicle &v, VehicleEngine &engine) {
  const float spin = engine.GetAngularVelocity();
  engine.mAngularDamping = v.engineDamped + (spin > 0 ? v.engineHeld / (engine.mInertia * spin) : 0.0f);
}

/// The engine speed, rpm, the machine of `v` launches at through an automatic gearbox
/// (vehicleSpec.ts LAUNCH): the least at which its torque curve reaches `LAUNCH_BAND` of its top —
/// Jolt holds a curve's first value before its first point —, its idle at least, its shift down at
/// most, so that a launch never shifts. Read from the words: `tuneDriving` runs before the engine
/// is tuned.
float launchRPMOf(const VehicleWords &v) {
  const int count = std::max(v.torqueCount, 0);
  const auto rpm = [&](int k) { return f32(v.torque + 2 * k); };
  const auto torque = [&](int k) { return f32(v.torque + 2 * k + 1); };
  float top = 0;
  for (int k = 0; k < count; ++k) top = std::max(top, torque(k));
  const float goal = LAUNCH_BAND * top;
  float at = 0;
  for (int k = 0; k < count; ++k) {
    if (torque(k) < goal) continue;
    if (k > 0) at = rpm(k - 1) + (goal - torque(k - 1)) / (torque(k) - torque(k - 1)) * (rpm(k) - rpm(k - 1));
    break;
  }
  const float idle = v.at(VEHICLE_AT_IDLE_RPM);
  return Clamp(at * v.at(VEHICLE_AT_MAX_RPM), idle, std::max(idle, v.at(VEHICLE_AT_SHIFT_DOWN_RPM)));
}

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

/// Jolt's clutch over a step (`WheeledVehicleController::PostCollide`), read before it. Jolt solves
/// the engine's and the driven wheels' spins at the step's end at once, implicitly: its clutch
/// hands `C = S · G'`, `S` its friction by its strength and `G'` the engine's spin less the wheels'
/// at the clutch at the step's end, the mean of each wheel's spin by its gearing `R`. With `F` the
/// share of the clutch's torque a wheel is handed, `Iw` its inertia, `Ie` the engine's, `T` the
/// engine's torque and `τ` the impulse on a wheel beside the clutch's — its brakes against its
/// spin, and its ground's of the last step by this step's length over that one's —, over the `N`
/// driven wheels:
///   G' = G + dt·(T − C)/Ie − (1/N)·Σ R·(dt·R·F·C − τ)/Iw = free + dt·T/Ie − yield·C,
/// `G` the gap once Jolt has damped the engine and the wheels, `free = G + (1/N)·Σ R·τ/Iw` and
/// `yield = dt/Ie + dt·(1/N)·Σ R²·F/Iw`. The ground's last impulse weighs the most: at a launch, it
/// keeps open the gap the clutch closes. Read at the step's start, the gap alone, the clutch handed
/// the wheels less than they take.
///
/// On the road, a wheel whose tyre grips (`tiedOf`) turns with the body: Jolt's tyre brings it to
/// the ground's speed within the step and hands the body what it was handed
/// (`SolveLongitudinalAndLateralConstraints`). The clutch's torque `C` then speeds up the body,
/// `m` its mass and the wheels' turning with it, by `dt·C·Σ R·F/r / m`, `r` a tyre's radius, and
/// such a wheel by that over `r`; the rest of the body's speed-up, `a`, is its last step's less the
/// clutch's push then. So on the road `G' = road + dt·T/Ie − roadYield·C`: such a wheel adds
/// `−dt·R·a/r` to `road` and `dt·(R/r)·Σ R·F/r / m` to `roadYield`, a sliding or a lifted one what
/// it adds to `free` and `yield`. Jolt's own reckoning, the ground's last impulse a torque outside
/// a wheel of 0.9 kg·m², is that of a wheel free of the 1,470 kg it rolls under: in the car's
/// first gear `dt/Ie` is 0.070 and its driven wheels' part of `yield` 0.77, where the body's is
/// 0.0085 — so Jolt lands the engine on wheels slowed by the ground's last impulse, the clutch's own
/// last torque the tyres carried on, and its clutch keeps 0.91 of its last torque a step, where on
/// the road it follows the engine's at once. The pedal let go, the clutch drew the car's engine
/// 360 rpm below its wheels, pushing the car on with its spin, and pulled it back at the car's
/// cost: 0.075 m/s off it, rolled free.
struct ClutchStep {
  /// The engine's spin once Jolt has damped it, within its idle and its redline, and the driven
  /// wheels' mean spin at the clutch once damped, rad/s.
  float engine = 0, wheels = 0;
  /// What their brakes and their ground take of the driven wheels' spin within the step at the
  /// clutch, rad/s: `(1/N)·Σ R·τ/Iw` — and on the road (`road`).
  float slowed = 0, roadSlowed = 0;
  /// The gap at the step's end, rad/s, the engine and the clutch handing nothing; and how far
  /// each N·m the clutch hands closes it: Jolt's own, and on the road.
  float free = 0, yield = 0, road = 0, roadYield = 0;
  /// The force along its forward each N·m the clutch hands pushes the body with through the driven
  /// tyres that grip, N: `Σ R·F/r`.
  float push = 0;
  /// The engine's spin it is brought to by the time its clutch grips, rad/s (`tractionHeld`): the
  /// wheels' at the clutch, its idle at least — or at a launch its launch speed.
  float target = 0;
  /// Jolt's clutch's friction this step; its capacity at full friction, N·m, its reserve of the
  /// engine's peak torque (vehicleSpec.ts CLUTCH); the engine's idle, rad/s; and the time left
  /// until the clutch grips, s: what is left of its release time as its friction rises, a step at
  /// least.
  float friction = 0, reserve = 0, idle = 0, within = 0;
  /// At a launch: an automatic gearbox's wheels turning at the clutch below its engine's launch
  /// speed (vehicleSpec.ts LAUNCH), where its clutch slips handing what the tyres take, as a
  /// torque converter does, and its engine runs at that speed. Stuck: the engine turning with the
  /// wheels within the slip its strength leaves at its capacity, never at a launch.
  bool launching = false, stuck = false;
};

/// Whether the tyre of wheel `at` of `v`, turning at `spin`, grips the ground along itself (Jolt's
/// tyre holding it there): on the ground, its rim within the slip its curve's peak ends at of the
/// ground under it (`Peak::ends`), of a walking pace at least — past it, it slides.
bool tiedOf(const Vehicle &v, const Body &body, const Wheel &wheel, size_t at, float spin) {
  if (!wheel.HasContact()) return false;
  const float ground = groundAlong(body, wheel);
  const float rim = spin * static_cast<const WheelSettingsWV &>(*wheel.GetSettings()).mRadius;
  return std::abs(rim - ground) <= v.peaks[at].ends * std::max(std::abs(ground), WALKING_PACE);
}

/// The share of its engine's torque Jolt passes through the gearbox of `v` this step
/// (`WheeledVehicleController::PostCollide`): an automatic's clutch friction, as an engine control
/// cuts its torque through a shift — none cut at a `launch`, which is no shift —; all of it else,
/// and on a tracked vehicle, whose engine's damping is its own (`holdEngine`).
float passedShare(const Vehicle &v, const VehicleTransmission &gearbox, bool launch) {
  return v.kind != TRACKED && gearbox.mMode == ETransmissionMode::Auto && !launch ? gearbox.GetClutchFriction() : 1.0f;
}

/// The driven wheels' part of Jolt's clutch of `v` over the step of `dt` s, the foot brake at
/// `brake` (`ClutchStep`), the engine's read once its losses are set (`readEngine`); false in
/// neutral or with no driven wheel. Each wheel's damped spin and grip set first (`Vehicle::spins`).
bool clutchStep(Vehicle &v, const WheeledVehicleController &controller, float brake, float dt, ClutchStep &step) {
  const VehicleTransmission &gearbox = controller.GetTransmission();
  const float ratio = gearbox.GetCurrentRatio();
  if (ratio == 0) return false;
  const VehicleEngine &engine = controller.GetEngine();
  const float rpm = VehicleEngine::cAngularVelocityToRPM;
  const float last = LastStep::of(controller), scale = last > 0 ? dt / last : 0;
  const Wheels &wheels = v.constraint->GetWheels();
  const Body &body = *v.constraint->GetVehicleBody();
  // The body and the wheels on the ground turning with it, kg, each wheel's inertia at its tyre.
  float mass = 1 / body.GetMotionProperties()->GetInverseMass();
  for (size_t at = 0; at < wheels.size(); ++at) {
    v.spins[at] = dampedSpin(*wheels[at], dt);
    v.tied[at] = tiedOf(v, body, *wheels[at], at, v.spins[at]);
    if (v.tied[at]) {
      const auto &tyre = static_cast<const WheelSettingsWV &>(*wheels[at]->GetSettings());
      mass += tyre.mInertia / (tyre.mRadius * tyre.mRadius);
    }
  }
  // Its speed-up at the last step, of the world's fixed length, besides its clutch's push
  // (`ClutchStep`): none at its first.
  const float sped = last > 0 ? (forwardSpeed(body) - v.ahead) / dt - v.pushed / mass : 0;
  // Over the driven wheels: their count, their spins at the clutch, `Σ R²·F/Iw` and `Σ R·τ/Iw`;
  // and of them on the road, those of the wheels that slide, those that grip `Σ R/r` and `Σ R·F/r`.
  float count = 0, clutched = 0, yielding = 0, slowed = 0;
  float sliding = 0, slid = 0, tied = 0, push = 0;
  for (const VehicleDifferentialSettings &d : controller.GetDifferentials()) {
    const float gearing = ratio * d.mDifferentialRatio;
    float left = 1, right = 1;
    if (d.mLeftWheel >= 0 && d.mRightWheel >= 0)
      d.CalculateTorqueRatio(v.spins[d.mLeftWheel], v.spins[d.mRightWheel], left, right);
    for (const auto [at, share] : {std::pair{d.mLeftWheel, left}, std::pair{d.mRightWheel, right}}) {
      if (at < 0) continue;
      const Wheel &wheel = *wheels[at];
      const auto &tyre = static_cast<const WheelSettingsWV &>(*wheel.GetSettings());
      const float spin = v.spins[at];
      const float braking = brake * tyre.mMaxBrakeTorque + v.handbrake * tyre.mMaxHandBrakeTorque;
      float outside = braking > 0 ? (spin != 0 ? Sign(spin) : Sign(ratio)) * dt * braking : 0;
      if (wheel.HasContact()) outside += scale * wheel.GetLongitudinalLambda() * tyre.mRadius;
      const float handed = gearing * d.mEngineTorqueRatio * share;
      ++count;
      clutched += gearing * spin;
      yielding += gearing * handed / tyre.mInertia;
      slowed += gearing * outside / tyre.mInertia;
      if (v.tied[at]) {
        tied += gearing / tyre.mRadius;
        push += handed / tyre.mRadius;
      } else {
        sliding += gearing * handed / tyre.mInertia;
        slid += gearing * outside / tyre.mInertia;
      }
    }
  }
  if (count == 0) return false;
  step.wheels = clutched / count;
  step.slowed = slowed / count;
  step.yield = dt / engine.mInertia + dt * yielding / count;
  step.push = push;
  step.roadSlowed = (slid - dt * tied * sped) / count;
  step.roadYield = dt / engine.mInertia + dt * (sliding + tied * push / mass) / count;
  step.friction = gearbox.GetClutchFriction();
  step.reserve = CLUTCH_RESERVE * engine.mMaxTorque;
  step.idle = engine.mMinRPM / rpm;
  step.within = std::max((1 - step.friction) * gearbox.mClutchReleaseTime, dt);
  const float launch = v.launchRPM / rpm;
  step.launching = !v.manual && step.wheels < launch;
  step.target = step.launching ? launch : std::max(step.wheels, step.idle);
  return true;
}

/// The engine's part of Jolt's clutch `step` over a step of `dt` s, its damping set for the step
/// (`holdEngine`): its spin once Jolt damps it, the gap left free at the step's end, Jolt's and on
/// the road, and whether it is stuck.
void readEngine(const Vehicle &v, const VehicleEngine &engine, float dt, ClutchStep &step) {
  step.engine = Clamp(engine.GetCurrentRPM() * std::max(0.0f, 1.0f - engine.mAngularDamping * dt), engine.mMinRPM, engine.mMaxRPM) /
                VehicleEngine::cAngularVelocityToRPM;
  step.free = step.engine - step.wheels + step.slowed;
  step.road = step.engine - step.wheels + step.roadSlowed;
  const float slip = std::abs(step.engine - step.wheels);
  step.stuck = !step.launching && slip <= STUCK_SLIP && slip * v.clutchStrength <= step.reserve;
}

/// The clutch strength, N·m·s/rad, Jolt's clutch of `v` is handed for `step` of `dt` s, its engine
/// driving with `torque` N·m this step, its driven tyres taking `taken` N·m at most at the clutch
/// (`FLT_MAX` for no limit); below 0 where its own holds: the clutch open, its friction none. A
/// friction clutch (vehicleSpec.ts CLUTCH): engaged, it holds the engine to the wheels — the
/// torque that closes the gap on the road within the step, `road + dt·T/Ie` over `roadYield`
/// (`ClutchStep`) —, as long as that torque is within what it may hand; past it, it slips, handing
/// just that much, until the engine and the wheels meet again. Jolt's clutch of strength `S`
/// hands `f·S·E / (1 + f·S·yield)`, `f` its friction and `E` Jolt's own gap `free + dt·T/Ie`: from
/// none at no strength to `E / yield` stiff, so it is handed the strength that hands the torque
/// meant, its own stiff past it, none the other way. Its capacity both ways: its friction by its
/// reserve of the engine's peak torque, so that
/// it grips as Jolt's friction rises over the clutch's release time after a shift, and a manual
/// one as its pedal lets it; slipping, also what the tyres take; the engine driving the wheels, no
/// more than leaves the engine at its idle: Jolt never lets it fall below it
/// (`VehicleEngine::ClampRPM`), which held to the wheels would drive them with no torque of its
/// own. Jolt's own clutch is viscous: in gear it slipped by the engine's torque over its strength,
/// and handed its strength times any gap whatever the throttle — at a launch, the engine at its
/// idle and the wheels at a fifth of it at the clutch, it alone spun one rear tyre then the other
/// a step at a time (a rim at 8 m/s, the car at 0.6). Held to the engine's whole torque, its
/// spin-up in it, the clutch handed the wheels some 22 % past the traction limit.
float clutchStrengthOf(const Vehicle &v, const WheeledVehicleController &controller, const ClutchStep &step, float taken, float torque, float dt) {
  const VehicleEngine &engine = controller.GetEngine();
  const float friction = step.friction;
  if (friction <= 0) return -1;
  const float spun = dt * torque / engine.mInertia, locks = (step.road + spun) / step.roadYield;
  // Stuck, it holds the wheels up to its capacity; slipping, no more than their tyres take either
  // way, until the engine and the wheels meet. Held to the tyres' take while stuck, it would slip
  // on, some 20 rpm by hand: the throttle's prediction of the wheels' spin-up runs past theirs by
  // what rolling and the air take.
  const float most = step.stuck ? friction * step.reserve : std::min(taken, friction * step.reserve);
  // It pushes the wheels with no more than leaves the engine at its idle; at a launch, slipping as
  // a torque converter does, with what the engine drives it with and the spin it runs past its
  // launch speed: let go, the engine falls back by its own braking. Free to close the gap within
  // the step, the clutch drew the car's engine from its launch speed onto its wheels as the pedal
  // lifted, at what the tyres took, and its spin, some 32 N·m·s at the clutch a second into a
  // full-throttle launch, shoved the car on by some 0.6 m/s, worked by hand. Its drag, the wheels
  // pulling a slower engine, is the same as in gear: the engine brakes through it.
  const float spare = step.launching ? std::max(step.engine - step.target, 0.0f) : step.engine - step.idle;
  const float pushes = std::max(std::min(most, torque + engine.mInertia * spare / dt), 0.0f);
  const float handed = Clamp(locks, -most, pushes), ends = step.free + spun;
  if (handed * ends <= 0) return 0;
  if (std::abs(handed) * step.yield >= std::abs(ends)) return v.clutchStrength;
  return handed / ((ends - step.yield * handed) * friction);
}

}  // namespace

Vec3 gravityOf(const Vehicle &v, const Body &body) {
  return v.constraint->IsGravityOverridden()
             ? v.constraint->GetGravityOverride()
             : world().system->GetGravity() * body.GetMotionProperties()->GetGravityFactor();
}

float forwardSpeed(const Body &body) { return (body.GetRotation().Conjugated() * body.GetLinearVelocity()).Dot(FORWARD); }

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
  vehicle.launchRPM = launchRPMOf(v);
  vehicle.engineDamping = v.at(VEHICLE_AT_ENGINE_DAMPING);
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
    vehicle.spins.resize(vehicle.wheels.size());
    vehicle.tied.resize(vehicle.wheels.size());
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

void holdEngine(Vehicle &v, float forward, bool launch) {
  // The engine brakes through the gear it is in by its friction and its pumping, its throttle
  // closed — an affine law of its speed (`closedBraking`) —, less as it drives; in neutral, it only
  // falls back to its idle, which Jolt holds it at as an idle governor does. A damping of the
  // engine's spin given by the page (`engineDamping`, none on a car or a motorcycle: the law is all
  // their friction) falls with it. It drives by its throttle, and but at a launch, which is no shift
  // (`tractionThrottle`), by the share Jolt leaves of its torque through an automatic gearbox's
  // shift, its clutch's friction (`WheeledVehicleController::PostCollide`): that cut is an engine
  // control's, its fuel cut, and the engine cut slows by its friction as one with its throttle
  // closed, onto the wheels' speed in the next gear. A torque curve is its engine's at the flywheel,
  // a dyno's, its friction in it already. Braked by the throttle alone, a car's or a motorcycle's
  // engine cut through a shift ran on at its speed, no friction left in it, where the module's own
  // damping had slowed it: through a second's shift its automatic gearbox, which shifts up while the
  // engine does not slow, shifted on through its gears. A tracked vehicle's damping is its own
  // whatever its throttle: the module's tracked controller turns its engine with its tracks.
  VehicleEngine &engine = engineOf(v);
  const VehicleTransmission &gearbox = gearboxOf(v);
  const float drives = std::min(std::abs(forward), 1.0f) * passedShare(v, gearbox, launch);
  v.engineDamped = v.kind == TRACKED ? v.engineDamping : v.engineDamping * (1 - drives);
  v.engineHeld = closedBraking(v, engine) * (1 - drives);
  dampEngine(v, engine);
}

void slowVehicle(Vehicle &v, Body &body, float forward, float brake, float dt) {
  VehicleEngine &engine = engineOf(v);
  VehicleTransmission &gearbox = gearboxOf(v);
  // Both pedals released, an automatic gearbox holds its gear down to twice its idle, then lets go
  // in neutral; under a pedal it shifts down at its own.
  const bool coasting = !v.manual && forward == 0 && brake == 0;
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

namespace {

/// The throttle of `v`, its pedal at `forward` (below 0 in reverse), held to what its driven
/// tyres grip (vehicleSpec.ts TRACTION LIMIT), its engine's full torque `full` N·m: a share of
/// `full`, `LEAST_THROTTLE` at least while the pedal is pressed; `taken` set to the most clutch
/// torque its tyres on the ground take, N·m, `FLT_MAX` where none holds it back — the pedal let go
/// too: an engine left ahead of its wheels by a shift hands them no more through its clutch. The
/// clutch at `step`.
float tractionHeld(Vehicle &v, const WheeledVehicleController &controller, const ClutchStep &step, float forward, float full, float dt,
                   float &taken) {
  const float ratio = std::abs(controller.GetTransmission().GetCurrentRatio());
  const VehicleEngine &engine = controller.GetEngine();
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
  const float way = forward != 0 ? forward : controller.GetTransmission().GetCurrentRatio();
  const float downhill = std::copysign(1.0f, way) * gravityOf(v, body).Dot(body.GetRotation() * FORWARD);
  const float speeding = std::max(v.traction * pushed * motion.GetInverseMass() + downhill, 0.0f);
  // The most engine torque each differential's tyres on the ground take, through its gearing and
  // its share of the engine (vehicleSpec.ts TRACTION LIMIT): each tyre's share of its grip at its
  // radius and what spins up its wheel, by the share of the differential's torque it is handed
  // this step (Jolt's own split, `CalculateTorqueRatio`); the engine's own spin-up; and what
  // their damping and the engine's take back at the speeds they turn at, Jolt slowing each in
  // proportion to its spin. The tyre holding the least for its share sets it: summed over both, an
  // open differential would hand the one lighter on its spring more than it grips. A differential
  // none of whose wheels touches holds nothing back. All of it a prediction from the last step,
  // which lags at a launch, the weight on each spring rocking and a limited slip differential
  // handing the torque from wheel to wheel: so a tyre spinning at the last step is handed less
  // still, by the slip it may spin at over its own, until it grips again — the loop a traction
  // control closes (vehicleSpec.ts TRACTION LIMIT).
  const float revving = v.engineDamped * engine.GetAngularVelocity();
  // The engine spins up with its wheels once they turn at its target at the clutch (`ClutchStep`);
  // off it — ahead of them after a shift up, behind them after a shift down — it is brought onto it
  // by the time the clutch grips, over what is left of its release time as its friction rises, at
  // once once it grips: as an automatic gearbox's engine control cuts its torque through a shift
  // up, the inertia phase ending as its clutch locks. At a launch it is held at its launch speed
  // at once, as a torque converter holds it, whatever the clutch: held over a slow clutch's
  // release, a second's, the gap past its launch speed that cuts what the clutch cannot yet take
  // would run it past a low shift up (worked by hand). Brought down at a rate of its gap over the
  // release time, the gap a shift left shrank by two thirds each 0.3 s and never closed: the
  // clutch, held to what the tyres take while it slips, slipped on through the gear, some 35 rpm
  // at 90 km/h, the throttle's spin-up of the wheels running past theirs by what rolling and the
  // air take. Stuck, it is left be: it slips the torque it hands over its strength. An automatic's
  // engine behind its wheels, out of a launch, is brought up by its own blip (`tractionThrottle`),
  // never by the throttle besides it.
  const float following = step.wheels >= step.target ? 1.0f : 0.0f;
  const float within = step.launching ? dt : step.within;
  const float off = step.engine - step.target;
  const float landing = step.stuck ? 0.0f : (step.launching || v.manual ? off : std::max(off, 0.0f)) / within;
  // What the clutch hands at most as its friction rises, its capacity (`clutchStrengthOf`).
  const float capacity = step.friction * step.reserve;
  // The engine torque allowed, and of it the clutch's torque the wheels take, N·m: the least over
  // the differentials.
  float most = FLT_MAX;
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
    if (spin > 0 || held < FLT_MAX)
      most = std::min(most, engine.mInertia * (following * spin + revving - landing) + std::min(wheeled, capacity));
  }
  const float throttle = std::abs(forward);
  return most == FLT_MAX ? throttle : Clamp(most / full, std::min(LEAST_THROTTLE, throttle), throttle);
}

}  // namespace

float tractionThrottle(Vehicle &v, float forward, float brake, float dt) {
  // The clutch open: an automatic gearbox's while the handbrake holds a driven wheel, the throttle
  // let go, as a driver's foot opens it for a handbrake turn (vehicleSpec.ts ANTI-LOCK). Held,
  // Jolt's clutch solve (`WheeledVehicleController::PostCollide`) tied the wheel to an engine it
  // never lets fall below its idle (`VehicleEngine::ClampRPM`).
  VehicleTransmission &gearbox = gearboxOf(v);
  const bool opened = forward == 0 && v.handbrake > 0 && !v.manual && handbrakeDrives(v);
  gearbox.mClutchStrength = opened ? 0 : v.clutchStrength;
  const auto &controller = *static_cast<const WheeledVehicleController *>(v.constraint->GetController());
  // What the engine loses within the step (`holdEngine`), set before its clutch is read: a launch,
  // its wheels read, keeps its torque whole.
  ClutchStep step;
  const bool geared = !opened && clutchStep(v, controller, brake, dt, step);
  const bool launch = geared && step.launching && !gearbox.IsSwitchingGear();
  holdEngine(v, forward, launch);
  // What the next step reads the body's speed-up besides its clutch from (`ClutchStep`).
  v.ahead = forwardSpeed(*v.constraint->GetVehicleBody()), v.pushed = 0;
  if (!geared) return forward;
  VehicleEngine &engine = engineOf(v);
  readEngine(v, engine, dt, step);
  const float full = engine.GetTorque(1.0f);
  float throttle = std::abs(forward), taken = FLT_MAX;
  if (v.traction < FLT_MAX && full > 0) throttle = tractionHeld(v, controller, step, forward, full, dt, taken);
  // Jolt cuts an automatic gearbox's engine torque by its clutch's friction at every step
  // (`WheeledVehicleController::PostCollide`), as an engine control does through a shift. A launch
  // is no shift: its engine drives at its throttle as the clutch grips, and is handed back the share
  // Jolt cuts, so that it rises to its launch speed and hands the wheels what their tyres take as
  // soon as the clutch can. Cut, the car's engine, held at its idle, handed its wheels the friction's
  // share of their take over the clutch's first 0.3 s: 4.9 m/s after 1.5 s of full throttle, some
  // 0.7 m/s short of its tyres' push, worked by hand (vehicleSpec.ts LAUNCH).
  const float friction = step.friction, passed = passedShare(v, gearbox, launch);
  // At its redline the engine's limiter cuts its torque to what holds it there through its clutch
  // (vehicleSpec.ts REDLINE), as a rev limiter cuts its fuel: the clutch engaged, the engine ends
  // the step at `e + dt·(T − C)/Ie`, `C` the torque that closes `road + dt·T/Ie` over `roadYield`
  // (`ClutchStep`), so `T = (top − e + a·road/roadYield) / (a·(1 − a/roadYield))` with `a = dt/Ie`
  // lands it on its redline `top`, its wheels with it. Jolt has no limiter: it holds an engine its
  // clutch's solve turned past its redline back at it (`VehicleEngine::ClampRPM`) and leaves the
  // wheels the torque that spun it, some `dt·T/Ie` at the clutch a step — at one gear's top the
  // car's wheels ran 8.7 % past the speed half its redline turns them at, and 6 % past it backing up.
  const float lever = dt / engine.mInertia, top = engine.mMaxRPM / VehicleEngine::cAngularVelocityToRPM;
  if (full > 0 && passed > 0 && step.roadYield > lever) {
    const float holds = (top - step.engine + lever * step.road / step.roadYield) / (lever * (1 - lever / step.roadYield));
    throttle = Clamp(holds / (full * passed), std::min(LEAST_THROTTLE, throttle), throttle);
  }
  const float torque = throttle * full * passed;
  // An automatic gearbox's engine behind its wheels at the clutch through a shift — onto a larger
  // ratio, down or into a gear from neutral on the move, or its own braking having brought it below
  // them through one — is blipped as its engine control does: it lands on the wheels' speed, its
  // idle at least and its redline at most, by the time the clutch grips, its braking held off
  // meanwhile (`holdEngine`, which Jolt takes within the step), the pedal pressed or not. Left to
  // the clutch, the engine fell through the switch, its braking on, and the clutch pulled it up at
  // the wheels' cost: coasting from second into first at 1,400 rpm, the car's fell to its idle
  // where its wheels asked 2,090 rpm, and pulling it up took some 0.65 m/s off the car, worked by
  // hand. Read from its spin after its braking, the blip left it one step's braking past the wheels
  // as Jolt's step ended. A manual gearbox's engine is its driver's to blip.
  float blip = 0;
  const float synced = Clamp(step.wheels, step.idle, top);
  if (!v.manual && !step.stuck && friction < 1 && step.engine < synced) {
    const float spin = engine.GetAngularVelocity();
    const float losing = v.engineHeld + engine.mInertia * v.engineDamped * spin;
    blip = Clamp(engine.mInertia * (synced - spin) / step.within + losing, 0.0f, full);
    engine.ApplyTorque(blip, dt);
  }
  // The clutch a friction clutch, engaged at every step (`clutchStrengthOf`): it holds the engine
  // to the wheels, and slips handing what it may at most, the tyres' take under the traction limit.
  const float strength = clutchStrengthOf(v, controller, step, taken, torque + blip, dt);
  if (strength >= 0) gearbox.mClutchStrength = std::min(v.clutchStrength, strength);
  const float relaunched = launch && friction < 1 ? (1 - friction) * throttle * full : 0.0f;
  if (relaunched > 0) engine.ApplyTorque(relaunched, dt);
  // The torque Jolt's clutch hands this step (`clutchStrengthOf`), and so the body's push.
  const float held = friction * gearbox.mClutchStrength;
  const float gap = step.free + dt * (torque + blip + relaunched) / engine.mInertia;
  v.pushed = step.push * held * gap / (1 + held * step.yield);
  // Its losses held to their torque at the speed the engine enters Jolt's step at.
  dampEngine(v, engine);
  return std::copysign(throttle, forward);
}

}  // namespace trillion
