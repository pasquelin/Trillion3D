// The world's ragdolls (`ragdoll.h`): made by the page's RAGDOLL over its body slots with Jolt's own
// ragdoll — each part the mass its RAGDOLL gives, its asset's held within a ratio of its parent's
// (`partMasses`), a parent's inertia raised to its children's (`stiffen`), its joints solved as
// often as `muscle.velocitySteps` and `positionSteps` ask (`solverOn`), a part kept
// off its parent and off the parts it overlaps at rest (`DisableParentChildCollisions`) —, driven by
// RAGDOLL_DRIVE and RAGDOLL_POSE (`ragdollDrive.cpp`), written back after each step. Made again
// from one the same commands let go of (`setAsset`), it goes on as that body (`moveOn`, `goOn`).
// Its new capsules are kept apart by its new rest pose alone: two that overlap only in the pose it
// is made in are eased apart by Jolt's position solve, which gives no speed, never flung. A part's
// body is an ordinary slot to the rest of the module — contacts, queries, joints —, but its pose
// goes in its ragdoll's record, never in the pose buffer (`report.cpp`). Word layouts:
// `packages/sdk-core/src/physics/ragdoll/ragdollLayout.ts`.
#include "ragdoll.h"
#include "contacts.h"
#include "ragdollArms.h"
#include "ragdollShared.h"
#include "ragdollStep.h"
#include "words.h"

#include <Jolt/Physics/Body/BodyLock.h>
#include <Jolt/Physics/Collision/GroupFilterTable.h>
#include <Jolt/Physics/Collision/Shape/RotatedTranslatedShape.h>
#include <Jolt/Physics/Constraints/SwingTwistConstraint.h>
#include <Jolt/Skeleton/Skeleton.h>

#include <algorithm>
#include <cmath>

using namespace JPH;

