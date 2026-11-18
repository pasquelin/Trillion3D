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
// viscous and reckons the ground's last impulse a torque outside a wheel free of the body, and
// nothing but the body's own damping slows the body. So a car's or a motorcycle's controller is
// Jolt's but for its engine, clutch and brakes (`stepDrivetrain`) and its tyres, solved with the
// drivetrain they drive (`solveTyres`); a tracked vehicle's engine turns with its tracks as Jolt's
// tracked controller turns it (`holdEngine`).
// Each number from the machine the page wrote (`vehicleLayout.ts`), set by `tuneVehicle`.
#include "binding.h"
#include "vehicleSettings.h"

#include <Jolt/Physics/StateRecorder.h>
#include <Jolt/Physics/Vehicle/TrackedVehicleController.h>
#include <Jolt/Physics/Vehicle/WheeledVehicleController.h>

#include <algorithm>
#include <cfloat>
#include <cmath>
#include <cstring>
#include <initializer_list>
#include <iterator>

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
/// cut (`tractionTorque`).
constexpr float SPUN = 2.0f;
/// A clutch's torque capacity over its engine's peak torque, its torque reserve (vehicleSpec.ts
/// CLUTCH): 1.2 to 1.5 for a road car's dry clutch, so that a worn lining still holds.
constexpr float CLUTCH_RESERVE = 1.3f;
/// The share of its peak torque an engine's launch speed is where its full-throttle curve first
/// reaches: the bottom of its torque band (vehicleSpec.ts LAUNCH, `launchRPMOf`).
constexpr float LAUNCH_BAND = 0.9f;
/// What an engine brakes with, its throttle closed, at no speed over what it brakes with at its
/// redline (vehicleSpec.ts ENGINE BRAKING): the affine law's intercept, 0.92 bar of mean effective
/// pressure against 4.2 at the redline.
constexpr float BRAKING_AT_REST = 0.22f;
/// Jolt's tracked controller turns its engine with its tracks only past this clutch friction
/// (`TrackedVehicleController::PostCollide`).
constexpr float TRACKS_CLUTCHED = 1e-3f;
/// Past this slip a driven tyre spins, and Jolt's gearbox shifts up no more
/// (`WheeledVehicleController::PostCollide`).
constexpr float SPINNING = 0.1f;

/// The rate of a whole travel a second that takes `time` seconds; at once for none.
float rateOf(float time) { return time > 0 ? 1.0f / time : FLT_MAX; }

