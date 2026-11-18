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
// nothing but the body's own damping slows the body. So a car's or a motorcycle's engine and
// clutch are this file's (`tractionThrottle`, `driveWheels`), Jolt's clutch left open; a tracked
// vehicle's engine turns with its tracks as Jolt's tracked controller turns it (`holdEngine`).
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
/// cut (`tractionTorque`).
constexpr float SPUN = 2.0f;
/// A clutch's torque capacity over its engine's peak torque, its torque reserve (vehicleSpec.ts
/// CLUTCH): 1.2 to 1.5 for a road car's dry clutch, so that a worn lining still holds.
constexpr float CLUTCH_RESERVE = 1.3f;
/// The throttle Jolt's wheeled controller is handed while the pedal is pressed, its way's sign:
/// its automatic gearbox reads only whether and which way the pedal is pressed
/// (`VehicleTransmission::Update`, `WheeledVehicleController::AllowSleep`), and the engine's torque
/// is this file's (`settleEngine`), so Jolt's own is kept to a trace that never lands the engine
/// below its idle within its step (`VehicleEngine::ClampRPM`).
constexpr float HANDED_THROTTLE = 1e-4f;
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
/// The most stretches of the driven wheels' answer to the clutch per wheel (`readWheels`): a
/// tyre's slip meets its grip at most twice as the clutch's torque rises, once each way, and a
/// stretch more for a set a tyre leaves and takes again.
constexpr size_t PIECES_PER_WHEEL = 4;
/// How far past the clutch torque a tyre meets its grip at the set of tyres is settled again, N·m
/// (`readWheels`): a trace past a float's error on a clutch's torque, nothing a wheel feels.
constexpr float TRACE_TORQUE = 1e-3f;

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

/// The rate the spring of `wheel` on `body` is pressed in at, m/s, as Jolt's solve reads it
/// (`AxisConstraintPart::SolveVelocityConstraint`): the body's point it pushes at against the
/// ground's there, along the ground's normal into it — the contact the last cast found carried on
/// with the body over the step of `dt` s since, where the next cast finds it under the wheel. Read
/// where it was cast, the car pitching at 0.1 rad/s at 13 m/s would read 0.02 m/s off. `wheel` on the
/// ground.
float pressingOf(const Body &body, const Wheel &wheel, float dt) {
  const WheelSettings &spring = *wheel.GetSettings();
  const RVec3 touch = wheel.GetContactPosition();
  const RVec3 at = spring.mEnableSuspensionForcePoint ? body.GetWorldTransform() * spring.mSuspensionForcePoint
                                                       : touch + body.GetPointVelocity(touch) * dt;
  return -wheel.GetContactNormal().Dot(body.GetPointVelocity(at) - wheel.GetContactPointVelocity());
}

/// The cosine between the spring of `wheel` on `body` and the ground's normal into it, 0.1 at
/// least, as Jolt reads it (`VehicleConstraint::SetupVelocityConstraint`): the spring is as stiff
/// and as damped along that normal over it, and stretches by the body's travel along it over it.
/// `wheel` on the ground.
float slantOf(const Body &body, const Wheel &wheel) {
  return std::max(0.1f, (body.GetRotation() * wheel.GetSettings()->mSuspensionDirection).Dot(-wheel.GetContactNormal()));
}

/// How far the spring of `wheel` on `body` stretched over the last step of `dt` s, m: by the
/// body's travel along the ground's normal, at the rate it ended that step at (`pressingOf`), over
/// the slant (`slantOf`), as Jolt casts it from where the step moved the body.
float travelOf(const Body &body, const Wheel &wheel, float dt) {
  return -dt * pressingOf(body, wheel, dt) / slantOf(body, wheel);
}

/// How the bias the anti-roll bars of `v` hand the spring of wheel `at` changes over the step of
/// `dt` s, m/s, as Jolt sets it from its springs' lengths as it casts them (`VehicleConstraint::OnStep`):
/// the last bar naming the wheel, both of its wheels on the ground, its stiffness by the step by
/// the right spring's stretch less the left's, the left's the opposite.
float twistOf(const Vehicle &v, const Body &body, size_t at, float dt) {
  const Wheels &wheels = v.constraint->GetWheels();
  float twist = 0;
  for (const VehicleAntiRollBar &bar : v.constraint->GetAntiRollBars()) {
    if (bar.mLeftWheel != int(at) && bar.mRightWheel != int(at)) continue;
    const Wheel &left = *wheels[bar.mLeftWheel], &right = *wheels[bar.mRightWheel];
    const float side = bar.mLeftWheel == int(at) ? -1.0f : 1.0f;
    twist = left.HasContact() && right.HasContact()
                ? side * bar.mStiffness * dt * (travelOf(body, right, dt) - travelOf(body, left, dt))
                : 0.0f;
  }
  return twist;
}