namespace trillion {

namespace {

/// Writes of a resting ragdoll's state before it goes quiet until it moves (`vehicles.cpp`'s rule).
constexpr uint32_t REST_WRITES = 2;

std::vector<Rig> rigs;
/** After a step, the ragdolls' state (`RAGDOLL_STATE_WORDS`, `PART_POSE_WORDS` a part). */
std::vector<uint32_t> state;

/// A part's body as its ragdoll was let go of (`leave`): its engine id, its frame's origin and its
/// centre of mass in the world, its velocity, m/s, and its spin, rad/s; its wound
/// (`RagdollPartState::wound`).
struct LeftBody {
  uint32_t engine = 0;
  Vec3 at = Vec3::sZero(), centre = Vec3::sZero(), linear = Vec3::sZero(), angular = Vec3::sZero();
  float wound = 0;
};

/// What a ragdoll let go of leaves for one the same commands make again from it (`moveOn`,
/// `goOn`): its mode, its status and its reflexes at its last step, its parts' bodies, and the lift
/// its ground set its pose at and how fast that came down (`Rig::lift`, `Rig::sinking`): none but
/// for a body set on its ground.
struct Left {
  uint32_t mode = RAGDOLL_ANIMATED, status = 0;
  Reflexes reflexes;
  std::vector<LeftBody> bodies;
  float lift = 0, sinking = 0;
};

/// The ragdolls let go of by the commands of the run `leftAt` (`World::step`): what a RAGDOLL of
/// that same run goes on from, none of an earlier run's — read at a make alone, never at a step.
std::vector<Left> left;
uint32_t leftAt = 0;

/// The capsule of the part at `p` (`RAGDOLL_PART_WORDS`) placed in its bone's frame: a sphere for a
/// half height of 0, or for a cylinder too short for Jolt's contacts on its side (`capsuleShape`).
RefConst<Shape> capsuleOf(const uint32_t *p) {
  const uint32_t *c = p + RAGDOLL_AT_CAPSULE;
  return new RotatedTranslatedShape(vec3(c + 2), quat(c + 5), capsuleShape(f32(c + 1), capsuleRadius(c)));
}

/// The volume, m³, of the capsule the part at `p` is given (`RAGDOLL_PART_WORDS`) — its asset's, its
/// radius and half height read as `capsuleOf` reads them —, by Jolt's own sums for a capsule and a
/// sphere (`CapsuleShape::GetVolume`, `SphereShape`'s for a half height of 0): never that of the
/// sphere a short one is made (`capsuleShape`), which lacks its cylinder.
float capsuleVolume(const uint32_t *p) {
  const uint32_t *c = p + RAGDOLL_AT_CAPSULE;
  const float radius = capsuleRadius(c), half = std::max(f32(c + 1), 0.0f);
  return 4.0f / 3.0f * JPH_PI * Cubed(radius) + 2.0f * JPH_PI * half * Square(radius);
}

/// The joint of the part at `p` to its parent, each frame given in its body's frame and set about
/// its centre of mass (`LocalToBodyCOM`): `parent` and `part` are their shapes' centres; its limits
/// `state`'s (`readLimits`).
Ref<SwingTwistConstraintSettings> jointOf(const uint32_t *p, Vec3 parent, Vec3 part, const RagdollPartState &state) {
  const uint32_t *a = p + RAGDOLL_AT_JOINT_ON_PARENT, *b = p + RAGDOLL_AT_JOINT_ON_PART;
  Ref<SwingTwistConstraintSettings> joint = new SwingTwistConstraintSettings;
  joint->mSpace = EConstraintSpace::LocalToBodyCOM;
  joint->mPosition1 = RVec3(vec3(a) - parent);
  joint->mTwistAxis1 = vec3(a + 3).NormalizedOr(Vec3::sAxisY());
  joint->mPlaneAxis1 = vec3(a + 6).NormalizedOr(Vec3::sAxisX());
  joint->mPosition2 = RVec3(vec3(b) - part);
  joint->mTwistAxis2 = vec3(b + 3).NormalizedOr(Vec3::sAxisY());
  joint->mPlaneAxis2 = vec3(b + 6).NormalizedOr(Vec3::sAxisX());
  // The contract's cones are named by the axis the part turns about (`RagdollJoint`): `normal half
  // cone` about the normal axis, `plane half cone` about the plane axis. Jolt names them by the
  // plane the twist axis swings in: its plane half cone is the turn about the normal axis (swing
  // y), its normal one the turn about the plane axis (swing z) — a hinge about the plane axis is
  // its normal cone (`RagdollLoader.cpp`).
  joint->mPlaneHalfConeAngle = state.aboutNormal;
  joint->mNormalHalfConeAngle = state.aboutPlane;
  joint->mTwistMinAngle = state.twistMin;
  joint->mTwistMaxAngle = state.twistMax;
  return joint;
}

/// A part's frame in a RAGDOLL part, at `w`: position, then turn.
Mat44 frameAt(const uint32_t *w) { return Mat44::sRotationTranslation(quat(w + 3), vec3(w)); }

/// Each joint's load (`RagdollPartState::load`): its subtree's weight times each part's distance
/// from the joint at rest; the height of the parts' lowest point at rest (`Rig::low`), and the
/// root's height above it (`Rig::stand`).
void measureLoads(Rig &rig, const uint32_t *w, const std::vector<Mat44> &rest) {
  const RagdollSettings &settings = *rig.settings;
  rig.low = rest[0].GetTranslation().GetY();
  for (size_t i = rig.parts.size(); i-- > 0;) {
    const uint32_t *p = w + RAGDOLL_WORDS + i * RAGDOLL_PART_WORDS;
    Vec3 joint = rest[i] * vec3(p + RAGDOLL_AT_JOINT_ON_PART);
    const Shape *shape = settings.mParts[i].GetShape();
    rig.low = std::min(rig.low, shape->GetWorldSpaceBounds(rest[i].PreTranslated(shape->GetCenterOfMass()), Vec3::sReplicate(1.0f)).mMin.GetY());
    for (size_t j = i; j < rig.parts.size(); ++j) {
      if (!hangsFrom(rig.parts, int(j), int(i))) continue;
      const RagdollSettings::Part &part = settings.mParts[j];
      Vec3 centre = rest[j] * part.GetShape()->GetCenterOfMass();
      rig.parts[i].load += STANDARD_GRAVITY * part.GetMassProperties().mMass * (centre - joint).Length();
    }
  }
  rig.stand = rest[0].GetTranslation().GetY() - rig.low;
}

/// Half the narrowest range `state`'s joint turns freely in, radians — a cone's half angle, half
/// its twist's span —, the ones Jolt holds locked left out; 0 with every one locked.
float softRoom(const RagdollPartState &state) {
  float room = 0;
  for (float half : {state.aboutNormal, state.aboutPlane, 0.5f * (state.twistMax - state.twistMin)})
    if (half >= LOCKED_ANGLE && (room == 0 || half < room)) room = half;
  return room;
}

/// `state`'s limits from the four floats at `l` — `normal half cone, plane half cone, twist min,
/// twist max`, each within a half turn — and its soft limit from the three at `soft`; whether it has
/// one. What its joint is made with (RAGDOLL), or set to in place (RAGDOLL_LIMITS).
bool readLimits(RagdollPartState &state, const uint32_t *l, const uint32_t *soft) {
  state.aboutNormal = Clamp(f32(l), 0.0f, JPH_PI), state.aboutPlane = Clamp(f32(l + 1), 0.0f, JPH_PI);
  state.sineNormal = std::sin(0.5f * state.aboutNormal), state.sinePlane = std::sin(0.5f * state.aboutPlane);
  state.twistMin = Clamp(f32(l + 2), -JPH_PI, JPH_PI);
  state.twistMax = Clamp(f32(l + 3), state.twistMin, JPH_PI);
  // Its soft limit: a margin no wider than half its narrowest free range — a range's two ends
  // never push at once —, the spring's rate from its Hz.
  state.softMargin = std::min(std::max(f32(soft), 0.0f), softRoom(state));
  state.softOmega = 2 * JPH_PI * std::max(f32(soft + 1), 0.0f);
  state.softDamping = std::max(f32(soft + 2), 0.0f);
  if (state.softOmega <= 0) state.softMargin = 0;
  return state.softMargin > 0;
}

/// How far a part's turning may share in what its joints and its contacts correct: its inertia is
/// raised about each of its principal axes until an error across an arm along another of them is
/// put right no more than `CONDITION_RATIO` times as much by turning it as by moving it — less for
/// a part whose reach is under `CONDITION_REACH`, m —, a part of `CONDITION_LARGEST` kg·m² or more
/// left as it is. A light, thin part — a hand on a wrist that bears the body, a forearm wedged under
/// it — otherwise gives a joint's error to its own spin, and its joint stands past its limit or off
/// its place under a load at rest. Inertia conditioning, at the defaults a physics engine runs its
/// bodies with: a sphere and a cube are left as they are.
constexpr float CONDITION_RATIO = 2.5f, CONDITION_REACH = 0.2f, CONDITION_LARGEST = 1.0f;

/// How far part `i` of `settings` reaches from its centre of mass along each of its principal axes
/// `axes`, m: half its capsule's bounds, and the joint to its parent and each of its children's on
/// it — the arms its constraints act at.
Vec3 armsOf(const RagdollSettings &settings, size_t i, Mat44Arg axes) {
  const RagdollSettings::Part &part = settings.mParts[i];
  Mat44 into = axes.Transposed3x3();
  Vec3 centre = part.GetShape()->GetCenterOfMass();
  Vec3 arms = 0.5f * part.GetShape()->GetLocalBounds().Transformed(into * Mat44::sTranslation(-centre)).GetSize();
  auto reach = [&](const TwoBodyConstraintSettings &joint, bool own) {
    const auto &swing = static_cast<const SwingTwistConstraintSettings &>(joint);
    arms = Vec3::sMax(arms, into.Multiply3x3(Vec3(own ? swing.mPosition2 : swing.mPosition1)).Abs());
  };
  if (part.mToParent) reach(*part.mToParent, true);
  for (size_t c = i + 1; c < settings.mParts.size(); ++c)
    if (size_t(settings.mSkeleton->GetJoint(int(c)).mParentJointIndex) == i) reach(*settings.mParts[c].mToParent, false);
  return arms;
}

/// The principal `moments` of a part of `mass` reaching `arms` (`armsOf`), conditioned
/// (`CONDITION_RATIO`): each at least the mass times the longest arm across it squared, over the
/// ratio.
Vec3 conditioned(Vec3 moments, float mass, Vec3 arms) {
  if (moments.ReduceMax() >= CONDITION_LARGEST) return moments;
  float ratio = CONDITION_RATIO * std::min(1.0f, arms.ReduceMax() / CONDITION_REACH);
  Vec3 square = arms * arms;
  for (uint j = 0; j < 3; ++j)
    moments.SetComponent(j, std::max(moments[j], mass * std::max(square[(j + 1) % 3], square[(j + 2) % 3]) / ratio));
  return moments;
}

/// Each part of `settings` given the mass its RAGDOLL gives — its asset's, held by the page within
/// a ratio of its parent's along its chain (`partMasses`, `MASS_RATIO`), where Jolt's own evening
/// holds every part within 0.8 and 1.2 of its parent's — and the inertia its capsule has at that
/// mass, conditioned (`conditioned`), a parent's then raised to the sum of its children's about
/// each of its axes, never past twice its own: the second half of `RagdollSettings::Stabilize`
/// (Strunk, "Stop my Constraints from Blowing Up!", slide 34). Neither changes a mass. Its parts in
/// order, each after its parent, their joints set; false for an inertia with no principal axes.
bool stiffen(RagdollSettings &settings) {
  size_t count = settings.mParts.size();
  std::vector<Mat44> axes(count);
  std::vector<Vec3> moments(count);
  std::vector<float> children(count, 0.0f);
  for (size_t i = 0; i < count; ++i) {
    RagdollSettings::Part &part = settings.mParts[i];
    part.mMassPropertiesOverride = part.GetMassProperties();
    part.mOverrideMassProperties = EOverrideMassProperties::MassAndInertiaProvided;
    if (!part.mMassPropertiesOverride.DecomposePrincipalMomentsOfInertia(axes[i], moments[i])) return false;
    moments[i] = conditioned(moments[i], part.mMassPropertiesOverride.mMass, armsOf(settings, i, axes[i]));
  }
  // From the leaves up: a part's sum holds all that hangs from it.
  for (size_t i = count; i-- > 1;)
    children[size_t(settings.mSkeleton->GetJoint(int(i)).mParentJointIndex)] += moments[i].ReduceMax() + children[i];
  for (size_t i = 0; i < count; ++i) {
    if (children[i] > 0)
      moments[i] = Vec3::sMax(moments[i], Vec3::sReplicate(std::min(2 * moments[i].ReduceMax(), children[i])));
    settings.mParts[i].mMassPropertiesOverride.mInertia = axes[i] * Mat44::sScale(moments[i]) * axes[i].Inversed3x3();
  }
  return true;
}

/// Jolt's ragdoll settings of the RAGDOLL at `w`; false for parts out of order (a parent after its
/// child, or a second root).
bool settle(Rig &rig, const uint32_t *w) {
  uint32_t count = w[2];
  rig.settings = new RagdollSettings;
  Ref<Skeleton> skeleton = new Skeleton;
  rig.settings->mSkeleton = skeleton;
  rig.settings->mParts.resize(count);
  rig.parts.assign(count, {});
  std::vector<Mat44> rest(count);
  for (uint32_t i = 0; i < count; ++i) {
    const uint32_t *p = w + RAGDOLL_WORDS + i * RAGDOLL_PART_WORDS;
    int parent = p[RAGDOLL_AT_PARENT] == MISS ? -1 : int(p[RAGDOLL_AT_PARENT]);
    if (i == 0 ? parent != -1 : parent < 0 || parent >= int(i)) return false;
    skeleton->AddJoint("", parent);
    RagdollSettings::Part &part = rig.settings->mParts[i];
    part.SetShape(capsuleOf(p));
    part.mPosition = RVec3(vec3(p + RAGDOLL_AT_NOW));
    part.mRotation = quat(p + RAGDOLL_AT_NOW + 3);
    part.mMotionType = EMotionType::Dynamic;
    // Cast along its motion where a step carries it past a share of its width
    // (`EMotionQuality::LinearCast`): a thin limb — a wing's tip, a hand — swung or dropped fast
    // stops on the floor it would cross in a step, where the contacts found ahead of it
    // (`mSpeculativeContactDistance`) reach 2 cm. Seated in what moves, it is cast as it moves in
    // its seat (`ragdollActsRide.cpp`).
    part.mMotionQuality = EMotionQuality::LinearCast;
    part.mObjectLayer = ObjectLayer(w[3]);
    part.mOverrideMassProperties = EOverrideMassProperties::CalculateInertia;
    part.mMassPropertiesOverride.mMass = std::max(f32(p + RAGDOLL_AT_MASS), 1e-3f);
    rest[i] = frameAt(p + RAGDOLL_AT_REST);
    RagdollPartState &state = rig.parts[i];
    state.parent = parent;
    // Its flesh's own mass — the asset's, never the one it is simulated at, held near its parent's
    // along its chain — over its asset's capsule's volume, never the sphere a short one is made
    // (`capsuleVolume`): what its bone's thickness is read by (`ragdollFracture.cpp`) and the
    // water bears it as (`buoyancy.cpp`).
    state.density = std::max(f32(p + RAGDOLL_AT_FLESH), 1e-3f) / capsuleVolume(p);
    // Its targets where the animation holds it, its body where it stands: apart for a ragdoll made
    // again where its bodies stood, whose fall is measured from them all the same.
    state.to = state.at = state.before = vec3(p + RAGDOLL_AT_TARGET);
    state.toTurn = state.atTurn = state.beforeTurn = quat(p + RAGDOLL_AT_TARGET + 3);
    if (parent < 0) continue;
    if (readLimits(state, p + RAGDOLL_AT_LIMITS, p + RAGDOLL_AT_SOFT)) rig.soft = true;
    Vec3 parentCentre = rig.settings->mParts[parent].GetShape()->GetCenterOfMass();
    part.mToParent = jointOf(p, parentCentre, part.GetShape()->GetCenterOfMass(), state);
  }
  if (!stiffen(*rig.settings)) return false;
  rig.settings->DisableParentChildCollisions(rest.data());
  rig.settings->CalculateBodyIndexToConstraintIndex();
  rig.settings->CalculateConstraintPriorities();
  measureLoads(rig, w, rest);
  // Its joints' friction as made (`muscle.friction`, `frictionOn`): the tuning the module holds
  // until the page's.
  for (uint32_t i = 1; i < count; ++i) {
    TwoBodyConstraintSettings &joint = *rig.settings->mParts[i].mToParent;
    static_cast<SwingTwistConstraintSettings &>(joint).mMaxFrictionTorque = TUNE_DEFAULT[TUNE_MUSCLE_FRICTION] * rig.parts[i].load;
  }
  mapReflexBody(rig, w);
  return true;
}

/// Sets each joint of `rig` to the friction a joint with no motor turns against, `muscle.friction`
/// of its load (N·m): a plain ragdoll's limbs come to rest rather than swinging on.
void frictionOn(Rig &rig) {
  float share = rig.tuned[TUNE_MUSCLE_FRICTION];
  for (size_t i = 1; i < rig.parts.size(); ++i) rig.parts[i].constraint->SetMaxFrictionTorque(share * rig.parts[i].load);
}

/// Sets how often each step the solver works `rig`'s joints and its parts' contacts: its speeds
/// `muscle.velocitySteps` times, its places `muscle.positionSteps` times — 0 the world's own —, on
/// each joint and each part's body, a part torn off too. The steps an island takes are the most
/// of its bodies' and its joints' (`CalculateSolverSteps`): what holds its joints together beside
/// the evening of its masses (`partMasses`, `stiffen`).
void solverOn(Rig &rig) {
  uint32_t speeds = uint32_t(std::lround(rig.tuned[TUNE_MUSCLE_VELOCITY_STEPS]));
  uint32_t places = uint32_t(std::lround(rig.tuned[TUNE_MUSCLE_POSITION_STEPS]));
  const BodyLockInterfaceNoLock &locks = world().system->GetBodyLockInterfaceNoLock();
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    if (i > 0 && rig.parts[i].constraint) {
      rig.parts[i].constraint->SetNumVelocityStepsOverride(speeds);
      rig.parts[i].constraint->SetNumPositionStepsOverride(places);
    }
    BodyLockWrite lock(locks, rig.ragdoll->GetBodyID(int(i)));
    if (!lock.Succeeded() || lock.GetBody().IsStatic()) continue;
    MotionProperties &motion = *lock.GetBody().GetMotionProperties();
    motion.SetNumVelocityStepsOverride(speeds);
    motion.SetNumPositionStepsOverride(places);
  }
}

/// Keeps what `rig`, let go of, leaves for a ragdoll the same commands make again from it (`Left`):
/// each part's body but one torn off — a body of its own, which the part made whole again does not
/// go on with —; nothing of a ragdoll a body of which went non-finite, whose motion is none to go on
/// with.
void leave(const Rig &rig) {
  World &w = world();
  if (leftAt != w.step) left.clear();
  leftAt = w.step;
  Left kept{rig.mode, rig.status, rig.reflexes, {}, rig.lift, rig.sinking};
  const BodyLockInterfaceNoLock &locks = w.system->GetBodyLockInterfaceNoLock();
  auto finite = [](Vec3 v) { return std::isfinite(v.GetX()) && std::isfinite(v.GetY()) && std::isfinite(v.GetZ()); };
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    if (rig.parts[i].torn) continue;
    BodyLockRead lock(locks, rig.ragdoll->GetBodyID(int(i)));
    if (!lock.Succeeded()) continue;
    const Body &body = lock.GetBody();
    LeftBody was{w.slots[rig.parts[i].slot].engine, Vec3(body.GetPosition()), Vec3(body.GetCenterOfMassPosition()),
                 body.GetLinearVelocity(), body.GetAngularVelocity(), rig.parts[i].wound};
    if (!finite(was.at) || !finite(was.centre) || !finite(was.linear) || !finite(was.angular)) return;
    kept.bodies.push_back(was);
  }
  left.push_back(std::move(kept));
}