/// What the engine of `v` brakes with, its throttle closed, N·m (vehicleSpec.ts ENGINE BRAKING): its
/// friction and its pumping, rising straight with its speed from `BRAKING_AT_REST` of its redline's,
/// which is `engineBraking` of its peak torque.
float closedBraking(const Vehicle &v, const VehicleEngine &engine) {
  const float revs = Clamp(engine.GetCurrentRPM() / std::max(engine.mMaxRPM, 1.0f), 0.0f, 1.0f);
  return v.engineBraking * engine.mMaxTorque * (BRAKING_AT_REST + (1 - BRAKING_AT_REST) * revs);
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

/// The settings of wheel `at` of a car or a motorcycle `v`.
const WheelSettingsWV &tyreOf(const Vehicle &v, size_t at) { return static_cast<const WheelSettingsWV &>(*v.wheels[at]); }

/// Where the anti-lock brings wheel `at` of `v` on `body` within a step of `dt` s (vehicleSpec.ts
/// ANTI-LOCK): the spin it brings it to the ground's way, `target` — the ground's under it short by
/// the slip it holds, its peak's end and `antiLock` —, what its tyre grips back at that slip at its
/// radius, N·m, `grip` — its curve there on its ground, under the weight the last step left on it
/// —, and the ground's way, `way`. False where it leaves the pedal's whole: off the ground, or at a
/// walking pace or below; so too a wheel turning against the ground, its spin the ground's way
/// below 0. A wheel left past that slip is braked less at the next step, one short of it more.
bool antiLockAim(const Vehicle &v, const Body &body, size_t at, float dt, float &target, float &grip, float &way) {
  const auto &wheel = static_cast<const WheelWV &>(*v.constraint->GetWheel(uint(at)));
  if (!wheel.HasContact()) return false;
  const WheelSettingsWV &tyre = *wheel.GetSettings();
  const float ground = groundAlong(body, wheel), pace = std::abs(ground);
  if (pace <= WALKING_PACE) return false;
  const float slip = std::min(v.peaks[at].ends + v.antiLock, 1.0f);
  way = std::copysign(1.0f, ground);
  target = (1 - slip) * pace / tyre.mRadius;
  grip = gripOf(wheel, at, tyre.mLongitudinalFriction.GetValue(slip), dt) * tyre.mRadius;
  return true;
}

/// Whether the handbrake holds a wheel the engine of `v` drives.
bool handbrakeDrives(const Vehicle &v) {
  const auto &controller = *static_cast<const WheeledVehicleController *>(v.constraint->GetController());
  for (const VehicleDifferentialSettings &d : controller.GetDifferentials())
    for (int at : {d.mLeftWheel, d.mRightWheel})
      if (d.mEngineTorqueRatio > 0 && at >= 0 && tyreOf(v, size_t(at)).mMaxHandBrakeTorque > 0) return true;
  return false;
}

/// Jolt's gearbox's state as it saves it (`VehicleTransmission::SaveState`) — its gear, its clutch's
/// friction, then what is left of its shift, s, which Jolt keeps to itself —, written into its own
/// bytes: nothing allocated.
struct GearboxState final : StateRecorder {
  uint8_t bytes[sizeof(int) + 4 * sizeof(float)] = {};
  size_t at = 0;
  void WriteBytes(const void *from, size_t count) override {
    if (at < sizeof(bytes)) std::memcpy(bytes + at, from, std::min(count, sizeof(bytes) - at));
    at += count;
  }
  void ReadBytes(void *out, size_t count) override { std::memset(out, 0, count); }
  bool IsEOF() const override { return false; }
  bool IsFailed() const override { return false; }
  float shiftLeft() const {
    float left = 0;
    std::memcpy(&left, bytes + sizeof(int) + sizeof(float), sizeof(float));
    return left;
  }
};

/// The time left until the clutch of `gearbox` grips, s, a step of `dt` s at least: what is left of
/// an automatic's shift, then of its clutch's release as its friction rises
/// (`VehicleTransmission::Update`) — a manual one's, by its driver's clutch, as far from its grip.
float gripTime(const VehicleTransmission &gearbox, float dt) {
  float left = (1 - gearbox.GetClutchFriction()) * gearbox.mClutchReleaseTime;
  if (gearbox.IsSwitchingGear()) {
    GearboxState state;
    gearbox.SaveState(state);
    left = state.shiftLeft() + gearbox.mClutchReleaseTime;
  }
  return std::max(left, dt);
}

/// The share of its engine's torque that drives through the gearbox of `v` this step: an
/// automatic's clutch friction, as an engine control cuts its torque through a shift — Jolt's own
/// cut (`WheeledVehicleController::PostCollide`) —, none cut at a `launch`, which is no shift; all
/// of it else.
float passedShare(const Vehicle &v, const VehicleTransmission &gearbox, bool launch) {
  return gearbox.mMode == ETransmissionMode::Auto && !launch ? gearbox.GetClutchFriction() : 1.0f;
}

/// A car's or a motorcycle's clutch over a step (vehicleSpec.ts CLUTCH), read as it starts.
struct Clutch {
  /// The gear's ratio, none with the clutch opened for a handbrake turn.
  float ratio = 0;
  /// The engine's spin and the driven wheels' at the clutch, `Σ gᵢ·ωᵢ`, rad/s; the engine's idle,
  /// its redline, and the least it drives the wheels down to: its idle, Jolt holding it there
  /// (`VehicleEngine::ClampRPM`) as an idle governor does, at a launch its launch speed — the
  /// wheels turning it, its idle still (`floorOf`).
  float engine = 0, wheels = 0, idle = 0, top = 0, floor = 0;
  /// Its capacity, N·m: its friction by its reserve of the engine's peak torque (`CLUTCH_RESERVE`),
  /// so that it grips as its friction rises over its release time after a shift, a manual one as
  /// its pedal lets it; its stiffness, N·m·s (`clutch`): the torque it hands per rad/s of slip
  /// slipping, up to its capacity; and the engine's inertia, kg·m².
  float capacity = 0, stiffness = 0, inertia = 0;
  /// The time left until it grips, s (`gripTime`).
  float within = 0;
  /// The most clutch torque the driven tyres take, N·m, under the traction limit
  /// (`tractionTorque`): what it hands at most while it slips; `FLT_MAX` none held.
  float taken = FLT_MAX;
  /// In gear, a driven wheel on the gearbox; and an automatic gearbox's driven wheels turning at the
  /// clutch below its engine's launch speed (vehicleSpec.ts LAUNCH): its clutch slips as a torque
  /// converter does while the engine drives them, handing what the engine drives it with, its
  /// engine held at its launch speed.
  bool geared = false, launching = false;
};

/// The least the driven wheels at clutch `c` hold its engine at, rad/s, the clutch carrying
/// `carried` from the engine to them — its torque engaged, its slip slipping —: its floor while the
/// engine drives them, at a launch its launch speed, as a torque converter's engine runs ahead of
/// its turbine; its idle while they turn it, coasting, as a converter's turbine turns its engine
/// (vehicleSpec.ts LAUNCH, COASTING). Floored at its launch speed whichever way, an automatic's
/// clutch never engaged below it: coasting in first after a shift down, the engine ahead of its
/// wheels was handed nothing and fell a step by its braking, 61 rpm at 2,000, and behind them was
/// handed the clutch's capacity past the slip it closes — its stiffness by the step over the
/// engine's inertia, 140 times its slip on the car —, thrown back past them: as its clutch gripped
/// it ran 57 rpm below them.
float floorOf(const Clutch &c, float carried) { return carried > 0 ? c.floor : c.idle; }

/// The driven wheels of `v` at the clutch, rad/s: `Σ gᵢ·ωᵢ` (`Drivetrain`).
float wheelsAtClutch(const Vehicle &v) {
  const Wheels &wheels = v.constraint->GetWheels();
  float sum = 0;
  for (size_t at = 0; at < wheels.size(); ++at) sum += v.drive.gearing[at] * wheels[at]->GetAngularVelocity();
  return sum;
}

/// The share of differential `d`'s torque its wheel `at` takes open: by its left and right split, a
/// wheel alone all of it, as Jolt splits it short of any limited slip (`CalculateTorqueRatio`).
float openPart(const VehicleDifferentialSettings &d, int at) {
  if (d.mLeftWheel < 0 || d.mRightWheel < 0) return 1;
  return at == d.mLeftWheel ? 1 - d.mLeftRightSplit : d.mLeftRightSplit;
}

/// Each wheel's place in the drivetrain of `v` (`Drivetrain`): its differential's ratio, its share
/// of the clutch's torque as the differentials split it open — each one's own, then its wheels' by
/// `openPart` —, and its gearing, the gear's ratio by those: none out of gear, or with the clutch
/// `opened`. An ideal differential turns its input at the mean of its outputs weighed by their
/// shares of its torque, the work in it the work out, so that the engine turns at `Σ gᵢ·ωᵢ` and
/// each wheel takes `gᵢ` of what the clutch hands. True where the engine drives a wheel.
bool readGearing(Vehicle &v, const WheeledVehicleController &controller, bool opened) {
  Drivetrain &d = v.drive;
  std::fill(d.axles.begin(), d.axles.end(), 0.0f);
  std::fill(d.splits.begin(), d.splits.end(), 0.0f);
  for (const VehicleDifferentialSettings &diff : controller.GetDifferentials())
    for (const int at : {diff.mLeftWheel, diff.mRightWheel})
      if (at >= 0) d.axles[at] = diff.mDifferentialRatio, d.splits[at] = diff.mEngineTorqueRatio * openPart(diff, at);
  const float ratio = opened ? 0.0f : controller.GetTransmission().GetCurrentRatio();
  d.spread = 0;
  for (size_t at = 0; at < d.gearing.size(); ++at) {
    d.gearing[at] = ratio * d.axles[at] * d.splits[at];
    d.spread += d.gearing[at] * d.gearing[at] / tyreOf(v, at).mInertia;
  }
  return d.spread > 0;
}

/// The clutch of `v` engaged or let slip as the last step of `last` s left it (`Drivetrain::locked`),
/// its engine `engine`, `c` read. Engaged, it lets go once the torque it carried over the last step
/// — the engine's, less its losses and what spun it, `Drivetrain::held` — passes its capacity, the
/// wheels fall below the engine's floor the way it carried (`floorOf`), or the gear is no longer the
/// one it engaged in — a manual gearbox's driver shifting with his clutch let up, a tune's ratios
/// —: the engine goes on at its speed, and the clutch slips it onto the wheels in the new gear.
/// Held, the engine was set to the new gear's speed at the clutch, its angular momentum lost or
/// made from nothing. Slipping, it
/// engages, the wheels at the engine's floor the way it slips at least, once its slip turned the
/// other way over a step it carried torque in, or what it hands closes it within a step — its
/// stiffness by the slip, up to its capacity —: the engine and the driven wheels meet then as one
/// body, their angular momentum kept, by the impulse at the clutch `P = slip / (1/Ie + Σ gᵢ²/Iwᵢ)`.
void settleClutch(Vehicle &v, VehicleEngine &engine, const Clutch &c, float last, float dt) {
  Drivetrain &d = v.drive;
  const auto holds = [&](float carried) { return c.geared && c.capacity > 0 && c.wheels >= floorOf(c, carried); };
  if (d.locked) {
    const float hold = last > 0 ? d.held / last : 0.0f;
    if (holds(hold) && c.ratio == d.ratio && std::abs(hold) <= c.capacity) return;
    d.locked = false, d.way = hold > 0 ? 1 : (hold < 0 ? -1 : 0);
    return;
  }
  const float slip = engine.GetAngularVelocity() - c.wheels, give = 1 / c.inertia + d.spread;
  if (!holds(slip)) return;
  const bool turned = d.held != 0 && slip * float(d.way) < 0;
  if (!turned && std::abs(slip) / give > std::min(c.capacity, c.stiffness * std::abs(slip)) * dt) return;
  const float impulse = slip / give;
  Wheels &wheels = v.constraint->GetWheels();
  for (size_t at = 0; at < wheels.size(); ++at)
    if (d.gearing[at] != 0)
      wheels[at]->SetAngularVelocity(wheels[at]->GetAngularVelocity() + d.gearing[at] * impulse / tyreOf(v, at).mInertia);
  d.locked = true, d.way = 0, d.ratio = c.ratio;
  engine.SetCurrentRPM((engine.GetAngularVelocity() - impulse / c.inertia) * VehicleEngine::cAngularVelocityToRPM);
}

/// The mean spin of differential `d`'s wheels at its input, by its ratio, as Jolt's centre limited
/// slip reads it (`WheeledVehicleController::PostCollide`); false for a differential of no wheel.
bool axleSpin(const VehicleDifferentialSettings &d, const Wheels &wheels, float &spin) {
  float sum = 0, count = 0;
  for (int at : {d.mLeftWheel, d.mRightWheel})
    if (at >= 0) sum += wheels[at]->GetAngularVelocity(), ++count;
  spin = count > 0 ? std::abs(sum * d.mDifferentialRatio / count) : 0;
  return count > 0;
}

/// A limited slip's friction of `share` of the clutch's impulse added to the drivetrain of `v`
/// (`readSplit`), its axis `h` by wheel to be set: none yet.
float *addSlip(Drivetrain &d, size_t wheels, float share) {
  d.slips.push_back({share, 0, 0});
  d.axes.resize(d.axes.size() + wheels, 0.0f);
  return d.axes.data() + d.axes.size() - wheels;
}

/// Jolt's split of the clutch's torque between the driven wheels of `v`, the gear's ratio `ratio`
/// (`WheeledVehicleController::PostCollide`), each wheel's share in `Drivetrain::shares`: each
/// differential's own, but toward the slower of them past the centre limited slip — the faster's
/// share falling to none as their speeds' ratio reaches it —, then between its wheels by its own
/// (`CalculateTorqueRatio`); read on the wheels' spins once Jolt's update damped them, as Jolt's.
/// The traction limit reads it, and Jolt's gearbox, which shifts up only while no wheel it drives
/// spins. And each limited slip's friction (`SlipFriction`): a limited slip differential is an open
/// one whose two outputs a friction holds together (a clutch pack or gears between them), up to
/// what Jolt's law hands from the faster to the slower — `α·F·R·|C|`, `α` the speeds' ratio over
/// the limited slip (`CalculateTorqueRatio`), `F` the faster's share open, `R` its gearing to the
/// clutch, `C` the clutch's torque —: between an axle's wheels, and between each differential's
/// input and the slowest's (`F` that differential's share the centre moves away from it). A friction
/// opposes the shafts' slip whichever way the clutch hands its torque; Jolt's split handed an
/// engine braking through the slower more of it, the shafts driven further apart.
void readSplit(Vehicle &v, const WheeledVehicleController &controller, float ratio) {
  Drivetrain &d = v.drive;
  const Wheels &wheels = v.constraint->GetWheels();
  std::fill(d.shares.begin(), d.shares.end(), 0.0f);
  d.slips.clear(), d.axes.clear();
  float slowest = FLT_MAX, fastest = 0, spin = 0;
  const VehicleDifferentialSettings *slow = nullptr;
  for (const VehicleDifferentialSettings &diff : controller.GetDifferentials())
    if (axleSpin(diff, wheels, spin)) {
      if (spin < slowest) slowest = spin, slow = &diff;
      fastest = std::max(fastest, spin);
    }
  if (!slow) return;
  const float centre = controller.GetDifferentialLimitedSlipRatio();
  const bool limited = centre < FLT_MAX && fastest > slowest;
  float toward = 0;
  if (limited)
    for (const VehicleDifferentialSettings &diff : controller.GetDifferentials())
      if (axleSpin(diff, wheels, spin)) toward += (fastest - spin) / (fastest - slowest);
  const float apart = std::max(fastest, 1e-3f) / std::max(slowest, 1e-3f) - 1;
  const float locked = limited ? std::min(apart / (centre - 1), 1.0f) : 0.0f;
  for (const VehicleDifferentialSettings &diff : controller.GetDifferentials()) {
    if (!axleSpin(diff, wheels, spin)) continue;
    const float factor = limited ? (fastest - spin) / (fastest - slowest) / toward : 0.0f;
    const float share = (1 - locked) * diff.mEngineTorqueRatio + locked * factor;
    float left = 1, right = 1;
    if (diff.mLeftWheel >= 0 && diff.mRightWheel >= 0) {
      diff.CalculateTorqueRatio(wheels[diff.mLeftWheel]->GetAngularVelocity(), wheels[diff.mRightWheel]->GetAngularVelocity(), left, right);
      // The axle's friction: Jolt's `α` and the faster wheel's open share.
      const float l = std::max(1e-3f, std::abs(wheels[diff.mLeftWheel]->GetAngularVelocity()));
      const float r = std::max(1e-3f, std::abs(wheels[diff.mRightWheel]->GetAngularVelocity()));
      const float alpha = diff.mLimitedSlipRatio < FLT_MAX ? std::min((std::max(l, r) / std::min(l, r) - 1) / (diff.mLimitedSlipRatio - 1), 1.0f) : 0.0f;
      const float faster = openPart(diff, l < r ? diff.mRightWheel : diff.mLeftWheel);
      if (alpha > 0 && ratio != 0) {
        float *h = addSlip(d, wheels.size(), alpha * faster * std::abs(ratio * diff.mDifferentialRatio) * share);
        h[diff.mLeftWheel] = 1, h[diff.mRightWheel] = -1;
      }
    }
    if (diff.mLeftWheel >= 0) d.shares[diff.mLeftWheel] = share * left;
    if (diff.mRightWheel >= 0) d.shares[diff.mRightWheel] = share * right;
    // The centre's friction between this differential's input and the slowest's.
    const float moved = locked * (diff.mEngineTorqueRatio - factor);
    if (&diff == slow || moved <= 0 || ratio == 0) continue;
    float *h = addSlip(d, wheels.size(), moved * std::abs(ratio));
    for (const VehicleDifferentialSettings *end : {&diff, slow})
      for (const int at : {end->mLeftWheel, end->mRightWheel})
        if (at >= 0) h[at] = (end == slow ? 1.0f : -1.0f) * end->mDifferentialRatio * openPart(*end, at);
  }
}

/// Each limited slip's friction of `v` made ready for the step's solve, its clutch engaged or not
/// (`Drivetrain::kappa`): its spin per N·m·s by wheel, `M⁻¹·h`, and the inertia it meets, none held
/// yet.
void readyFrictions(Vehicle &v) {
  Drivetrain &d = v.drive;
  const size_t n = d.gearing.size();
  d.turns.resize(d.axes.size());
  for (size_t k = 0; k < d.slips.size(); ++k) {
    const float *h = d.axes.data() + k * n;
    float *turn = d.turns.data() + k * n;
    float along = 0, inverse = 0;
    for (size_t at = 0; at < n; ++at) along += d.gearing[at] / tyreOf(v, at).mInertia * h[at];
    for (size_t at = 0; at < n; ++at) {
      const float iw = tyreOf(v, at).mInertia;
      turn[at] = h[at] / iw - d.kappa * d.gearing[at] / iw * along;
      inverse += h[at] * turn[at];
    }
    d.slips[k].impulse = 0, d.slips[k].mass = inverse > 0 ? 1 / inverse : 0;
  }
}

/// Adds to `spins` the spin each wheel of `v` takes from the angular impulses `push`, N·m·s by
/// wheel: `M⁻¹·push` (`Drivetrain`), the driven wheels and the engine as one body while the clutch
/// is engaged.
void turnBy(const Vehicle &v, const std::vector<float> &push, std::vector<float> &spins) {
  const Drivetrain &d = v.drive;
  float along = 0;
  for (size_t at = 0; at < push.size(); ++at) along += d.gearing[at] / tyreOf(v, at).mInertia * push[at];
  for (size_t at = 0; at < push.size(); ++at) {
    const float iw = tyreOf(v, at).mInertia;
    spins[at] += push[at] / iw - d.kappa * d.gearing[at] / iw * along;
  }
}

/// The most engine torque, N·m, the driven tyres of `v` take under its traction limit
/// (vehicleSpec.ts TRACTION LIMIT), its clutch `c` read, the engine losing `losses` within the step
/// of `dt` s; `FLT_MAX` where none holds it back, no driven tyre on the ground. Sets the most clutch
/// torque the tyres take, `Clutch::taken`: each driven tyre's share of its grip at its peak
/// (`gripOf`) at its radius, and what spins up its wheel as the body speeds up with their push and
/// gravity along the way its gear drives it, and what its damping takes back at the speed it turns
/// at, over its part of the clutch's torque (Jolt's split): the tyre holding the least for its part
/// sets it — summed over both, an open differential would hand the one lighter on its spring more
/// than it grips. A prediction from the last step, which lags at
/// a launch, the weight on each spring rocking and a limited slip differential handing the torque
/// from wheel to wheel: so a tyre spinning at the last step is handed less still, by the slip it
/// may spin at over its own, until it grips again — the loop a traction control closes. The engine
/// then drives the clutch's `X`, the least of that and its capacity, its losses, and the spin it
/// takes as the driven wheels speed up with the body at that push, `Σ |gᵢ|·a/rᵢ` at the clutch;
/// its clutch slipping, less what brings it onto them by the time its clutch grips
/// (`Clutch::within`) — ahead of them after a shift up, behind them after a shift down a manual
/// one's, an automatic's brought up by its own blip (`stepDrivetrain`) —, onto the slip its
/// stiffness leaves at `X`, its floor at least: a manual one's wheels below its idle at the clutch,
/// the engine is held at its idle, the clutch slipping, as at a launch; at a launch, onto its launch
/// speed at once, as a torque converter holds it. Brought down at a rate of its gap over the release
/// time, the gap a shift left shrank by two thirds each 0.3 s and never closed: some 35 rpm at
/// 90 km/h. Brought onto its wheels below its idle, where it never goes, a manual gearbox's engine
/// was asked within a step to fall from its idle to a standstill, and its throttle shut: in gear
/// from rest it never moved the car.
float tractionTorque(Vehicle &v, const WheeledVehicleController &controller, Clutch &c, float losses, float dt) {
  Drivetrain &d = v.drive;
  const Wheels &wheels = v.constraint->GetWheels();
  const Body &body = *v.constraint->GetVehicleBody();
  const float ratio = controller.GetTransmission().GetCurrentRatio();
  // What each driven tyre on the ground grips at most, N (`grips`); below 0 off the ground.
  float pushed = 0;
  for (size_t at = 0; at < wheels.size(); ++at) {
    d.grips[at] = -1;
    if (d.shares[at] <= 0 || d.gearing[at] == 0 || !wheels[at]->HasContact()) continue;
    d.grips[at] = gripOf(static_cast<const WheelWV &>(*wheels[at]), at, v.peaks[at].grip, dt);
    pushed += d.grips[at];
  }
  // How fast the body speeds up, its driven tyres pushing it with their share of their grip and
  // gravity along the way its gear drives it, whichever way its pedal is pressed: read off the
  // pedal, a manual gearbox's reverse, driven back under the throttle, met the slope's gravity
  // reckoned the other way.
  const float downhill = std::copysign(1.0f, ratio) * gravityOf(v, body).Dot(body.GetRotation() * FORWARD);
  const float speeding = std::max(v.traction * pushed * body.GetMotionProperties()->GetInverseMass() + downhill, 0.0f);
  float taken = FLT_MAX, rise = 0;
  for (size_t at = 0; at < wheels.size(); ++at) {
    if (d.grips[at] < 0) continue;
    const auto &wheel = static_cast<const WheelWV &>(*wheels[at]);
    const WheelSettingsWV &tyre = *wheel.GetSettings();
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
    const float torque = v.traction * d.grips[at] * tyre.mRadius + tyre.mInertia * (speeding / tyre.mRadius + damped);
    taken = std::min(taken, gripping * torque / (std::abs(ratio * d.axles[at]) * d.shares[at]));
    rise += std::abs(d.gearing[at]) * speeding / tyre.mRadius * dt;
  }
  c.taken = taken;
  if (taken == FLT_MAX) return FLT_MAX;
  const float handed = std::min(c.capacity, taken);
  if (d.kappa > 0) return handed + losses + c.inertia * rise / dt;
  const float slipped = c.wheels + (c.stiffness > 0 ? handed / c.stiffness : 0.0f);
  const float gap = c.engine - (c.launching ? c.floor : std::max(slipped, c.floor));
  const float landing = c.launching ? gap : (v.manual ? gap : std::max(gap, 0.0f)) * dt / c.within;
  return handed + losses + c.inertia * (rise - landing) / dt;
}

/// The torque the clutch `c` hands while it slips, N·m (vehicleSpec.ts CLUTCH, LAUNCH), the engine
/// driving with `torque` and losing `losses` within the step of `dt` s: its stiffness by its slip,
/// the engine's spin over the wheels' at the clutch, up to its capacity — no more than the tyres
/// take (`Clutch::taken`) —, the way it slips, the way it let go where it slips none
/// (`Drivetrain::way`): there it hands its whole capacity, a friction past its grip. Driving the
/// wheels, no more than leaves the engine at its floor, its idle, or at a launch its launch speed:
/// there a torque converter hands what the engine drives it with, and its spin past that speed, so
/// that let go the engine falls back by its own braking and never shoves the car on.
float clutchTorque(const Vehicle &v, const Clutch &c, float torque, float losses, float dt) {
  const float most = std::min(c.capacity, c.taken), slip = c.engine - c.wheels;
  const float way = slip != 0 ? Sign(slip) : float(v.drive.way);
  const float handed = way * (slip != 0 ? std::min(most, c.stiffness * std::abs(slip)) : most);
  const float pushes = std::max(torque - losses + c.inertia * std::max(c.engine - c.floor, 0.0f) / dt, 0.0f);
  return std::min(handed, pushes);
}

/// Jolt's brake on wheel `at` of `v` on `body` over the step of `dt` s, its pedal at `brake` and
/// its handbrake at `hand` (`WheeledVehicleController::PostCollide`), the anti-lock's where it eases
/// it (`Drivetrain::eased`): a torque short of the spin's worth slows the wheel; past it, Jolt
/// stops the wheel and hands its tyre the impulse left over, a tread sliding. The anti-lock's brake
/// is the torque that brings the wheel's spin to its aim within the step, its tyre gripping back
/// what it grips there (`antiLockAim`), never more than the pedal's; it leaves its tyre no more than
/// the tyre grips at its slip this step: its impulse past the spin turns the wheel back past rest,
/// the ground's way, for its tyre to turn it on within the step (`solveTyres`), as Jolt does a wheel
/// its brake only slows. Jolt's stop locked it, below some 7 m/s on the kit's car on stone, where
/// the tyre's grip at its radius over its inertia, times the step, passes its spin.
void brakeWheel(Vehicle &v, const Body &body, size_t at, float brake, float hand, float dt) {
  auto &wheel = static_cast<WheelWV &>(*v.constraint->GetWheel(uint(at)));
  const WheelSettingsWV &tyre = *wheel.GetSettings();
  const float spin = wheel.GetAngularVelocity();
  float torque = brake * tyre.mMaxBrakeTorque + hand * tyre.mMaxHandBrakeTorque;
  float target = 0, grip = 0, way = 0;
  const bool eased = v.drive.eased[at] && antiLockAim(v, body, at, dt, target, grip, way) && way * spin >= 0;
  if (eased) torque = Clamp(grip + (way * spin - target) * tyre.mInertia / dt, 0.0f, brake * tyre.mMaxBrakeTorque);
  wheel.mBrakeImpulse = 0;
  if (torque <= 0) return;
  const float stops = std::abs(spin) * tyre.mInertia / dt;
  if (torque <= stops) return wheel.ApplyTorque(-Sign(spin) * torque, dt);
  const float past = (torque - stops) * dt / tyre.mRadius;
  if (eased && past <= wheel.mCombinedLongitudinalFriction * liftOf(wheel)) return wheel.SetAngularVelocity(-way * past * tyre.mRadius / tyre.mInertia);
  wheel.SetAngularVelocity(0);
  wheel.mBrakeImpulse = past;
}

/// The step's torques on the driven wheels of `v` on `body` and its engine turning as one body, its
/// clutch engaged (`Drivetrain`), applied once before the tyres meet the ground: the engine's torque
/// `torque` less its `losses` by each wheel's gearing, each driven wheel's drag (Jolt's damping law,
/// left out of its update), then its brakes as the wheels turn there, its pedal at `brake` and its
/// handbrake at `hand`, the anti-lock's brakes last. The anti-lock's brake vector is the one that
/// brings each wheel it eases to its aim (`antiLockAim`) through the drivetrain's inertia,
/// `(M⁻¹)ₕₕ⁻¹ = diag(Iw) + κ·g·gᵀ / (1 − κ·Σₕ gᵢ²/Iwᵢ)` over those wheels, its tyre gripping back
/// what it grips there, each within the pedal's. False, nothing applied, where they cannot turn as
/// one: a brake would stop a driven wheel, the wheels would fall below the engine's floor the way
/// the clutch would carry (`floorOf`), or the clutch would carry past its capacity — `hold`, N·m,
/// what it would carry: the engine's torque less its losses and what spins it up.
bool coupledStep(Vehicle &v, const Body &body, const Clutch &c, float torque, float losses, float brake, float hand, float dt,
                 float &hold) {
  Drivetrain &d = v.drive;
  const Wheels &wheels = v.constraint->GetWheels();
  const size_t n = wheels.size();
  for (size_t at = 0; at < n; ++at) {
    const float spin = wheels[at]->GetAngularVelocity(), iw = tyreOf(v, at).mInertia;
    const float drag = std::min(tyreOf(v, at).mAngularDamping * dt, 1.0f);
    d.spins[at] = spin;
    d.pushes[at] = d.gearing[at] != 0 ? d.gearing[at] * (torque - losses) * dt - iw * drag * spin : 0.0f;
  }
  turnBy(v, d.pushes, d.spins);
  // The brakes the anti-lock leaves whole, the way each wheel turns past the engine's torque: each
  // wheel it eases left at no impulse (`aimed`).
  float target = 0, grip = 0, way = 0;
  const auto aimed = [&](size_t at, float spin) {
    return d.gearing[at] != 0 && d.eased[at] && antiLockAim(v, body, at, dt, target, grip, way) && way * spin >= 0;
  };
  for (size_t at = 0; at < n; ++at) {
    const WheelSettingsWV &tyre = tyreOf(v, at);
    const float full = brake * tyre.mMaxBrakeTorque + hand * tyre.mMaxHandBrakeTorque;
    d.pushes[at] = d.gearing[at] != 0 && !aimed(at, d.spins[at]) && full > 0 ? -Sign(d.spins[at]) * full * dt : 0.0f;
  }
  turnBy(v, d.pushes, d.spins);
  // The anti-lock's, on the wheels it eases (`aimed`, an eased wheel's brake always above none): each
  // one's spin to take off, then the brakes that take it off.
  float eased = 0, along = 0;
  for (size_t at = 0; at < n; ++at) {
    const bool easing = d.pushes[at] == 0 && d.gearing[at] != 0 && d.eased[at] && antiLockAim(v, body, at, dt, target, grip, way);
    d.pushes[at] = easing ? way * target - d.spins[at] : 0.0f;
    if (easing) eased += d.gearing[at] * d.gearing[at] / tyreOf(v, at).mInertia, along += d.gearing[at] * d.pushes[at];
  }
  const float cross = d.kappa / (1 - d.kappa * eased);
  for (size_t at = 0; at < n; ++at) {
    if (d.pushes[at] == 0 || !antiLockAim(v, body, at, dt, target, grip, way)) continue;
    const WheelSettingsWV &tyre = tyreOf(v, at);
    const float needs = tyre.mInertia * d.pushes[at] + cross * d.gearing[at] * along;
    d.pushes[at] = -way * Clamp(grip - way * needs / dt, 0.0f, brake * tyre.mMaxBrakeTorque) * dt;
  }
  turnBy(v, d.pushes, d.spins);
  // Whether they turn as one, and what the clutch carries: a braked wheel turned the other way, or
  // stopped, is one its brake stops.
  float ends = 0;
  bool stopped = false;
  for (size_t at = 0; at < n; ++at) {
    if (d.gearing[at] == 0) continue;
    const WheelSettingsWV &tyre = tyreOf(v, at);
    const float spin = wheels[at]->GetAngularVelocity();
    const bool braked = brake * tyre.mMaxBrakeTorque + hand * tyre.mMaxHandBrakeTorque > 0;
    stopped |= braked && (spin * d.spins[at] < 0 || (spin != 0 && d.spins[at] == 0));
    ends += d.gearing[at] * d.spins[at];
  }
  hold = torque - losses - c.inertia * (ends - c.wheels) / dt;
  if (stopped || ends < floorOf(c, hold) || std::abs(hold) > c.capacity) return false;
  for (size_t at = 0; at < n; ++at)
    if (d.gearing[at] != 0) {
      auto &wheel = static_cast<WheelWV &>(*wheels[at]);
      wheel.SetAngularVelocity(d.spins[at]);
      wheel.mBrakeImpulse = 0;
    }
  d.held = hold * dt;
  return true;
}

/// The step's torques on the driven wheels of `v` on `body` and its engine `engine`, its clutch `c`
/// slipping or open: the engine turns by its torque `torque`, its losses `losses` and the clutch's
/// (`clutchTorque`), within its idle and its redline, and each driven wheel by its part of the
/// clutch's, `gᵢ·C` — its drag first where its update left it out, `dragged` —, then every brake as
/// Jolt applies it (`brakeWheel`). At its redline the engine's limiter cuts its torque to what holds
/// it there through what the clutch hands, as a rev limiter cuts its fuel.
void slippingStep(Vehicle &v, const Body &body, VehicleEngine &engine, const Clutch &c, float torque, float losses, float brake,
                  float hand, bool dragged, float dt) {
  Drivetrain &d = v.drive;
  const float clutch = c.geared ? clutchTorque(v, c, torque, losses, dt) : 0.0f;
  if (c.engine + dt * (torque - losses - clutch) / c.inertia > c.top)
    torque = Clamp(losses + clutch + c.inertia * (c.top - c.engine) / dt, 0.0f, torque);
  const float end = Clamp(c.engine + dt * (torque - losses - clutch) / c.inertia, c.idle, c.top);
  engine.SetCurrentRPM(end * VehicleEngine::cAngularVelocityToRPM);
  Wheels &wheels = v.constraint->GetWheels();
  for (size_t at = 0; at < wheels.size(); ++at) {
    if (d.gearing[at] == 0) continue;
    const WheelSettingsWV &tyre = tyreOf(v, at);
    float spin = wheels[at]->GetAngularVelocity();
    if (dragged) spin *= std::max(0.0f, 1.0f - tyre.mAngularDamping * dt);
    wheels[at]->SetAngularVelocity(spin + d.gearing[at] * clutch * dt / tyre.mInertia);
  }
  for (size_t at = 0; at < wheels.size(); ++at) brakeWheel(v, body, at, brake, hand, dt);
  const float slip = c.engine - c.wheels;
  if (slip != 0) d.way = slip > 0 ? 1 : -1;
  d.held = clutch * dt;
}

/// A tyre's angular impulse `turn`, N·m·s, on wheel `at` of `v` within the solve: the wheel turns
/// by it over the drivetrain's inverse inertia there, `(M⁻¹)ₐₐ`; its clutch engaged, every other
/// driven wheel by `(M⁻¹)ᵢₐ = −κ·uᵢ·uₐ` of it, and the engine by `uₐ/(1 + Ie·Σ gᵢ²/Iwᵢ)` of it,
/// which the clutch carries back (`Drivetrain::held`, `Ie` of it `κ·uₐ`).
void turnWheel(Vehicle &v, size_t at, float turn) {
  Drivetrain &d = v.drive;
  Wheels &wheels = v.constraint->GetWheels();
  const float iw = tyreOf(v, at).mInertia, u = d.gearing[at] / iw;
  wheels[at]->SetAngularVelocity(wheels[at]->GetAngularVelocity() + turn * (1 / iw - d.kappa * u * u));
  if (d.kappa == 0 || u == 0) return;
  for (size_t other = 0; other < wheels.size(); ++other)
    if (other != at && d.gearing[other] != 0)
      wheels[other]->SetAngularVelocity(wheels[other]->GetAngularVelocity() - d.kappa * d.gearing[other] / tyreOf(v, other).mInertia * u * turn);
  d.held -= d.kappa * u * turn;
}

/// Each limited slip's friction of `v` within a velocity step (`SlipFriction`), as Jolt solves a
/// tyre's: the impulse that brings its shafts to one speed, `−(hᵀ·ω)/(hᵀ·M⁻¹·h)`, added to what it
/// holds and that held within its share of the impulse the clutch carries so far. True where one
/// turned its shafts.
bool solveSlips(Vehicle &v) {
  Drivetrain &d = v.drive;
  Wheels &wheels = v.constraint->GetWheels();
  const size_t n = wheels.size();
  bool turned = false;
  for (size_t k = 0; k < d.slips.size(); ++k) {
    SlipFriction &slip = d.slips[k];
    const float *h = d.axes.data() + k * n, *turn = d.turns.data() + k * n;
    float apart = 0;
    for (size_t at = 0; at < n; ++at) apart += h[at] * wheels[at]->GetAngularVelocity();
    const float most = slip.share * std::abs(d.held);
    const float next = Clamp(slip.impulse - apart * slip.mass, -most, most), change = next - slip.impulse;
    if (change == 0) continue;
    slip.impulse = next, turned = true;
    float engine = 0;
    for (size_t at = 0; at < n; ++at) {
      wheels[at]->SetAngularVelocity(wheels[at]->GetAngularVelocity() + turn[at] * change);
      engine += d.gearing[at] / tyreOf(v, at).mInertia * h[at];
    }
    d.held -= d.kappa * engine * change;
  }
  return turned;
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
  vehicle.launchRPM = launchRPMOf(v);
  vehicle.engineDamping = v.at(VEHICLE_AT_ENGINE_DAMPING);
  vehicle.antiLock = v.at(VEHICLE_AT_ANTI_LOCK);
  // Each tyre's peak friction along itself and the slips it is met at (`tractionTorque`,
  // `antiLockAim`), the drivetrain's room, and the steered wheels, a tracked vehicle having none:
  // their lock, the middle of their attachments, and the least slip their lateral grip peaks at
  // (Jolt reads it in degrees).
  vehicle.lock = 0, vehicle.axle = Vec3::sZero();
  float peak = FLT_MAX, steered = 0;
  if (vehicle.kind != TRACKED) {
    const size_t count = vehicle.wheels.size();
    vehicle.peaks.resize(count);
    Drivetrain &d = vehicle.drive;
    for (std::vector<float> *list : {&d.axles, &d.splits, &d.gearing, &d.shares, &d.grips, &d.spins, &d.pushes, &d.across})
      list->assign(count, 0.0f);
    d.eased.assign(count, 0);
    // An axle's friction per differential, and the centre's between each but one and the slowest.
    const size_t frictions = 2 * std::max<size_t>(MAX_DIFFERENTIALS, count);
    d.slips.reserve(frictions), d.axes.reserve(frictions * count), d.turns.reserve(frictions * count);
    for (size_t at = 0; at < count; ++at) {
      const auto &tyre = static_cast<const WheelSettingsWV &>(*vehicle.wheels[at]);
      vehicle.peaks[at] = peakOf(tyre.mLongitudinalFriction);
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

void stepDrivetrain(WheeledVehicleController &controller, Vehicle &v, float last, float dt) {
  if (dt <= 0) return;
  Drivetrain &d = v.drive;
  VehicleEngine &engine = controller.GetEngine();
  VehicleTransmission &gearbox = controller.GetTransmission();
  VehicleConstraint &constraint = controller.GetConstraint();
  const Body &body = *constraint.GetVehicleBody();
  Wheels &wheels = constraint.GetWheels();
  const float forward = controller.GetForwardInput(), brake = controller.GetBrakeInput(), hand = controller.GetHandBrakeInput();
  const float rpm = VehicleEngine::cAngularVelocityToRPM;
  // The engine's speed as the step starts, as the last step's solve left it (`gearbox.Update`).
  const float read = engine.GetCurrentRPM();
  // The clutch opened while the handbrake holds a driven wheel of an automatic gearbox, the throttle
  // let go, as a driver's foot opens it for a handbrake turn (vehicleSpec.ts ANTI-LOCK): held, it
  // tied the wheel to an engine Jolt never lets fall below its idle (`VehicleEngine::ClampRPM`).
  const bool opened = forward == 0 && hand > 0 && !v.manual && handbrakeDrives(v);
  Clutch c;
  c.ratio = opened ? 0.0f : gearbox.GetCurrentRatio();
  c.geared = readGearing(v, controller, opened);
  c.inertia = engine.mInertia;
  c.idle = engine.mMinRPM / rpm, c.top = engine.mMaxRPM / rpm;
  c.wheels = wheelsAtClutch(v);
  c.launching = c.geared && !v.manual && c.wheels < v.launchRPM / rpm;
  c.floor = c.launching ? v.launchRPM / rpm : c.idle;
  c.capacity = c.geared ? gearbox.GetClutchFriction() * CLUTCH_RESERVE * engine.mMaxTorque : 0.0f;
  c.stiffness = gearbox.mClutchStrength;
  c.within = gripTime(gearbox, dt);
  settleClutch(v, engine, c, last, dt);
  d.kappa = d.locked ? c.inertia / (1 + c.inertia * d.spread) : 0.0f;
  // Jolt's own update of each wheel (`WheelWV::Update`): its damping, its angle and its slips — a
  // driven wheel turning with the engine damped through the drivetrain instead (`coupledStep`), its
  // drag a torque on the engine too.
  for (uint at = 0; at < wheels.size(); ++at) {
    auto &tyre = static_cast<WheelSettingsWV &>(*v.wheels[at]);
    const float damping = tyre.mAngularDamping;
    if (d.kappa > 0 && d.gearing[at] != 0) tyre.mAngularDamping = 0;
    static_cast<WheelWV *>(wheels[at])->Update(at, dt, constraint);
    tyre.mAngularDamping = damping;
  }
  readSplit(v, controller, c.ratio);
  // Which wheels the anti-lock brakes (vehicleSpec.ts ANTI-LOCK): past a walking pace each braked
  // wheel on the ground; one the handbrake holds, pulled, is the driver's to lock, for a slide, and
  // a stopped vehicle brakes as Jolt brakes it.
  const bool easing = brake > 0 && v.antiLock < FLT_MAX;
  for (size_t at = 0; at < wheels.size(); ++at) {
    const WheelSettingsWV &tyre = tyreOf(v, at);
    const bool pulled = hand > 0 && tyre.mMaxHandBrakeTorque > 0;
    d.eased[at] = easing && !pulled && tyre.mMaxBrakeTorque > 0 && wheels[at]->HasContact() &&
                  std::abs(groundAlong(body, *wheels[at])) > WALKING_PACE;
  }
  // What the engine drives with and loses within the step. It drives by its throttle and, but at
  // a launch, which is no shift, by the share an automatic gearbox's shift leaves of its torque, its
  // clutch's friction: that cut is an engine control's, its fuel cut. A launch is no shift: its
  // engine drives at its throttle as the clutch grips, so that it rises to its launch speed and
  // hands the wheels what their tyres take as soon as the clutch can — cut, the car's engine, held
  // at its idle, handed its wheels the friction's share of their take over the clutch's first
  // 0.3 s: 4.9 m/s after 1.5 s of full throttle, some 0.7 m/s short of its tyres' push. It brakes
  // through the gear it is in by its friction and its pumping, its throttle closed — an affine law
  // of its speed (`closedBraking`) — with a damping of its spin a page gives (`engineDamping`, none
  // on a car or a motorcycle: the law is all their friction), both less as it drives; cut through
  // a shift, it slows by its friction onto the wheels' speed in the next gear. A torque curve is
  // its engine's at the flywheel, a dyno's, its friction in it already.
  c.wheels = wheelsAtClutch(v);
  c.engine = d.kappa > 0 ? c.wheels : engine.GetAngularVelocity();
  const bool launch = c.launching && !gearbox.IsSwitchingGear();
  const float pedal = std::min(std::abs(forward), 1.0f), passed = passedShare(v, gearbox, launch);
  const float full = engine.GetTorque(1.0f);
  const float losses = (closedBraking(v, engine) + v.engineDamping * c.inertia * c.engine) * (1 - pedal * passed);
  float torque = pedal * full * passed;
  if (c.geared && v.traction < FLT_MAX && full > 0)
    torque = std::min(torque, std::max(tractionTorque(v, controller, c, losses, dt), 0.0f));
  // An automatic gearbox's engine behind its wheels at the clutch through a shift — onto a larger
  // ratio, down or into a gear from neutral on the move, or its own braking having brought it below
  // them through one — is blipped as its engine control does: it lands on the wheels' speed, its
  // idle at least and its redline at most, by the time the clutch grips — the switch's time left
  // and the clutch's release (`gripTime`) —, its braking held off meanwhile, the pedal pressed or
  // not. Left to the clutch, the engine fell through the switch, its braking on, and the clutch
  // pulled it up at the car's cost: coasting from second into first at 1,400 rpm, the car's fell
  // to its idle where its wheels asked 2,090 rpm, and pulling it up took some 0.65 m/s off the car.
  // Landed over the clutch's release alone, the engine met its wheels 0.2 s before the car's
  // clutch could grip. A manual gearbox's engine is its driver's to blip.
  const float synced = Clamp(c.wheels, c.idle, c.top);
  if (c.geared && !v.manual && gearbox.GetClutchFriction() < 1 && c.engine < synced)
    torque += Clamp(c.inertia * (synced - c.engine) / c.within + losses, 0.0f, full);
  // The clutch engaged, the engine's torque turns it and its driven wheels as one body, the limiter
  // cutting it to what brings them to its redline at the clutch, `Δ = Σ gᵢ²/Iwᵢ·(T − L)·dt / (1 +
  // Ie·Σ gᵢ²/Iwᵢ)`, never past rest: Jolt, which has none, held an engine its clutch's solve turned
  // past its redline back at it, and left the wheels the torque that spun it — at one gear's top the
  // car's wheels ran 8.7 % past the speed half its redline turns them at, and 6 % past it backing up.
  const bool dragged = d.kappa > 0;
  bool coupled = false;
  if (d.kappa > 0) {
    const float cut = losses + (c.top - c.wheels) * (1 + c.inertia * d.spread) / (d.spread * dt);
    float hold = 0;
    coupled = coupledStep(v, body, c, Clamp(cut, 0.0f, torque), losses, brake, hand, dt, hold);
    if (coupled) {
      engine.SetCurrentRPM(wheelsAtClutch(v) * rpm);
      for (size_t at = 0; at < wheels.size(); ++at)
        if (d.gearing[at] == 0) brakeWheel(v, body, at, brake, hand, dt);
    } else {
      // It lets go for the step, slipping the way it would have carried, the engine at its speed.
      d.locked = false, d.kappa = 0, d.way = hold > 0 ? 1 : -1;
      c.engine = engine.GetAngularVelocity();
    }
  }
  if (!coupled) slippingStep(v, body, engine, c, torque, losses, brake, hand, dragged, dt);
  readyFrictions(v);
  // Jolt's gearbox (`VehicleTransmission::Update`), which shifts up only while no wheel it drives
  // spins or is off the ground and the engine does not slow over the step, read as the step ends
  // against its start, as Jolt reads its own engine after its clutch's step and before it. The
  // clutch slipping or open, the engine ends the step here, the tyres never turning it. Engaged, it
  // ends the step with the tyres' solve (`solveTyres`): the gearbox reads it at the next step, the
  // last step's end against its start. Read a step late slipping too, through a shift the gearbox
  // read the rise of the step before it, not the engine cut and slowing by its braking, and with no
  // latency between shifts it shifted on at the shift's first step.
  bool spinning = false;
  for (size_t at = 0; at < wheels.size(); ++at)
    if (d.shares[at] > 0)
      spinning |= !wheels[at]->HasContact() || static_cast<const WheelWV *>(wheels[at])->mLongitudinalSlip > SPINNING;
  const float now = coupled ? read : engine.GetCurrentRPM(), before = coupled ? d.readRPM : read;
  gearbox.Update(dt, now, forward, !spinning && now >= before);
  d.readRPM = read;
}

bool solveTyres(WheeledVehicleController &controller, Vehicle &v, float dt) {
  // Jolt's own (`WheeledVehicleController::SolveLongitudinalAndLateralConstraints`): each tyre on the
  // ground pushes the body by the impulse that brings its wheel's rim to the ground's speed under it
  // in one step, within what it grips, then across; but a wheel turns by that impulse over the
  // drivetrain's inverse inertia at it, `(M⁻¹)ᵢᵢ`, its clutch engaged the rest handed to the other
  // driven wheels and the engine (`turnWheel`), and the limited slips' frictions hold their shafts
  // together between the tyres' pushes along and across (`solveSlips`). Jolt's velocity steps solve
  // it as they solve every contact, one wheel after the other, in its own order.
  Drivetrain &d = v.drive;
  VehicleConstraint &constraint = controller.GetConstraint();
  const Body &body = *constraint.GetVehicleBody();
  Wheels &wheels = constraint.GetWheels();
  const WheeledVehicleController::TireMaxImpulseCallback &grips = controller.GetTireMaxImpulseCallback();
  bool impulse = false;
  for (uint at = 0; at < wheels.size(); ++at) {
    auto &wheel = static_cast<WheelWV &>(*wheels[at]);
    if (!wheel.HasContact()) continue;
    const WheelSettingsWV &tyre = *wheel.GetSettings();
    float most = 0;
    grips(at, most, d.across[at], wheel.GetSuspensionLambda(), wheel.mCombinedLongitudinalFriction,
          wheel.mCombinedLateralFriction, wheel.mLongitudinalSlip, wheel.mLateralSlip, dt);
    const Vec3 relative = body.GetPointVelocity(wheel.GetContactPosition()) - wheel.GetContactPointVelocity();
    const float along = relative.Dot(wheel.GetContactLongitudinal());
    if (wheel.mBrakeImpulse != 0) {
      // Locked by its brake, which holds it so: its tread slides, within its grip, against the way
      // the ground goes under it.
      const float braking = std::min(wheel.mBrakeImpulse, most);
      impulse |= along >= 0 ? wheel.SolveLongitudinalConstraintPart(constraint, -braking, 0.0f)
                            : wheel.SolveLongitudinalConstraintPart(constraint, 0.0f, braking);
      continue;
    }
    const float u = d.gearing[at] / tyre.mInertia, inverse = 1 / tyre.mInertia - d.kappa * u * u;
    const float linear = (wheel.GetAngularVelocity() - along / tyre.mRadius) / inverse / tyre.mRadius;
    const float before = wheel.GetLongitudinalLambda();
    const float lambda = Clamp(before + linear, -most, most);
    impulse |= wheel.SolveLongitudinalConstraintPart(constraint, lambda, lambda);
    turnWheel(v, at, -(wheel.GetLongitudinalLambda() - before) * tyre.mRadius);
  }
  impulse |= solveSlips(v);
  for (uint at = 0; at < wheels.size(); ++at)
    if (wheels[at]->HasContact())
      impulse |= wheels[at]->SolveLateralConstraintPart(constraint, -d.across[at], d.across[at]);
  if (d.kappa > 0) controller.GetEngine().SetCurrentRPM(wheelsAtClutch(v) * VehicleEngine::cAngularVelocityToRPM);
  return impulse;
}

void Car::PostCollide(float dt, PhysicsSystem &) {
  stepDrivetrain(*this, vehicleAt(index), mPreviousDeltaTime, dt);
  mPreviousDeltaTime = dt;
}

bool Car::SolveLongitudinalAndLateralConstraints(float dt) { return solveTyres(*this, vehicleAt(index), dt); }

void Motorcycle::PostCollide(float dt, PhysicsSystem &) {
  stepDrivetrain(*this, vehicleAt(index), mPreviousDeltaTime, dt);
  mPreviousDeltaTime = dt;
}

bool Motorcycle::SolveLongitudinalAndLateralConstraints(float dt) {
  const bool impulse = solveTyres(*this, vehicleAt(index), dt);
  return lean(dt) || impulse;
}

bool Motorcycle::lean(float dt) {
  // Jolt's own, as `MotorcycleController::SolveLongitudinalAndLateralConstraints` runs it after its
  // tyres: an impulse about the body's forward toward the lean its tyres' force asks, only with
  // every wheel on the ground, its integral decaying while one is off it.
  if (!mEnableLeanController) return false;
  bool touching = true;
  for (const Wheel *wheel : mConstraint.GetWheels()) touching &= wheel->HasContact() && wheel->GetSuspensionLambda() > 0.0f;
  if (!touching) {
    mLeanSpringIntegratedDeltaAngle *= std::max(0.0f, 1.0f - mLeanSpringIntegrationCoefficientDecay * dt);
    return false;
  }
  Body *body = mConstraint.GetVehicleBody();
  const MotionProperties *motion = body->GetMotionProperties();
  const Vec3 forward = body->GetRotation() * mConstraint.GetLocalForward(), up = body->GetRotation() * mConstraint.GetLocalUp();
  // The angle to the target lean and its rate, and the impulse that brings it there.
  const float angle = -Sign(mTargetLean.Cross(up).Dot(forward)) * ACos(mTargetLean.Dot(up));
  const float rate = body->GetAngularVelocity().Dot(forward);
  const float total =
      (mLeanSpringConstant * angle - mLeanSpringDamping * rate + mLeanSpringIntegrationCoefficient * mLeanSpringIntegratedDeltaAngle) * dt;
  const Vec3 before = motion->GetAngularVelocity();
  const float change = total - mAppliedImpulse;
  body->AddAngularImpulse(change * forward);
  mAppliedImpulse = total;
  // The linear impulse at the centre of mass that cancels the mean velocity change at the wheels
  // the angular impulse made, each weighed by its contact force.
  const Vec3 turned = motion->GetAngularVelocity() - before;
  Vec3 moved = Vec3::sZero();
  float weight = 0;
  for (const Wheel *wheel : mConstraint.GetWheels()) {
    const float lambda = wheel->GetSuspensionLambda();
    weight += lambda;
    moved += lambda * turned.Cross(Vec3(wheel->GetContactPosition() - body->GetCenterOfMassPosition()));
  }
  body->AddImpulse(-moved / (weight * motion->GetInverseMass()));
  return change != 0.0f;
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

void holdEngine(Vehicle &v, float forward, float dt) {
  // The engine brakes through the gear it is in by its friction and its pumping, its throttle
  // closed — an affine law of its speed (`closedBraking`) —, less as it drives. Jolt's tracked
  // controller turns the engine with the tracks it drives, in gear past a trace of clutch friction,
  // and damps it only out of gear (`TrackedVehicleController::PostCollide`): so in gear its braking
  // is handed the tracks, through the gear as Jolt hands them the engine's torque — each track its
  // differential's ratio by its steering ratio by the gear's, by the clutch's friction —, slowing a
  // track turning the gear's way, never past rest; out of gear, Jolt's damping, with the page's
  // own (`engineDamping`) whatever the throttle. Damped alone, a tank's engine never braked in gear,
  // its documented 0.1 of its peak torque lost: Jolt set its speed from its tracks at each step.
  auto &controller = *static_cast<TrackedVehicleController *>(v.constraint->GetController());
  VehicleEngine &engine = controller.GetEngine();
  const VehicleTransmission &gearbox = controller.GetTransmission();
  const float braking = closedBraking(v, engine) * (1 - std::min(std::abs(forward), 1.0f));
  const float spin = engine.GetAngularVelocity();
  engine.mAngularDamping = v.engineDamping + (spin > 0 ? braking / (engine.mInertia * spin) : 0.0f);
  const float friction = gearbox.GetClutchFriction();
  if (dt <= 0 || braking <= 0 || gearbox.GetCurrentGear() == 0 || friction <= TRACKS_CLUTCHED) return;
  const float ratio = gearbox.GetCurrentRatio();
  VehicleTracks &tracks = controller.GetTracks();
  for (size_t side = 0; side < std::size(tracks); ++side) {
    VehicleTrack &track = tracks[side];
    const float steered = side == size_t(ETrackSide::Left) ? controller.GetLeftRatio() : controller.GetRightRatio();
    const float geared = ratio * track.mDifferentialRatio * steered;
    if (track.mAngularVelocity * geared <= 0) continue;
    const float slows = std::abs(geared) * friction * braking * dt / track.mInertia;
    track.mAngularVelocity -= std::copysign(std::min(slows, std::abs(track.mAngularVelocity)), track.mAngularVelocity);
  }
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

}  // namespace trillion