/// What each wheel's spring of `v` presses its tyre on the ground with over the step of `dt` s
/// about to start, N·s (`Vehicle::loads`), and the rate it is pressed in at as the step starts
/// (`Vehicle::rates`). Jolt bounds a tyre's push along itself by its friction times its spring's
/// impulse of the same step, as its solve leaves it — the spring solved first at each of its
/// velocity steps (`WheeledVehicleController::SolveLongitudinalAndLateralConstraints`) —, and its
/// spring is implicit (`SpringPart`): it presses with `dt·(c + dt·k)·(s − b) − dt·k·x`, `x` its
/// stretch past its rest as the step casts it, `s` the rate it is pressed in at the step's end,
/// `b` its anti-roll bars' bias, `k` and `c` its stiffness and damping, as its tune hands them,
/// over the slant (`slantOf`). So from what it pressed with at the last step: its stretch since, at
/// the rate the body ended that step at (`travelOf`), and its bars' bias as they turn with it
/// (`twistOf`), both as Jolt will cast them on a flat ground; and the change of its rate within the
/// step, which only Jolt's solve sets, the body's at the wheel over the last step carried on. Its
/// grip misses by the change of the body's speed-up at the wheel from one step to the next, its
/// jerk by `dt³·(c + dt·k)`: read with the last step's impulse, a tyre's grip missed by the whole
/// change of its weight over a step — the car's driven tyres broken loose in first, squatting, by
/// 0.5 to 1 N·s, the engine 18 to 34 rpm off its wheels at the clutch. The last step's impulse as
/// it is from a spring that pressed nothing, on its bump stop or onto it, and none off the ground.
void readLoads(Vehicle &v, float dt) {
  const Body &body = *v.constraint->GetVehicleBody();
  const Wheels &wheels = v.constraint->GetWheels();
  for (size_t at = 0; at < wheels.size(); ++at) {
    const Wheel &wheel = *wheels[at];
    const WheelSettings &spring = *wheel.GetSettings();
    const float last = v.rates[at], lift = liftOf(wheel);
    v.loads[at] = lift;
    v.rates[at] = NAN;
    if (!wheel.HasContact()) continue;
    const float rate = v.rates[at] = pressingOf(body, wheel, dt), slant = slantOf(body, wheel);
    const float travel = -dt * rate / slant, length = wheel.GetSuspensionLength(), stop = spring.mSuspensionMinLength;
    if (lift <= 0 || spring.mSuspensionMaxLength <= stop || length < stop || length + travel < stop) continue;
    const float k = spring.mSuspensionSpring.mStiffness / slant, c = spring.mSuspensionSpring.mDamping / slant;
    const float rising = std::isnan(last) ? 0.0f : rate - last;
    v.loads[at] = std::max(lift - dt * k * travel + dt * (c + dt * k) * (rising - twistOf(v, body, at, dt)), 0.0f);
  }
}

/// What tyre `at` of `v` on the ground grips along itself, N, where its own friction along it is
/// `friction`: that friction met on its ground (`combineFriction`), times the weight its spring
/// presses it with over the step of `dt` s (`readLoads`). Not the friction it met at the last step,
/// which follows its slip: none at a launch, more as it spins.
float gripOf(const Vehicle &v, const WheelWV &wheel, size_t at, float friction, float dt) {
  float aside = 0;
  if (const Body *ground = groundOf(wheel)) combineFriction(uint(at), friction, aside, *ground, wheel.GetContactSubShapeID());
  return friction * v.loads[at] / dt;
}

/// The speed of the ground under `wheel` of `body` along the wheel, m/s, as Jolt reads its slip
/// (`WheelWV::Update`): positive rolling forward; `wheel` on the ground.
float groundAlong(const Body &body, const Wheel &wheel) {
  return patchVelocity(body, wheel).Dot(wheel.GetContactLongitudinal());
}

/// The foot brake, N·m, the anti-lock hands wheel `at` of `v` on `body` for a step of `dt` s, the
/// pedal's `full` at most (vehicleSpec.ts ANTI-LOCK); below 0 where it leaves the pedal's whole: off
/// the ground, at a walking pace or below, or turning against the ground under it. Read once the
/// wheel has turned this step — damped by Jolt's controller, a driven one handed its clutch's
/// torque (`driveWheels`) —, before its tyre meets the ground: the torque that brings that spin to
/// the ground's under it short by the slip it holds, its peak's end and `antiLock`, within the
/// step. Its tyre grips back what it grips at that slip (its curve there on its ground, under the
/// weight its spring presses it with over the step, `readLoads`): so that grip at its radius, and
/// the spin to take off past it.
/// A wheel left past that slip is braked less at the next step, one short of it more.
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
  const float grip = gripOf(v, wheel, at, tyre.mLongitudinalFriction.GetValue(slip), dt) * tyre.mRadius;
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