/// The body `engine` names among those the commands of this run let go of (`left`), `of` set to the
/// ragdoll it was a part of; null for none (`MISS`).
const LeftBody *leftBody(uint32_t engine, const Left *&of) {
  if (engine == MISS) return nullptr;
  for (const Left &l : left)
    for (const LeftBody &body : l.bodies)
      if (body.engine == engine) return (of = &l, &body);
  return nullptr;
}

/// Sets each part of `rig`'s settings, from the RAGDOLL at `w`, moving on as the body it goes on
/// from (`RAGDOLL_AT_WAS`): that body's motion at the part's own centre of mass, both read off its
/// bone's origin — a capsule moved along its bone moves as the bone does —; a part none goes on from
/// moves as its parent does at its place, the root as the first part one goes on from. A part goes
/// on wounded as that body was (`bullet`: its wounds keep their own clock). Returns the ragdoll they
/// go on from; null for none, its parts made still, as at a first make.
const Left *moveOn(Rig &rig, const uint32_t *w) {
  if (left.empty()) return nullptr;
  // An earlier run's are none to go on from: let go of.
  if (leftAt != world().step) {
    left.clear();
    return nullptr;
  }
  auto &parts = rig.settings->mParts;
  auto centre = [&](size_t i) { return Vec3(parts[i].mPosition) + parts[i].mRotation * parts[i].GetShape()->GetCenterOfMass(); };
  const Left *from = nullptr;
  std::vector<bool> moving(parts.size(), false);
  int first = -1;
  for (size_t i = 0; i < parts.size(); ++i) {
    const LeftBody *body = leftBody(w[RAGDOLL_WORDS + i * RAGDOLL_PART_WORDS + RAGDOLL_AT_WAS], from);
    if (!body) continue;
    Vec3 arm = centre(i) - Vec3(parts[i].mPosition) - (body->centre - body->at);
    parts[i].mLinearVelocity = body->linear + body->angular.Cross(arm);
    parts[i].mAngularVelocity = body->angular;
    rig.parts[i].wound = body->wound;
    moving[i] = true;
    if (first < 0) first = int(i);
  }
  if (first < 0) return nullptr;
  // Parents first: the part a new one moves as moves by the time it is read.
  for (size_t i = 0; i < parts.size(); ++i) {
    if (moving[i]) continue;
    size_t by = rig.parts[i].parent >= 0 ? size_t(rig.parts[i].parent) : size_t(first);
    parts[i].mAngularVelocity = parts[by].mAngularVelocity;
    parts[i].mLinearVelocity = parts[by].mLinearVelocity + parts[by].mAngularVelocity.Cross(centre(i) - centre(by));
  }
  return from;
}

/// `rig`, made again from the ragdoll `was` left (`moveOn`) and not lying at rest (`lieAtRest`),
/// goes on as that body: in its mode — its first drive takes it on from there, not from the
/// animation —, fallen as it was, its reflexes in their phase with their clocks and what each runs
/// on over its steps — the fall's landing, the head's guard, a wall gone over, an edge held back
/// at, the windmill, the twist —, every bit they tell kept: nothing told is told again. What stands
/// on its old parts by rank — its stance and step, a shot and its kneel — starts anew on its new
/// ones: a kneel's bit dropped, it falls on. Set on its ground (`RAGDOLL_GROUNDED`, a get-up's), it
/// goes on at the lift its ground set the old one's pose at, coming down as fast: its new bodies,
/// made where its page drew the old ones, stand raised by it, and its first drive takes the
/// animation's pose under them by it (`takeFromBodies`) — taken at their height, that lift would
/// be counted twice while its targets reach the page's. Its first drive not set on its ground, it
/// lets both go (`drive`).
void goOn(Rig &rig, const Left &was) {
  Reflexes &r = rig.reflexes;
  const Reflexes &o = was.reflexes;
  rig.mode = was.mode;
  rig.status = was.status & RAGDOLL_STATUS_FALLEN;
  rig.lift = was.lift, rig.sinking = was.sinking;
  // Lying, it writhes about the pose its new bodies are made in.
  if (o.phase == Phase::Lying) {
    measureParts(rig);
    beginLying(rig);
  }
  r.phase = o.phase;
  r.bits = o.bits & ~uint32_t(RAGDOLL_STATUS_KNEELING);
  r.time = o.time, r.clock = o.clock, r.steady = o.steady, r.unsupported = o.unsupported;
  r.slow = o.slow, r.lastSpeed = o.lastSpeed, r.still = o.still, r.stirred = o.stirred, r.unbraced = o.unbraced;
  r.restHeight = o.restHeight;
  r.headHit = o.headHit, r.guard = o.guard, r.hitFrom = o.hitFrom;
  // The ground its soles and its hands were found on in this fall, and whether anything else of it
  // is down since.
  std::copy(std::begin(o.footing), std::end(o.footing), r.footing);
  r.footed = o.footed, r.landed = o.landed;
  // A landing's crouch it was rising from goes on (`AFOOT_RISEN`): its legs plant anew.
  r.landing = o.landing;
  r.afoot = o.afoot & AFOOT_RISEN;
  r.edged = o.edged, r.edge = o.edge, r.edgeOut = o.edgeOut, r.backed = o.backed, r.circle = o.circle;
  r.wallTime = o.wallTime, r.wallTop = o.wallTop, r.wallWay = o.wallWay, r.wallSpeed = o.wallSpeed, r.wallMoment = o.wallMoment;
  r.wallOn = o.wallOn;
  r.windmillAngle = o.windmillAngle, r.windmillWay = o.windmillWay, r.windmillRate = o.windmillRate, r.windmillLag = o.windmillLag;
  r.circling = o.circling, r.circled = o.circled, r.windmillAxis = o.windmillAxis, r.windmillLegs = o.windmillLegs;
  r.twistWay = o.twistWay, r.twistTime = o.twistTime;
}

/// Makes the ragdoll of the RAGDOLL at `w`, its parts in the page's body slots; false on a bad
/// command (`world().error` set).
bool make(const uint32_t *w) {
  World &world = trillion::world();
  uint32_t index = w[1] & INDEX_MASK, count = w[2];
  if (count == 0 || !filterOf(w[3]).defined) return (world.error = BAD_COMMAND, false);
  for (uint32_t i = 0; i < count; ++i) {
    uint32_t slot = w[RAGDOLL_WORDS + i * RAGDOLL_PART_WORDS] & INDEX_MASK;
    if (slot >= world.slots.size() || world.slots[slot].used || world.slots[slot].refused) return (world.error = BAD_COMMAND, false);
  }
  if (index >= rigs.size()) rigs.resize(index + 1);
  Rig &rig = rigs[index];
  // The page takes a ragdoll out (its parts' REMOVE) before its id is given again.
  if (rig.ragdoll) return (world.error = BAD_COMMAND, false);
  if (!settle(rig, w)) return (rig = Rig{}, world.error = BAD_COMMAND, false);
  // Made again from a ragdoll these commands let go of, its parts move on as its bodies moved.
  const Left *was = moveOn(rig, w);
  rig.ragdoll = rig.settings->CreateRagdoll(CollisionGroup::GroupID(index), 0, world.system);
  if (!rig.ragdoll) return (rig = Rig{}, world.error = BODY_LIMIT, false);
  rig.id = w[1];
  std::copy(TUNE_DEFAULT, TUNE_DEFAULT + TUNE_COUNT, rig.tuned);
  for (uint32_t i = 1; i < count; ++i)
    rig.parts[i].constraint = static_cast<SwingTwistConstraint *>(rig.ragdoll->GetConstraint(rig.settings->GetConstraintIndexForBodyIndex(int(i))));
  solverOn(rig);
  BodyInterface &bodies = world.system->GetBodyInterfaceNoLock();
  for (uint32_t i = 0; i < count; ++i) {
    uint32_t engine = w[RAGDOLL_WORDS + i * RAGDOLL_PART_WORDS];
    BodyID id = rig.ragdoll->GetBodyID(int(i));
    bodies.SetUserData(id, engine);
    world.engineOf[id.GetIndex()] = engine;
    Slot &slot = world.slots[engine & INDEX_MASK];
    slot = {};
    slot.id = id;
    slot.engine = engine;
    slot.used = slot.part = true;
    slot.rig = index;
    rig.parts[i].slot = engine & INDEX_MASK;
  }
  rig.ragdoll->AddToPhysicsSystem(EActivation::DontActivate, false);
  // Made again where it lay at rest, it lies on: the status it had, the one of the ragdoll it goes
  // on from at its last step — but a sleep the level of detail put it in, which is no rest —, else
  // RAGDOLL's last head word. Else, made again from one, it goes on as that body.
  uint32_t paused = was && was->mode == RAGDOLL_ASLEEP ? RAGDOLL_STATUS_ASLEEP : 0;
  lieAtRest(rig, was ? was->status & ~paused : w[4]);
  if (!was) return true;
  if (!rig.lies) goOn(rig, *was);
  // Its wounds and its wear go on, on their own clock (`bullet`), lying at rest or not: made again,
  // it is hurt as it was.
  Shot &shot = rig.reflexes.shot;
  const Shot &hurt = was->reflexes.shot;
  shot.wounded = hurt.wounded, shot.worn = hurt.worn, shot.woundTime = hurt.woundTime;
  return true;
}