/// A wheel's spin as Jolt's controller damps it first within a step of `dt` s
/// (`WheelWV::Update`).
float dampedSpin(const Wheel &wheel, float dt) {
  return wheel.GetAngularVelocity() * std::max(0.0f, 1.0f - static_cast<const WheelSettingsWV &>(*wheel.GetSettings()).mAngularDamping * dt);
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

/// A friction clutch's step (vehicleSpec.ts CLUTCH), read before Jolt's: the engine's spin and
/// the driven wheels' at the clutch, and how they answer the torque `C` it hands, N·m. The engine
/// ends the step at `e + dt·(T − L − C)/Ie`, `T` what it drives with, `L` what it loses; each
/// driven wheel is handed `R·F·C`, `R` its gearing and `F` its share of the clutch's torque,
/// Jolt's split (`readClutch`), and ends the step where its tyre leaves it (`readWheels`): held to
/// the ground, it turns with the body, which the clutch's torque speeds up with the car's whole
/// mass; sliding past its grip, it turns by `dt·R·F·C/Iw`, `Iw` its inertia, less what its tyre
/// pushes at that grip, so that the engine and such wheels answer the engine's torque as one body,
/// the car's left out. So the driven wheels' mean spin at the clutch ends the step at `W(C)`,
/// straight by stretches (`pieces`), rising with `C`. What else moves the body within the step is
/// read at the next: on the road its rolling and the air, a few rpm at the clutch in first. Jolt's
/// own clutch reckoned the ground's last impulse a torque outside a wheel of 0.9 kg·m² free of the
/// 1,470 kg it rolls under — in the car's first gear `dt/Ie` is 0.070 and its driven wheels' part
/// of the yield 0.77, where the body's is 0.0085 —, and passed 0.082 of the engine's torque and
/// 0.917 of its own last a step: floored in 0.2 s, the car's engine ran some 250 rpm ahead of its
/// wheels in first, and let go its clutch opened for a step, the engine falling 100 rpm below its
/// wheels, pulled back at the car's cost.
struct Clutch {
  /// The engine's spin as the step starts, and the driven wheels' mean spin at the clutch as it
  /// starts, rad/s.
  float engine = 0, wheels = 0;
  /// The driven wheels' mean spin at the clutch at the step's end against the torque it hands
  /// (`readWheels`), stretches by rising torque; none out of gear, where the clutch hands none.
  const std::vector<ClutchPiece> *pieces = nullptr;
  /// Its stiffness engaged, N·m·s: its friction by its strength (`clutch`), the torque it hands
  /// per rad/s of slip, so that engaged it slips some 2 rpm at the engine's peak torque; its
  /// capacity, N·m: its friction by its reserve of the engine's peak torque (`CLUTCH_RESERVE`), so
  /// that it grips as its friction rises over its release time after a shift, a manual one as its
  /// pedal lets it.
  float stiffness = 0, capacity = 0;
  /// The engine's idle, rad/s, and the least it drives the wheels down to: its idle, Jolt holding
  /// it there (`VehicleEngine::ClampRPM`) as an idle governor does — held to wheels below it, it
  /// would drive them with no torque of its own —, at a launch its launch speed.
  float idle = 0, floor = 0;
  /// The time left until the clutch grips, s (`gripTime`).
  float within = 0;
  /// The most clutch torque the driven tyres take, N·m, under the traction limit
  /// (`tractionTorque`): what the clutch hands at most while it slips; `FLT_MAX` none held.
  float taken = FLT_MAX;
  /// An automatic gearbox's driven wheels turning at the clutch below its engine's launch speed
  /// (vehicleSpec.ts LAUNCH): its clutch slips as a torque converter does, handing what the engine
  /// drives it with, its engine held at its launch speed.
  bool launching = false;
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

/// The driven wheels' mean spin about their axle at the clutch side of differential `d`, by its
/// ratio, as Jolt's centre limited slip reads it (`WheeledVehicleController::PostCollide`), each
/// wheel's damped spin in `spins`; false for a differential of no wheel.
bool axleSpin(const VehicleDifferentialSettings &d, const std::vector<float> &spins, float &spin) {
  float sum = 0, count = 0;
  for (int at : {d.mLeftWheel, d.mRightWheel})
    if (at >= 0) sum += spins[at], ++count;
  spin = count > 0 ? std::abs(sum * d.mDifferentialRatio / count) : 0;
  return count > 0;
}

/// The driven wheels' answer to the clutch of `v` over its step of `dt` s, its foot brake at
/// `brake`, for a clutch torque `C` within `most` either way, `count` driven wheels: their mean
/// spin at the clutch at the step's end, `W(C)`, stretch by stretch (`Vehicle::pieces`), each
/// driven wheel's gearing and spin per N·m set (`readClutch`). As Jolt's tyres answer within the
/// step (`SolveLongitudinalAndLateralConstraints`), each driven tyre on the ground takes off its
/// wheel's slip — brings it to the ground's speed under it, the body sped up by what every such
/// tyre and every sliding one push it with, `m` the body's mass and its undriven wheels' gripping
/// turning with it — unless that takes more than it grips, `G`: its friction at the slip Jolt reads
/// as the step starts, on its ground under the weight its spring presses it with over the step
/// (`gripOf`, `readLoads`). Past it, it slides
/// pushing at `G` its way, and its wheel turns by the clutch's torque, its brake and that push
/// alone. So with `u` the slip a tyre takes off, m/s, rising straight with `C`, and `h = Iw/r²`
/// its wheel's inertia at its tyre, it holds its wheel while `h·|u| ≤ G` and slides past it, the
/// sign of `u`'s way: each stretch keeps one set of tyres holding and sliding, settled at
/// `−most`, then switched at each `C` up to `most` where a tyre's `h·u` meets its grip. Read with
/// the last step's impulse for its push, and a tyre gripping as the step started held to the ground
/// however hard the clutch drove it, the wheels' spin at the step's end missed by up to what a
/// sliding tyre takes off its wheel in a step, `G·r/Iw`, times `R` at the clutch: floored in first
/// at 13 m/s with its throttle free of its tyres, the engine ran 1,130 rpm off its
/// wheels; in one gear of 30 to 1, the wheels thrown past the redline at the clutch dragged the
/// engine there, its limiter cut it, and its tyres slid back as often as on: the car crawled at
/// 0.88 m/s where its redline drove it at 3.46. Read under the last step's weight, a sliding
/// tyre's push missed by the change of its weight over a step (`readLoads`).
void readWheels(Vehicle &v, const Body &body, float brake, float most, float count, float dt) {
  const Wheels &wheels = v.constraint->GetWheels();
  float mass = 1 / body.GetMotionProperties()->GetInverseMass();
  for (size_t at = 0; at < wheels.size(); ++at) {
    const auto &wheel = static_cast<const WheelWV &>(*wheels[at]);
    const WheelSettingsWV &tyre = *wheel.GetSettings();
    const float h = tyre.mInertia / (tyre.mRadius * tyre.mRadius);
    if (v.gearing[at] == 0) {
      if (v.tied[at]) mass += h;
      continue;
    }
    // Its spin with neither clutch nor tyre, its brake as Jolt's turns it — the anti-lock's where
    // it holds the foot brake (`driveWheels`) —, and what its tyre grips within the step at the
    // slip Jolt reads (`WheelWV::Update`); none off the ground.
    float braking = brake * tyre.mMaxBrakeTorque + v.handbrake * tyre.mMaxHandBrakeTorque;
    if (v.antiLocking[at]) {
      const float full = v.footBrake * v.brakes[at], eased = antiLockTorque(v, body, at, full, dt);
      braking += eased >= 0 ? eased : full;
    }
    const float way = v.spins[at] != 0 ? Sign(v.spins[at]) : Sign(v.gearing[at]);
    v.loose[at] = v.spins[at] - (braking > 0 ? way * dt * braking / tyre.mInertia : 0.0f);
    v.holds[at] = 0;
    if (!wheel.HasContact()) continue;
    const float ground = v.grounds[at] = groundAlong(body, wheel);
    const float slip = std::abs(v.spins[at] * tyre.mRadius - ground) / std::max(std::abs(ground), 1e-3f);
    v.holds[at] = gripOf(v, wheel, at, tyre.mLongitudinalFriction.GetValue(slip), dt) * dt;
    v.slides[at] = v.tied[at] ? 0 : (v.loose[at] * tyre.mRadius > ground ? 1 : -1);
  }
  // The body's speed-up within the step on the set of holding and sliding tyres, m/s:
  // `(lead + rise·C) / weight`.
  float lead = 0, rise = 0, weight = mass;
  const auto line = [&] {
    lead = 0, rise = 0, weight = mass;
    for (size_t at = 0; at < wheels.size(); ++at) {
      if (v.gearing[at] == 0 || v.holds[at] <= 0) continue;
      const WheelSettingsWV &tyre = *static_cast<const WheelWV &>(*wheels[at]).GetSettings();
      const float r = tyre.mRadius, h = tyre.mInertia / (r * r);
      if (v.slides[at] != 0) {
        lead += v.slides[at] * v.holds[at];
        continue;
      }
      lead += (v.loose[at] * r - v.grounds[at]) * h, rise += v.clutched[at] * r * h, weight += h;
    }
  };
  // A tyre's `h·u` at `C` = `h·(u0 + du·C)`, `u0` and `du` on the set as `line` left it.
  const auto slipOf = [&](size_t at, float &u0, float &du) {
    const float r = static_cast<const WheelWV &>(*wheels[at]).GetSettings()->mRadius;
    u0 = v.loose[at] * r - v.grounds[at] - lead / weight;
    du = v.clutched[at] * r - rise / weight;
  };
  // The set at `C`: each tyre holding or sliding as its `h·u` there asks, read again until none
  // changes — tyres meeting their grip at one torque, as a pair on one axle does, switch together.
  const auto settle = [&](float C) {
    for (size_t round = 0; round <= wheels.size(); ++round) {
      line();
      bool moved = false;
      for (size_t at = 0; at < wheels.size(); ++at) {
        if (v.gearing[at] == 0 || v.holds[at] <= 0) continue;
        const WheelSettingsWV &tyre = *static_cast<const WheelWV &>(*wheels[at]).GetSettings();
        float u0 = 0, du = 0;
        slipOf(at, u0, du);
        const float u = u0 + du * C, h = tyre.mInertia / (tyre.mRadius * tyre.mRadius);
        const int8_t slides = h * std::abs(u) <= v.holds[at] ? 0 : (u > 0 ? 1 : -1);
        moved |= slides != v.slides[at];
        v.slides[at] = slides;
      }
      if (!moved) return;
    }
  };
  // From `−most` up to `most`, a stretch per set: each driven wheel's spin at the step's end held
  // to the ground, `(g + Δv)/r`, sliding, its spin less its tyre's push at its grip, and off the
  // ground, its spin. Past each torque a tyre meets its grip at, the set is settled a trace on.
  v.pieces.clear();
  float from = -most;
  settle(from);
  for (size_t event = 0; event < PIECES_PER_WHEEL * wheels.size(); ++event) {
    line();
    ClutchPiece piece{event == 0 ? -FLT_MAX : from, 0, 0};
    float next = most;
    bool turns = false;
    for (size_t at = 0; at < wheels.size(); ++at) {
      const float R = v.gearing[at];
      if (R == 0) continue;
      const WheelSettingsWV &tyre = *static_cast<const WheelWV &>(*wheels[at]).GetSettings();
      const float r = tyre.mRadius, h = tyre.mInertia / (r * r), p = v.clutched[at];
      if (v.holds[at] <= 0) {
        piece.wheels += R * v.loose[at], piece.yield += R * p;
        continue;
      }
      if (v.slides[at] == 0) {
        piece.wheels += R * (v.grounds[at] + lead / weight) / r, piece.yield += R * rise / weight / r;
      } else {
        piece.wheels += R * (v.loose[at] - v.slides[at] * v.holds[at] / (h * r)), piece.yield += R * p;
      }
      // Where its `h·u` next meets its grip as `C` rises: a tyre sliding back holds again, one
      // holding slides on its way.
      float u0 = 0, du = 0;
      slipOf(at, u0, du);
      const int8_t s = v.slides[at];
      if (du == 0 || (du > 0 && s > 0) || (du < 0 && s < 0)) continue;
      const float edge = (du > 0 ? (s < 0 ? -1.0f : 1.0f) : (s > 0 ? 1.0f : -1.0f)) * v.holds[at] / h;
      const float meets = (edge - u0) / du;
      if (meets > from && meets < next) next = meets, turns = true;
    }
    piece.wheels /= count, piece.yield /= count;
    v.pieces.push_back(piece);
    if (!turns) break;
    from = next;
    settle(from + TRACE_TORQUE);
  }
}

/// The clutch of `v` read for its step of `dt` s, its foot brake at `brake` (`Clutch`); false in neutral, with no driven
/// wheel, or with its clutch opened for a handbrake turn. Each wheel's damped spin, whether its
/// tyre grips, its gearing `R` and its share `F` of the clutch's torque set first, and its spin per
/// N·m of it, `dt·R·F/Iw` (`Vehicle::clutched`). Jolt's split (`WheeledVehicleController::PostCollide`):
/// each differential's share its own, but toward the slower of them past the centre limited slip
/// — the faster's share falling to none as their speeds' ratio reaches it —, then split between
/// its wheels by its own (`CalculateTorqueRatio`); `R` the gear's ratio by the differential's. Then
/// the driven wheels' answer to the clutch's torque (`readWheels`).
bool readClutch(Vehicle &v, const WheeledVehicleController &controller, bool opened, float brake, float dt, Clutch &c) {
  const VehicleTransmission &gearbox = controller.GetTransmission();
  const VehicleEngine &engine = controller.GetEngine();
  const Wheels &wheels = v.constraint->GetWheels();
  const Body &body = *v.constraint->GetVehicleBody();
  const float rpm = VehicleEngine::cAngularVelocityToRPM;
  c.engine = engine.GetAngularVelocity();
  c.idle = c.floor = engine.mMinRPM / rpm;
  for (size_t at = 0; at < wheels.size(); ++at) {
    v.spins[at] = dampedSpin(*wheels[at], dt);
    v.tied[at] = tiedOf(v, body, *wheels[at], at, v.spins[at]);
    v.gearing[at] = v.shares[at] = v.clutched[at] = 0;
  }
  const float ratio = gearbox.GetCurrentRatio();
  if (opened || ratio == 0) return false;
  float slowest = FLT_MAX, fastest = 0, spin = 0;
  for (const VehicleDifferentialSettings &d : controller.GetDifferentials())
    if (axleSpin(d, v.spins, spin)) slowest = std::min(slowest, spin), fastest = std::max(fastest, spin);
  if (slowest == FLT_MAX) return false;
  const float centre = controller.GetDifferentialLimitedSlipRatio();
  const bool limited = centre < FLT_MAX && fastest > slowest;
  float toward = 0;
  if (limited)
    for (const VehicleDifferentialSettings &d : controller.GetDifferentials())
      if (axleSpin(d, v.spins, spin)) toward += (fastest - spin) / (fastest - slowest);
  const float apart = std::max(fastest, 1e-3f) / std::max(slowest, 1e-3f) - 1;
  const float locked = limited ? std::min(apart / (centre - 1), 1.0f) : 0.0f;
  // Over the driven wheels: their count and their spins at the clutch.
  float count = 0, turning = 0;
  for (const VehicleDifferentialSettings &d : controller.GetDifferentials()) {
    if (!axleSpin(d, v.spins, spin)) continue;
    const float share = limited ? (1 - locked) * d.mEngineTorqueRatio + locked * (fastest - spin) / (fastest - slowest) / toward
                                : d.mEngineTorqueRatio;
    float left = 1, right = 1;
    if (d.mLeftWheel >= 0 && d.mRightWheel >= 0) d.CalculateTorqueRatio(v.spins[d.mLeftWheel], v.spins[d.mRightWheel], left, right);
    for (const auto [at, part] : {std::pair{d.mLeftWheel, left}, std::pair{d.mRightWheel, right}}) {
      if (at < 0) continue;
      const auto &tyre = static_cast<const WheelSettingsWV &>(*wheels[at]->GetSettings());
      v.gearing[at] = ratio * d.mDifferentialRatio, v.shares[at] = share * part;
      v.clutched[at] = dt * v.gearing[at] * v.shares[at] / tyre.mInertia;
      ++count;
      turning += v.gearing[at] * v.spins[at];
    }
  }
  c.wheels = turning / count;
  const float friction = gearbox.GetClutchFriction();
  c.stiffness = friction * v.clutchStrength;
  c.capacity = friction * CLUTCH_RESERVE * engine.mMaxTorque;
  readWheels(v, body, brake, c.capacity, count, dt);
  c.pieces = &v.pieces;
  c.within = gripTime(gearbox, dt);
  const float launch = v.launchRPM / rpm;
  c.launching = !v.manual && c.wheels < launch;
  if (c.launching) c.floor = launch;
  return true;
}

/// The driven wheels' mean spin at the clutch `c` at the step's end, rad/s, the clutch handing
/// `torque` N·m (`Clutch::pieces`, in gear).
float wheelsAt(const Clutch &c, float torque) {
  const ClutchPiece *on = &c.pieces->front();
  for (const ClutchPiece &piece : *c.pieces)
    if (torque >= piece.from) on = &piece;
  return on->wheels + on->yield * torque;
}

/// The torque the stiffness `k` of the clutch `c` hands, N·m, where the engine ends the step at
/// `end − give·C` handing `C`: the one `C = k·(end − give·C − W(C))`, which falls as `C` rises, on
/// the stretch of `W` it lands on (`Clutch::pieces`); none out of gear or of no stiffness.
float holdOf(const Clutch &c, float end, float give) {
  const float k = c.stiffness;
  if (k <= 0 || !c.pieces) return 0;
  const std::vector<ClutchPiece> &pieces = *c.pieces;
  for (size_t j = 0; j < pieces.size(); ++j) {
    const ClutchPiece &piece = pieces[j];
    const float to = j + 1 < pieces.size() ? pieces[j + 1].from : FLT_MAX;
    if (to < FLT_MAX && k * (end - give * to - piece.wheels - piece.yield * to) > to) continue;
    const float held = k * (end - piece.wheels) / (1 + k * (give + piece.yield));
    return Clamp(held, piece.from, to);
  }
  return 0;
}

/// The torque the engine's clutch `c` would hand at its stiffness this step, N·m, the engine driving
/// with `torque` and losing `losses` within the step of `dt` s, its inertia `inertia`: what holds
/// the engine at the step's end, `e + dt·(T − L − C)/Ie`, to the wheels', `W(C)`, through its
/// stiffness (`holdOf`).
float lockOf(const Clutch &c, float torque, float losses, float inertia, float dt) {
  return holdOf(c, c.engine + dt * (torque - losses) / inertia, dt / inertia);
}

/// The torque the engine's clutch `c` hands this step, N·m (vehicleSpec.ts CLUTCH, LAUNCH): what
/// holds the engine to its wheels (`lockOf`), within its capacity both ways; slipping — past its
/// capacity, or at a launch —, no more than the tyres take either way (`Clutch::taken`), until the
/// engine and the wheels meet; driving the wheels, no more than leaves the engine at its floor, its
/// idle, or at a launch its launch speed: there a torque converter hands what the engine drives it
/// with, and its spin past that speed, so that let go the engine falls back by its own braking
/// and never shoves the car on.
float clutchTorque(const Clutch &c, float torque, float losses, float inertia, float dt) {
  const float lock = lockOf(c, torque, losses, inertia, dt);
  const bool slipping = c.launching || std::abs(lock) > c.capacity;
  const float most = slipping ? std::min(c.capacity, c.taken) : c.capacity;
  const float pushes = std::max(torque - losses + inertia * std::max(c.engine - c.floor, 0.0f) / dt, 0.0f);
  return Clamp(lock, -most, std::min(most, pushes));
}

/// The engine torque, N·m, at most `torque`, that leaves the engine at its redline `top`, rad/s, by
/// the step's end through its clutch `c` (`clutchTorque`, vehicleSpec.ts REDLINE), as a rev limiter
/// cuts its fuel; `losses` what it loses, its inertia `inertia`, the step `dt` s. Its spin at the
/// step's end, `e + a·(T − L − C)` with `a = dt/Ie`, rises with its torque: holding its wheels it
/// hands what holds them to it ending at `top`, `C = k·(top − W(C))` (`holdOf`), so the torque that
/// lands it there is `L + C + (top − e)/a`, the same with what its clutch hands slipping. Jolt has
/// no limiter: it held an engine its clutch's solve turned past its redline back at it, and left
/// the wheels the torque that spun it — at one gear's top the car's wheels ran 8.7 % past the
/// speed half its redline turns them at, and 6 % past it backing up.
float redlineTorque(const Clutch &c, float torque, float losses, float inertia, float top, float dt) {
  const float a = dt / inertia;
  if (c.engine + a * (torque - losses - clutchTorque(c, torque, losses, inertia, dt)) <= top) return torque;
  float held = losses + holdOf(c, top, 0) + (top - c.engine) / a;
  const float handed = clutchTorque(c, held, losses, inertia, dt);
  if (handed != lockOf(c, held, losses, inertia, dt)) held = losses + handed + (top - c.engine) / a;
  return Clamp(held, 0.0f, torque);
}

/// The most engine torque, N·m, the driven tyres of `v` take under its traction limit
/// (vehicleSpec.ts TRACTION LIMIT), its pedal at `forward` (below 0 in reverse), its clutch `c` read
/// (`readClutch`), the engine losing `losses` within the step of `dt` s; `FLT_MAX` where none holds
/// it back, no driven tyre on the ground. Sets the most clutch torque the tyres take,
/// `Clutch::taken`: each driven tyre's share of its grip at its peak (`gripOf`) at its radius, and
/// what spins up its wheel as the body speeds up with their push and gravity along the way it goes,
/// and what its damping takes back at the speed it turns at, over its part of the clutch's torque
/// (`R·F`, Jolt's split): the tyre holding the least for its part sets it — summed over both, an
/// open differential would hand the one lighter on its spring more than it grips. A prediction
/// from the last step, which lags at a launch, a limited slip differential handing the torque from
/// wheel to wheel: so a tyre spinning at the last step is
/// handed less still, by the slip it may spin at over its own, until it grips again — the loop a
/// traction control closes. The engine then drives the clutch's `X`, the least of that and its
/// capacity, its losses, and its own spin's move within the step: with its wheels, `W(X) − W(0)`
/// at the clutch, less what brings it onto them by the time its clutch grips (`Clutch::within`) —
/// ahead of them after a shift up, behind them after a shift down a manual one's, an automatic's
/// brought up by its own blip (`tractionThrottle`) —, at once once it grips, where it lands on the
/// slip its stiffness leaves at `X`; at a launch, onto its launch speed at once, as a torque
/// converter holds it. Brought down at a rate of its gap over the release time, the gap a shift left
/// shrank by two thirds each 0.3 s and never closed: some 35 rpm at 90 km/h.
float tractionTorque(Vehicle &v, const WheeledVehicleController &controller, Clutch &c, float forward, float losses, float dt) {
  const VehicleEngine &engine = controller.GetEngine();
  const Wheels &wheels = v.constraint->GetWheels();
  const Body &body = *v.constraint->GetVehicleBody();
  // What each driven tyre on the ground grips at most, N (`grips`); below 0 off the ground.
  float pushed = 0;
  for (size_t at = 0; at < wheels.size(); ++at) {
    v.grips[at] = -1;
    if (v.shares[at] <= 0 || !wheels[at]->HasContact()) continue;
    v.grips[at] = gripOf(v, static_cast<const WheelWV &>(*wheels[at]), at, v.peaks[at].grip, dt);
    pushed += v.grips[at];
  }
  // How fast the body speeds up, its driven tyres pushing it with their share of their grip and
  // gravity along the way it goes.
  const float way = forward != 0 ? forward : controller.GetTransmission().GetCurrentRatio();
  const float downhill = std::copysign(1.0f, way) * gravityOf(v, body).Dot(body.GetRotation() * FORWARD);
  const float speeding = std::max(v.traction * pushed * body.GetMotionProperties()->GetInverseMass() + downhill, 0.0f);
  float taken = FLT_MAX;
  for (size_t at = 0; at < wheels.size(); ++at) {
    if (v.grips[at] < 0) continue;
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
    const float torque = v.traction * v.grips[at] * tyre.mRadius + tyre.mInertia * (speeding / tyre.mRadius + damped);
    taken = std::min(taken, gripping * torque / (std::abs(v.gearing[at]) * v.shares[at]));
  }
  c.taken = taken;
  if (taken == FLT_MAX) return FLT_MAX;
  const float handed = std::min(c.capacity, taken), free = wheelsAt(c, 0);
  const float gap = c.launching ? c.engine - c.floor : c.engine - free - (c.stiffness > 0 ? handed / c.stiffness : 0.0f);
  const float landing = c.launching ? gap : (v.manual ? gap : std::max(gap, 0.0f)) * dt / c.within;
  return handed + losses + engine.mInertia * (wheelsAt(c, handed) - free - landing) / dt;
}

/// The share of its engine's torque that drives through the gearbox of `v` this step: an
/// automatic's clutch friction, as an engine control cuts its torque through a shift — Jolt's own
/// cut (`WheeledVehicleController::PostCollide`) —, none cut at a `launch`, which is no shift; all
/// of it else.
float passedShare(const Vehicle &v, const VehicleTransmission &gearbox, bool launch) {
  return gearbox.mMode == ETransmissionMode::Auto && !launch ? gearbox.GetClutchFriction() : 1.0f;
}

/// Hands Jolt's `engine` its spin at the step's end, `end` rad/s, through what Jolt does to it
/// within its step (`WheeledVehicleController::PostCollide`), its clutch open: it damps the engine
/// first (`VehicleEngine::ApplyDamping`), then adds the torque its throttle `handed` drives with
/// (`HANDED_THROTTLE`), cut by an automatic's clutch friction, at the speed damping left — so the
/// engine is damped onto `end` less that torque's spin-up; at no speed, which no damping raises, it
/// is set there. Its gearbox, which reads the engine right after (`VehicleTransmission::Update`),
/// reads it at the step's end, turned with its wheels, and slowing from its speed as the step
/// started or not as it does: it shifts up only while the engine does not slow. Read as the step
/// starts, the engine Jolt alone turns runs `dt·T/Ie` past its wheels, some 200 rpm in the car's
/// first gear at full throttle, and never slows under a pressed pedal.
void settleEngine(VehicleEngine &engine, const VehicleTransmission &gearbox, float handed, float end, float dt) {
  const float rpm = VehicleEngine::cAngularVelocityToRPM;
  const float cut = gearbox.mMode == ETransmissionMode::Auto ? gearbox.GetClutchFriction() : 1.0f;
  const auto spunUp = [&](float at) {
    return dt * std::abs(handed) * cut * engine.mMaxTorque * engine.mNormalizedTorque.GetValue(at * rpm / engine.mMaxRPM) / engine.mInertia;
  };
  const float damped = end - spunUp(end - spunUp(end));
  const float spin = engine.GetAngularVelocity();
  if (spin > 0) engine.mAngularDamping = (1 - damped / spin) / dt;
  else engine.mAngularDamping = 0, engine.SetCurrentRPM(damped * rpm);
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
  // Each tyre's peak friction along itself and the slips it is met at (`tractionTorque`,
  // `antiLockTorque`), its brake as its tune set it, and the steered wheels, a tracked vehicle
  // having none: their lock, the middle of their attachments, and the least slip their lateral grip
  // peaks at (Jolt reads it in degrees).
  vehicle.lock = 0, vehicle.axle = Vec3::sZero();
  float peak = FLT_MAX, steered = 0;
  if (vehicle.kind != TRACKED) {
    const size_t count = vehicle.wheels.size();
    vehicle.peaks.resize(count);
    vehicle.grips.resize(count);
    vehicle.loads.resize(count, 0);
    vehicle.rates.resize(count, NAN);
    vehicle.spins.resize(count);
    vehicle.tied.resize(count);
    vehicle.gearing.resize(count);
    vehicle.shares.resize(count);
    vehicle.clutched.assign(count, 0);
    vehicle.loose.resize(count);
    vehicle.grounds.resize(count);
    vehicle.holds.resize(count);
    vehicle.slides.resize(count);
    vehicle.pieces.reserve(PIECES_PER_WHEEL * count + 1);
    vehicle.brakes.resize(count);
    vehicle.antiLocking.assign(count, 0);
    for (size_t at = 0; at < count; ++at) {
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

void driveWheels(Vehicle &v, float dt) {
  if (dt <= 0) return;
  const auto &controller = *static_cast<const WheeledVehicleController *>(v.constraint->GetController());
  // The clutch's torque on each driven wheel (`tractionThrottle`), in Jolt's own order: on its spin
  // as Jolt damped it, before Jolt's brake, which locks it or slows it after — Jolt's clutch solve
  // comes before its brakes (`WheeledVehicleController::PostCollide`), and a wheel its brake locked
  // keeps no spin its tyre's solve would read (`SolveLongitudinalAndLateralConstraints`).
  for (size_t at = 0; at < v.clutched.size(); ++at) {
    if (v.clutched[at] == 0) continue;
    auto &wheel = static_cast<WheelWV &>(*v.constraint->GetWheel(uint(at)));
    const WheelSettingsWV &tyre = *wheel.GetSettings();
    float spin = v.spins[at] + v.clutched[at];
    const float braking = controller.GetBrakeInput() * tyre.mMaxBrakeTorque + controller.GetHandBrakeInput() * tyre.mMaxHandBrakeTorque;
    const float stops = std::abs(spin) * tyre.mInertia / dt;
    wheel.mBrakeImpulse = braking > stops ? (braking - stops) * dt / tyre.mRadius : 0.0f;
    if (braking > stops) spin = 0;
    else if (braking > 0) spin -= Sign(spin) * braking * dt / tyre.mInertia;
    wheel.SetAngularVelocity(spin);
  }
  const Body &body = *v.constraint->GetVehicleBody();
  for (size_t at = 0; at < v.antiLocking.size(); ++at) {
    if (!v.antiLocking[at]) continue;
    auto &wheel = static_cast<WheelWV &>(*v.constraint->GetWheel(uint(at)));
    const WheelSettingsWV &tyre = *wheel.GetSettings();
    const float full = v.footBrake * v.brakes[at];
    // Its spin as it turns this step; the pedal's whole where the anti-lock leaves it (off the
    // ground, at a walking pace, turning against the ground).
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
    if (eased >= 0 && past <= wheel.mCombinedLongitudinalFriction * v.loads[at]) {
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

float tractionThrottle(Vehicle &v, float forward, float brake, float dt) {
  // Jolt's clutch stays open: its viscous solve is this file's friction clutch, its wheels' part
  // applied within Jolt's step (`driveWheels`). The clutch opened too while the handbrake holds a
  // driven wheel of an automatic gearbox, the throttle let go, as a driver's foot opens it for a
  // handbrake turn (vehicleSpec.ts ANTI-LOCK): held, it tied the wheel to an engine Jolt never lets
  // fall below its idle (`VehicleEngine::ClampRPM`).
  VehicleTransmission &gearbox = gearboxOf(v);
  gearbox.mClutchStrength = 0;
  const bool opened = forward == 0 && v.handbrake > 0 && !v.manual && handbrakeDrives(v);
  const auto &controller = *static_cast<const WheeledVehicleController *>(v.constraint->GetController());
  VehicleEngine &engine = engineOf(v);
  // The weight on each tyre over the step, which its grip reads here and in `driveWheels`.
  readLoads(v, dt);
  Clutch c;
  const bool geared = readClutch(v, controller, opened, brake, dt, c);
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
  const bool launch = geared && c.launching && !gearbox.IsSwitchingGear();
  const float pedal = std::min(std::abs(forward), 1.0f), passed = passedShare(v, gearbox, launch);
  const float inertia = engine.mInertia, spin = c.engine, full = engine.GetTorque(1.0f);
  const float losses = (closedBraking(v, engine) + v.engineDamping * inertia * spin) * (1 - pedal * passed);
  float torque = pedal * full * passed;
  if (geared && v.traction < FLT_MAX && full > 0)
    torque = std::min(torque, std::max(tractionTorque(v, controller, c, forward, losses, dt), 0.0f));
  // An automatic gearbox's engine behind its wheels at the clutch through a shift — onto a larger
  // ratio, down or into a gear from neutral on the move, or its own braking having brought it below
  // them through one — is blipped as its engine control does: it lands on the wheels' speed, its
  // idle at least and its redline at most, by the time the clutch grips — the switch's time left
  // and the clutch's release (`gripTime`) —, its braking held off meanwhile, the pedal pressed or
  // not. Left to the clutch, the engine fell through the switch, its braking on, and the clutch
  // pulled it up at the wheels' cost: coasting from second into first at 1,400 rpm, the car's fell
  // to its idle where its wheels asked 2,090 rpm, and pulling it up took some 0.65 m/s off the car.
  // Landed over the clutch's release alone, the engine met its wheels 0.2 s before the car's
  // clutch could grip. A manual gearbox's engine is its driver's to blip.
  const float top = engine.mMaxRPM / VehicleEngine::cAngularVelocityToRPM;
  const float synced = Clamp(c.wheels, c.idle, top);
  if (geared && !v.manual && gearbox.GetClutchFriction() < 1 && spin < synced)
    torque += Clamp(inertia * (synced - spin) / c.within + losses, 0.0f, full);
  // At its redline the engine's limiter cuts its torque to what holds it there (`redlineTorque`).
  torque = redlineTorque(c, torque, losses, inertia, top, dt);
  // The clutch a friction clutch (`clutchTorque`): the engine ends the step by it, within its idle
  // and its redline, and each driven wheel is handed its part within Jolt's step (`driveWheels`).
  const float clutch = geared ? clutchTorque(c, torque, losses, inertia, dt) : 0.0f;
  for (float &spun : v.clutched) spun *= clutch;
  const float end = Clamp(spin + dt * (torque - losses - clutch) / inertia, c.idle, top);
  const float handed = forward != 0 ? std::copysign(HANDED_THROTTLE, forward) : 0.0f;
  settleEngine(engine, gearbox, handed, end, dt);
  return handed;
}

}  // namespace trillion