/// Puts each part's target of `rig` on the page's at once — where it stands at this step and stood
/// at the step before —: carried there by no step, it moves at no speed.
void putTargets(Rig &rig) {
  for (RagdollPartState &part : rig.parts) {
    part.at = part.before = part.to;
    part.atTurn = part.beforeTurn = part.toTurn;
  }
}

/// Puts every part of `rig` on its target at once, still: the page carried its model — set on its
/// ground, raised as one out of what its pose is put into, read where it is put (`groundNeed`) —,
/// or the animation takes the ragdoll back, from the simulation or from its ground (`drive`).
void placeAll(Rig &rig) {
  putTargets(rig);
  if (rig.grounded) rig.lift = groundNeed(rig, true), rig.sinking = 0;
  const Vec3 raised = upward() * rig.lift;
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    const RagdollPartState &part = rig.parts[i];
    // A part torn off is a body of its own: it lies where it went.
    if (part.torn) continue;
    BodyID id = rig.ragdoll->GetBodyID(int(i));
    bodies.SetPositionAndRotation(id, RVec3(part.at + raised), part.atTurn, EActivation::DontActivate);
    bodies.SetLinearAndAngularVelocity(id, Vec3::sZero(), Vec3::sZero());
  }
  rig.left = 0;
  // On its targets it has not fallen: its reflexes start standing, not from the fall it was in.
  rig.status &= ~uint32_t(RAGDOLL_STATUS_FALLEN);
  resetReflexes(rig);
}

/// Takes `rig` into its animation set on its ground (`RAGDOLL_GROUNDED`, a get-up's) — from the
/// simulation, from the plain animation, or made again where its bodies stood (`goOn` keeps its
/// mode) —: its parts' targets of this step stand where its bodies do, under the lift they stand
/// raised by, and the steps carry them from there onto the page's (`stepTargets`), each step set
/// on its ground (`groundPose`). Taken from the simulation or the plain animation, that lift is
/// none — no lift nor fall of an earlier grounding kept (`drive`) —: the pose starts at the
/// animation's own height, its first step put up by what its ground asks; made again, it is the
/// one the old body stood raised by (`goOn`): its targets taken at its bodies' height, the steps
/// would carry them down onto the page's while the lift kept raised them still. Kinematic, a body
/// moves what it touches at its own speed: put on a target half a metre off in a step, it would
/// throw what lies on it or against it; stepped from a target it does not stand on, a frame of two
/// steps would carry it half way there and back. The page sets those targets on the pose its get-up
/// blends, from where the body lay into its clip (`ragdollGetUp.ts`). A part torn off is a body of
/// its own.
void takeFromBodies(Rig &rig) {
  const BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  const Vec3 raised = upward() * rig.lift;
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    RagdollPartState &part = rig.parts[i];
    if (part.torn) continue;
    RVec3 at;
    bodies.GetPositionAndRotation(rig.ragdoll->GetBodyID(int(i)), at, part.atTurn);
    part.at = part.before = Vec3(at) - raised;
    part.beforeTurn = part.atTurn;
  }
}

/// Takes the RAGDOLL_DRIVE at `w`: the mode — animated, set on its ground or not
/// (`RAGDOLL_GROUNDED`) — and each part's asks; false when its part count is not the ragdoll's.
/// Set on their ground from now on — from the simulation, the plain animation, or made again where
/// its bodies stood in the mode it was in (`goOn`) —, the parts go on from where they stand
/// (`takeFromBodies`); taken back by the plain animation — from the simulation or from their
/// ground, their lift let go of —, they are put on its pose at once, still, never driven down at
/// speed (`placeAll`).
bool drive(Rig &rig, const uint32_t *w) {
  if (w[3] != rig.parts.size()) return false;
  // Made again where it lay at rest (`lieAtRest`), it was a ragdoll asleep: its first drive wakes
  // none of its bodies and starts no phase of its reflexes anew.
  bool lay = rig.lies;
  rig.lies = false;
  uint32_t was = lay ? RAGDOLL_LIMP : rig.mode;
  bool wasGrounded = rig.grounded;
  rig.mode = w[2] & ~RAGDOLL_GROUNDED;
  rig.grounded = rig.mode == RAGDOLL_ANIMATED && (w[2] & RAGDOLL_GROUNDED) != 0;
  // Not set on its ground, its parts stand at the animation's own height: no lift nor fall kept.
  if (!rig.grounded) rig.lift = rig.sinking = 0;
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    const uint32_t *p = w + RAGDOLL_DRIVE_WORDS + i * RAGDOLL_DRIVE_PART_WORDS;
    RagdollPartState &part = rig.parts[i];
    part.askMuscle = std::max(f32(p), 0.0f);
    part.askHold = Clamp(f32(p + 1), 0.0f, 1.0f);
    part.muscle = part.loose ? 0.0f : part.askMuscle;
    part.hold = part.loose ? 0.0f : part.askHold;
    bool kinematic = f32(p + 2) != 0;
    // A part the animation took, or gave back, starts its pose anew from where it stands.
    if (!rig.poses.empty() && (was == RAGDOLL_ANIMATED || part.kinematic) != (rig.mode == RAGDOLL_ANIMATED || kinematic))
      restartJointPose(rig, i);
    part.kinematic = kinematic;
  }
  setReflexes(rig, w, was);
  setDamping(rig, w + RAGDOLL_DAMPING);
  rig.redrive = rig.fresh = true;
  // A part the animation takes is moved onto its target over a step, then stopped there.
  if (!lay) rig.moving = std::max(rig.moving, 2u);
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  const Array<BodyID> &ids = rig.ragdoll->GetBodyIDs();
  // What it grips is paused with it, and taken up again as it wakes.
  pauseGrips(rig, rig.mode == RAGDOLL_ASLEEP);
  pauseTies(rig, rig.mode == RAGDOLL_ASLEEP);
  // Let go by the animation, its parts are simulated from this command on, each at the speed its
  // animation goes on moving it at (`freeParts`): what pushes or hits them in the same commands — a
  // drop's run, a hit — moves them.
  if (rig.mode == RAGDOLL_ACTIVE || rig.mode == RAGDOLL_LIMP) freeParts(rig, false);
  bool wakes = !lay && (was == RAGDOLL_ASLEEP || rig.mode != RAGDOLL_ANIMATED);
  if (rig.mode == RAGDOLL_ASLEEP) bodies.DeactivateBodies(ids.data(), int(ids.size()));
  else if (wakes) bodies.ActivateBodies(ids.data(), int(ids.size()));
  // Set on its ground, or given back to the plain animation, from this drive on (above).
  bool plain = rig.mode == RAGDOLL_ANIMATED && !rig.grounded, wasPlain = was == RAGDOLL_ANIMATED && !wasGrounded;
  if (rig.grounded && !wasGrounded) takeFromBodies(rig);
  else if (plain && !wasPlain) placeAll(rig);
  if (rig.mode == RAGDOLL_ANIMATED) rig.status = 0;
  return true;
}

/// Where `rig`'s root body stands now, its frame's origin: its target while it has none.
Vec3 rootNow(const Rig &rig) {
  BodyLockRead lock(world().system->GetBodyLockInterfaceNoLock(), rig.ragdoll->GetBodyID(0));
  return lock.Succeeded() ? Vec3(lock.GetBody().GetPosition()) : rig.parts[0].at;
}

/// Takes the RAGDOLL_POSE at `w`: the targets the steps reach next, and the ground their clip was
/// made on (`Rig::plane`), read from now on — one that is no number of metres, none. A root
/// carried past its `body.teleport` — the page moved its model — puts every target there at once
/// (`putTargets`): carried there over steps, the way from where the model stood would be a speed
/// its holds follow. Its bodies far from there too, every part is put on its target at once rather
/// than its drive flinging it across. A model set down where its bodies lie carries none of them,
/// however far it moved: a get-up sets its model on the body it rises from (`ragdollGetUp.ts`) — a
/// metre or more from where it stood for a body felled forward —, whose bodies go on from where
/// they lie, set on their ground from there (`groundPose`); an active body a page sets its model on
/// is held where it lies, its holds following no way from where the model stood.
bool pose(Rig &rig, const uint32_t *w) {
  if (w[2] != rig.parts.size()) return false;
  const uint32_t *first = w + RAGDOLL_POSE_WORDS;
  const float teleport = rig.tuned[TUNE_BODY_TELEPORT];
  bool moved = (vec3(first) - rig.parts[0].at).Length() > teleport;
  bool carried = moved && (vec3(first) - rootNow(rig)).Length() > teleport;
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    const uint32_t *p = first + i * PART_POSE_WORDS;
    rig.parts[i].to = vec3(p);
    rig.parts[i].toTurn = quat(p + 3);
  }
  // Its parts posed (`ragdollJointPose.cpp`): their targets turned on the page's.
  if (!rig.poses.empty()) takeJointPoseTargets(rig);
  rig.left = std::max(w[3], 1u);
  const float plane = f32(w + 4);
  rig.plane = std::isfinite(plane) ? plane : NO_PLANE;
  // A limp ragdoll keeps where it lies: its targets only say where the animation would hold it.
  if (carried && rig.mode != RAGDOLL_LIMP && rig.mode != RAGDOLL_ASLEEP) {
    // Its hands let go of what they gripped, and its acts of what they tie it by — a belt's straps, a
    // pull's ropes (`dropTies`) —, whose joints would pull it back or drag what they held after it;
    // its hands reach for it again from where it is put — their grabs are kept —, and a belt or a
    // pull still asked ties again there (`ragdollActs.h`).
    openGrips(rig, RAGDOLL_HAND_LEFT | RAGDOLL_HAND_RIGHT);
    dropTies(rig.reflexes.acts);
    if (rig.reflexes.targets.grabs) rig.reflexes.targets.settled = false;
    placeAll(rig);
    rig.fresh = true;
  } else if (moved) putTargets(rig);
  return true;
}

/// Whether every body of `rig` sleeps now: one a command or a contact woke since the last step
/// does not.
bool sleeps(const Rig &rig) {
  const BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (const BodyID &id : rig.ragdoll->GetBodyIDs())
    if (bodies.IsActive(id)) return false;
  return true;
}

/// Whether every part of `rig` sleeps; whether it fell (`Rig::stand`), up being against gravity;
/// then its reflexes' bits and its hands' (`handStatus`).
void measureStatus(Rig &rig) {
  bool asleep = sleeps(rig);
  Vec3 up = upward();
  BodyLockRead root(world().system->GetBodyLockInterfaceNoLock(), rig.ragdoll->GetBodyID(0));
  float drop = root.Succeeded() ? (rig.parts[0].to - Vec3(root.GetBody().GetPosition())).Dot(up) : 0.0f;
  bool fallen = rig.status & RAGDOLL_STATUS_FALLEN;
  // Fallen past `fall.fallen` of its standing height, up again within `fall.risen` of it; dropped to
  // its knees (`ragdollShot.cpp`) it has not fallen yet. Lying, its fall landed it — on the ground,
  // or still across what bears it off its feet, a wall, a rail, however high —: it has fallen.
  // On its own feet — its balance held at this step — it has not fallen, however far under its
  // animation it stands: down a kerb, landed from a drop; nor riding on its legs what gives under
  // them (`act('bounce')`, `Bounce::held`): a bed's travel takes its root far under its model.
  const Reflexes &r = rig.reflexes;
  bool kneels = rig.controller && r.shot.kneel >= 0, stands = rig.controller && (r.balanced || r.acts.media.bounce.held);
  bool lies = rig.controller && (r.phase == Phase::Lying || r.phase == Phase::Rested);
  if (lies || (drop > rig.tuned[TUNE_FALL_FALLEN] * rig.stand && !kneels && !stands)) fallen = true;
  else if (drop < rig.tuned[TUNE_FALL_RISEN] * rig.stand || stands) fallen = false;
  // Lying still, put to sleep by this step: at rest in it, told with its sleep. A rig the level of
  // detail paused keeps its phase.
  if (asleep && rig.controller && rig.mode != RAGDOLL_ASLEEP) restAsleep(rig);
  // With nothing to stand on, it is passive (`ragdollReflexes.h` law 13).
  uint32_t bits = rig.reflexes.bits | handStatus(rig) | actStatus(rig) | (rig.broken ? RAGDOLL_STATUS_BROKEN : 0) | rig.passive;
  if (rig.torn) bits |= RAGDOLL_STATUS_TORN;
  // Carried, what carries it bears it (`ragdollActs.h` law 15); seated, its seat (law 17): it has
  // not fallen.
  if (bits & (RAGDOLL_STATUS_CARRIED | RAGDOLL_STATUS_SEATED)) fallen = false;
  rig.status = (asleep ? RAGDOLL_STATUS_ASLEEP : 0) | (fallen ? RAGDOLL_STATUS_FALLEN : 0) | bits;
}

/// Whether the pose follower has nothing to drive in `rig`: animated and standing still — but one
/// set on its ground whose ground may have changed since it was read (`groundHolds`), read again
/// (`groundPose`): taken from under it, it comes down onto what is left; come under it, it rises on
/// it —, or limp — its kinematic parts rest and a plain ragdoll needs no drive —; active, its
/// targets still and every body asleep — its motors hold what they were last set to and no hold
/// moves a sleeping body: nothing to drive until one wakes. Still on a ground that holds, raised or
/// not, nothing is read: a clip held still in its get-up costs no cast.
bool idle(const Rig &rig) {
  if (rig.mode == RAGDOLL_ANIMATED) return !rig.moving && groundHolds(rig);
  return rig.mode == RAGDOLL_LIMP || (!rig.moving && sleeps(rig));
}

/// Writes `rig`'s record; a part gone non-finite writes nothing and takes the ragdoll out after the
/// step (`World::diverged`).
void writeRig(Rig &rig) {
  size_t at = state.size();
  state.push_back(rig.id);
  state.push_back(uint32_t(rig.parts.size()));
  state.push_back(rig.status);
  // The parts whose joint is broken, then those torn off (`ragdollTear.cpp`), a bit a part by its
  // rank: its first 32 — none read while `any` counts none.
  auto mask = [&](bool RagdollPartState::*flag, uint32_t any) {
    uint32_t bits = 0;
    for (size_t i = 0; any && i < rig.parts.size() && i < 32; ++i) bits |= uint32_t(rig.parts[i].*flag) << i;
    return bits;
  };
  state.push_back(mask(&RagdollPartState::broken, rig.broken));
  state.push_back(mask(&RagdollPartState::torn, rig.torn));
  const BodyLockInterfaceNoLock &locks = world().system->GetBodyLockInterfaceNoLock();
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    BodyLockRead lock(locks, rig.ragdoll->GetBodyID(int(i)));
    RVec3 p = lock.GetBody().GetPosition();
    Quat q = lock.GetBody().GetRotation();
    for (float value : {float(p.GetX()), float(p.GetY()), float(p.GetZ()), q.GetX(), q.GetY(), q.GetZ(), q.GetW()}) {
      if (std::isfinite(value)) {
        putF32(&state.emplace_back(), value);
        continue;
      }
      state.resize(at);
      for (const RagdollPartState &part : rig.parts) world().diverged.push_back(world().slots[part.slot].engine);
      return;
    }
  }
}

}  // namespace

float capsuleRadius(const uint32_t *c) { return std::max(f32(c), 1e-3f); }

Rig *rigAt(uint32_t index) { return index < rigs.size() && rigs[index].ragdoll ? &rigs[index] : nullptr; }

bool ragdollPaused(uint32_t index) {
  const Rig *rig = rigOfSlot(index);
  return rig && rig->mode == RAGDOLL_ASLEEP;
}

float ragdollFleshDensity(uint32_t index) {
  const Rig *rig = rigOfSlot(index);
  return rig ? rig->parts[size_t(rankOfSlot(*rig, index))].density : 0.0f;
}

std::vector<Rig> &allRigs() { return rigs; }

namespace {

/// The words of the ragdoll command at `w`, other than RAGDOLL.
uint32_t wordsOf(const uint32_t *w) {
  switch (w[0]) {
    case RAGDOLL_DRIVE: return RAGDOLL_DRIVE_WORDS + w[3] * RAGDOLL_DRIVE_PART_WORDS;
    case RAGDOLL_POSE: return RAGDOLL_POSE_WORDS + w[2] * PART_POSE_WORDS;
    case RAGDOLL_TARGET: return RAGDOLL_TARGET_WORDS;
    case RAGDOLL_WEAPON: return RAGDOLL_WEAPON_WORDS;
    case RAGDOLL_SHOT: return RAGDOLL_SHOT_WORDS;
    case RAGDOLL_LIMITS: return RAGDOLL_LIMITS_WORDS + w[2] * RAGDOLL_LIMITS_PART_WORDS;
    case RAGDOLL_ACT: return RAGDOLL_ACT_WORDS;
    case RAGDOLL_JOINT_POSE: return RAGDOLL_JOINT_POSE_WORDS;
    case RAGDOLL_COLLISION: return RAGDOLL_COLLISION_WORDS + w[2];
    default: return RAGDOLL_TUNE_WORDS + w[2];
  }
}

/// Takes the RAGDOLL_TUNE at `w`: every tuning value at once; false when it holds another count.
/// One that changes a value wakes the body: at rest — an arm held at its aim —, it takes its new
/// tuning in this very step, where it kept its pose until something else woke it. The tuning a
/// ragdoll is made with wakes none: made again where it lay, it lies on asleep (`Rig::fresh`).
/// Its broken joints take the `fracture` it now holds (`tuneBreaks`), its fall's reflexes the
/// `fall.reactions` and `roll.skill` (`readFall`), and its joints the friction and the solve it
/// holds (`muscle.friction`, `frictionOn`; `muscle.velocitySteps`, `positionSteps`, `solverOn`).
bool tune(Rig &rig, const uint32_t *w) {
  if (w[2] != TUNE_COUNT) return false;
  bool changed = false;
  float friction = rig.tuned[TUNE_MUSCLE_FRICTION];
  float speeds = rig.tuned[TUNE_MUSCLE_VELOCITY_STEPS], places = rig.tuned[TUNE_MUSCLE_POSITION_STEPS];
  for (uint32_t k = 0; k < TUNE_COUNT; ++k) {
    float value = f32(w + RAGDOLL_TUNE_WORDS + k);
    if (!std::isfinite(value) || value == rig.tuned[k]) continue;
    rig.tuned[k] = value;
    changed = true;
  }
  if (changed && !rig.fresh) rouseRig(rig);
  if (changed) {
    tuneBreaks(rig);
    readFall(rig);
  }
  if (rig.tuned[TUNE_MUSCLE_FRICTION] != friction) frictionOn(rig);
  if (rig.tuned[TUNE_MUSCLE_VELOCITY_STEPS] != speeds || rig.tuned[TUNE_MUSCLE_POSITION_STEPS] != places) solverOn(rig);
  return true;
}

/// Takes the RAGDOLL_LIMITS at `w`: each joint's limits and soft limit set in place on its live
/// constraint (`readLimits`), its frames and its cone's middle kept; false when its part count is
/// not the ragdoll's. No body is woken: a joint past a narrower limit comes back within it as Jolt
/// next solves it, at once for a body that moves.
bool limit(Rig &rig, const uint32_t *w) {
  if (w[2] != rig.parts.size()) return false;
  rig.soft = false;
  for (size_t i = 1; i < rig.parts.size(); ++i) {
    const uint32_t *l = w + RAGDOLL_LIMITS_WORDS + i * RAGDOLL_LIMITS_PART_WORDS;
    RagdollPartState &part = rig.parts[i];
    float was[] = {part.aboutNormal, part.aboutPlane, part.twistMin, part.twistMax};
    // Its four limits, then its soft limit; a joint whose four limits stand as they were is left as
    // it is.
    if (readLimits(part, l, l + 4)) rig.soft = true;
    bool same = was[0] == part.aboutNormal && was[1] == part.aboutPlane;
    if (same && was[2] == part.twistMin && was[3] == part.twistMax) continue;
    setLimits(part, part.broken ? rig.tuned[TUNE_FRACTURE_GIVE] : 0.0f);
    // Its pose, and a foot laid on a slope, are held within its limits as they now stand, and an
    // elbow's fold and a knee's stop are read from them (`mapFold`, `mapKnee`).
    if (!rig.poses.empty()) limitsOf(part, rig.poses[i].limits);
    if (part.leg >= 0 && int(i) == rig.reflexes.legs[part.leg].foot) limitsOf(part, rig.footLimits[part.leg]);
    if (part.leg >= 0 && int(i) == rig.reflexes.legs[part.leg].calf) mapKnee(rig, part.leg);
    for (Arm &arm : rig.reflexes.arms)
      if (int(i) == arm.lower) mapFold(rig, arm);
  }
  return true;
}

/// The group filter that keeps every one of `count` parts of a ragdoll apart from every other.
Ref<GroupFilter> allApart(uint32_t count) {
  Ref<GroupFilterTable> table = new GroupFilterTable(count);
  for (uint32_t a = 0; a < count; ++a)
    for (uint32_t b = a + 1; b < count; ++b) table->DisableCollision(a, b);
  return table.GetPtr();
}

/// Takes the RAGDOLL_COLLISION at `w`: each part's filter set in place where it changed — and in
/// its settings, which the casts read what the ragdoll collides with by (`castScene`) —, its parts
/// kept apart as made or all of them (`self`), the channels whose bodies' blows it answers
/// (`Rig::struckBy`) and whether it writes them (`struck`, `Rig::tellsBlows`); false when its part
/// count is not the ragdoll's or a filter is not defined. A
/// part whose collision changed wakes, and every body about it: what lay on it falls through it, what
/// passes through it now meets it — at the next step.
bool collide(Rig &rig, const uint32_t *w) {
  uint32_t count = uint32_t(rig.parts.size());
  if (w[2] != count) return false;
  const uint32_t *filters = w + RAGDOLL_COLLISION_WORDS;
  for (uint32_t i = 0; i < count; ++i)
    if (!filterOf(filters[i]).defined) return false;
  rig.struckBy = uint64_t(w[4]) | uint64_t(w[5]) << 32;
  rig.tellsBlows = (w[3] & RAGDOLL_COLLISION_STRUCK) != 0;
  bool apart = (w[3] & RAGDOLL_COLLISION_SELF) == 0;
  // All apart but what is torn off it (`meetTorn`): a free body of its own.
  if (apart && !rig.apart) {
    rig.apart = allApart(count);
    meetTorn(rig);
  }
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  AABox about;
  for (uint32_t i = 0; i < count; ++i) {
    RagdollSettings::Part &part = rig.settings->mParts[i];
    BodyID id = rig.ragdoll->GetBodyID(int(i));
    CollisionGroup group = bodies.GetCollisionGroup(id);
    const GroupFilter *meets = apart ? rig.apart.GetPtr() : part.mCollisionGroup.GetGroupFilter();
    ObjectLayer layer = ObjectLayer(filters[i]);
    if (layer == part.mObjectLayer && group.GetGroupFilter() == meets) continue;
    part.mObjectLayer = layer;
    bodies.SetObjectLayer(id, layer);
    group.SetGroupFilter(meets);
    bodies.SetCollisionGroup(id, group);
    about.Encapsulate(bodies.GetTransformedShape(id).GetWorldSpaceBounds());
  }
  if (about.IsValid()) wakeAbout(about);
  return true;
}

/// Runs the command at `w` on the ragdoll it names; false on a bad one.
bool run(Rig &rig, const uint32_t *w) {
  switch (w[0]) {
    case RAGDOLL_DRIVE: return drive(rig, w);
    case RAGDOLL_POSE: return pose(rig, w);
    case RAGDOLL_TARGET: return (setTarget(rig, w), true);
    case RAGDOLL_WEAPON: return (setWeapon(rig, w), true);
    case RAGDOLL_SHOT: return (takeShot(rig, w), true);
    case RAGDOLL_LIMITS: return limit(rig, w);
    case RAGDOLL_ACT: return setAct(rig, w);
    case RAGDOLL_JOINT_POSE: return setJointPose(rig, w);
    case RAGDOLL_COLLISION: return collide(rig, w);
    default: return tune(rig, w);
  }
}

}  // namespace

bool ragdollCommand(const uint32_t *w, uint32_t &words) {
  if (w[0] == RAGDOLL) {
    words = RAGDOLL_WORDS + w[2] * RAGDOLL_PART_WORDS;
    return make(w);
  }
  words = wordsOf(w);
  Rig *rig = rigAt(w[1] & INDEX_MASK);
  // A ragdoll taken out since the page wrote this (a part removed or diverged): nothing to drive.
  if (!rig || rig->id != w[1]) return true;
  if (run(*rig, w)) return true;
  return (world().error = BAD_COMMAND, false);
}

void dropRagdollOf(uint32_t index) {
  World &w = world();
  Rig *rig = rigAt(w.slots[index].rig);
  if (!rig) return;
  // What its bodies and reflexes were, for a ragdoll the same commands make again from it.
  leave(*rig);
  releaseGrips(*rig, RAGDOLL_HAND_LEFT | RAGDOLL_HAND_RIGHT);
  dropActs(*rig);
  // It holds and carries nothing more, and no other ragdoll grips, aims with or carries its parts:
  // a grip left on one would keep a body freed with the ragdoll.
  for (Weapon &weapon : rig->reflexes.targets.weapons) {
    countHeld(weapon.body, false);
    weapon = Weapon{};
  }
  rig->carried.clear();
  for (const BodyID &id : rig->ragdoll->GetBodyIDs()) forgetBody(id);
  rig->ragdoll->RemoveFromPhysicsSystem(false);
  // Each part's pairs left and its joints and vehicles taken out; the slots but `index` wait for
  // the page's own REMOVE, as a refused body's.
  for (const RagdollPartState &part : rig->parts) {
    Slot &slot = w.slots[part.slot];
    leaveAll(slot.engine);
    dropJoints(part.slot);
    dropVehicles(part.slot);
    slot = Slot{};
    slot.refused = part.slot != index;
  }
  *rig = Rig{};
}

void driveRagdolls(float dt) {
  if (dt <= 0) return;
  // A friction the page changed: what the planted soles on those bodies grip by is read anew
  // (`Leg::grip`).
  if (std::vector<BodyID> &changed = world().frictionChanged; !changed.empty()) {
    for (Rig &rig : rigs)
      if (rig.ragdoll) regrip(rig, &changed);
    changed.clear();
  }
  for (Rig &rig : rigs) {
    if (!rig.ragdoll || rig.mode == RAGDOLL_ASLEEP) continue;
    // A pose asked turns on toward it (`ragdollJointPose.cpp`), its targets with it.
    if (rig.posing) easeJointPoses(rig, dt);
    stepTargets(rig);
    // Simulated and awake, its joints were solved at the last step: what they held is read — its
    // bones' strain, its flesh's pull —, and its soft limits and its tumble's damping apply,
    // whatever drives it.
    bool solved = rig.mode != RAGDOLL_ANIMATED && !(rig.status & RAGDOLL_STATUS_ASLEEP);
    if (solved) strainJoints(rig, dt);
    rig.measured = false;
    // Its reflexes at rest, asleep and asked nothing new — with none, the pose follower idle and
    // asked nothing new —: what they would drive stands still.
    bool still = rig.controller ? reflexesAtRest(rig) : !rig.redrive && idle(rig);
    if (!still) {
      (rig.controller ? rig.controller : followPose)(rig, dt);
      applyDrive(rig, dt);
    }
    if (solved && hasPassive(rig)) applyPassive(rig, dt);
  }
}

void writeRagdolls() {
  state.clear();
  for (Rig &rig : rigs) {
    // The animation draws an animated ragdoll — but one set on its ground, whose bodies are its pose
    // raised onto it (`groundPose`), drawn from them, and a part torn off its own body still
    // (`ragdollTear.cpp`), told torn: written where they stand.
    if (!rig.ragdoll || (rig.mode == RAGDOLL_ANIMATED && !rig.torn && !rig.grounded)) continue;
    // What lasts for its rig's life — a part torn off, a joint broken — told as the page keeps it.
    if (rig.mode == RAGDOLL_ANIMATED)
      rig.status = (rig.torn ? RAGDOLL_STATUS_TORN : 0) | (rig.broken ? RAGDOLL_STATUS_BROKEN : 0) | (sleeps(rig) ? RAGDOLL_STATUS_ASLEEP : 0);
    else measureStatus(rig);
    bool asleep = rig.status & RAGDOLL_STATUS_ASLEEP;
    if (asleep && !rig.fresh && rig.restWrites >= REST_WRITES) continue;
    rig.restWrites = asleep ? rig.restWrites + 1 : 0;
    rig.fresh = false;
    writeRig(rig);
  }
}

}  // namespace trillion

extern "C" {

/// The ragdolls' state after the last step (`ragdollLayout.ts`): its words, then their count.
const uint32_t *jolt_ragdolls() { return trillion::state.data(); }
uint32_t jolt_ragdoll_words() { return uint32_t(trillion::state.size()); }

}  // extern "C"
