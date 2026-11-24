// What the page asks a ragdoll's head and hands to reach (`ragdollReflexes.h`, control law 10):
// RAGDOLL_TARGET and RAGDOLL_WEAPON taken, the head and the arms posed for them each step, and the
// bodies a ragdoll holds, grips or carries forgotten when they leave the world.
#include "joints.h"
#include "ragdoll.h"
#include "ragdollArms.h"
#include "ragdollShared.h"
#include "words.h"

#include <Jolt/Physics/Body/BodyInterface.h>
#include <Jolt/Physics/Body/BodyLock.h>

using namespace JPH;

namespace trillion {

bool ragdollsHold = false;

namespace {

/// Whether a ragdoll may grab, hold or carry a body: while none does, a body leaves the world with
/// no ragdoll to tell. Read anew as a body leaves or a grab is let go of (`noteHeld`).
bool watching = false;

/// Whether hand `s`, asked for `point` on `body` (in its frame), takes its place beside its other
/// hand's grab point: asked alone within `GRAB_APART` of it; asked with that hand at once (`both`),
/// while that hand keeps its grip there — its own side of the point, `theirs`, within `GRAB_NEAR` of
/// it (`setGrab`).
bool besideOther(const Rig &rig, int s, BodyID body, Vec3 point, Vec3 theirs, bool both) {
  const Targets &t = rig.reflexes.targets;
  int other = 1 - s;
  if (!(t.grabs & handBit(other)) || t.grabBody[other] != body) return false;
  if (both) return t.grip[other] && (t.grab[other] - theirs).Length() <= rig.tuned[TUNE_GRAB_NEAR];
  return (t.grab[other] - point).Length() < rig.tuned[TUNE_GRAB_APART];
}

/// Where hand `s` is asked to grab by the RAGDOLL_TARGET at `w`: the body — none for a point of the
/// world — and the point in its frame, given there (`RAGDOLL_HAND_LOCAL`, a body named) or taken
/// from the world's. Both hands asked at once (`both`) take one point side by side, `GRAB_APART`
/// apart across the body's `right`, each half of it to its own side; a hand asked beside its other
/// hand's grab (`besideOther`) takes its own side of it, `GRAB_APART` away. False when there is
/// nothing to reach: the body gone since the page wrote the grab, or a part of the hand's own arm,
/// which it cannot close on.
bool grabOf(const Rig &rig, int s, const uint32_t *w, Vec3 right, bool both, BodyID &body, Vec3 &point) {
  const Targets &t = rig.reflexes.targets;
  const Arm &arm = rig.reflexes.arms[s];
  float apart = rig.tuned[TUNE_GRAB_APART];
  Vec3 side = right * (both ? signOf(s) * 0.5f * apart : 0.0f);
  point = vec3(w + 5);
  if (!bodyOf(w[4], body)) return false;
  bool local = !body.IsInvalid() && (w[3] & RAGDOLL_HAND_LOCAL) != 0;
  for (int i : {arm.upper, arm.lower, arm.hand})
    if (i >= 0 && body == rig.ragdoll->GetBodyID(i)) return false;
  RMat44 into = RMat44::sIdentity();
  if (!body.IsInvalid()) {
    BodyLockRead lock(world().system->GetBodyLockInterfaceNoLock(), body);
    if (!lock.Succeeded()) return false;
    into = lock.GetBody().GetWorldTransform().Inversed();
  }
  point = local ? point + into.Multiply3x3(side) : Vec3(into * (point + side));
  if (besideOther(rig, s, body, point, point - into.Multiply3x3(side) * 2, both))
    point = t.grab[1 - s] + into.Multiply3x3(right) * (signOf(s) * apart);
  return true;
}

/// Takes hand `s`'s grab of the RAGDOLL_TARGET at `w` (`grabOf`), its strength and its pull: a new
/// point with an open hand — but for a hand gripping the body asked, the point within `GRAB_NEAR`
/// of its grip, which keeps its grip: a page names each frame where a moving body carries the point
/// it holds. A hand grabs nothing of its own: a joint holds two bodies.
void setGrab(Rig &rig, int s, const uint32_t *w, Vec3 right, bool both) {
  Targets &t = rig.reflexes.targets;
  BodyID body;
  Vec3 point;
  bool reaches = grabOf(rig, s, w, right, both, body, point);
  float near = rig.tuned[TUNE_GRAB_NEAR];
  bool keeps = reaches && t.grip[s] && t.grabBody[s] == body && (t.grab[s] - point).Length() <= near;
  if (!keeps) releaseGrips(rig, handBit(s));
  if (!reaches) return;
  t.grabStrength[s] = std::max(f32(w + 8), 0.0f);
  t.pull[s] = Clamp(f32(w + 9), 0.0f, 1.0f);
  if (!keeps) grabAt(rig, s, body, point);
}

/// Whether hand `s`'s grab point stands still: the world's, or one of a body at rest — static, or
/// asleep.
bool pointStill(const Targets &t, int s) {
  return t.grabBody[s].IsInvalid() || !world().system->GetBodyInterfaceNoLock().IsActive(t.grabBody[s]);
}

}  // namespace

void grabAt(Rig &rig, int s, BodyID body, Vec3 point) {
  Targets &t = rig.reflexes.targets;
  t.grabs |= handBit(s);
  // A grab of its own, no act's that bears what it closes on (`takeHold`, `gripOnTouch`).
  t.carries = uint8_t(t.carries & ~handBit(s));
  t.grabBody[s] = body;
  t.grab[s] = point;
  t.far[s] = false;
  t.hover[s] = 0;
  t.beyond[s] = Vec3::sZero();
  if (!body.IsInvalid()) watching = true;
}

void noteHeld() {
  bool holds = false, names = false;
  for (const Rig &rig : allRigs()) {
    if (!rig.ragdoll) continue;
    const Targets &t = rig.reflexes.targets;
    for (int s = 0; s < 2; ++s) {
      holds = holds || !t.weapons[s].body.IsInvalid() || (t.grip[s] && !t.grip[s]->GetBody2()->GetID().IsInvalid());
      names = names || ((t.grabs & handBit(s)) && !t.grabBody[s].IsInvalid());
    }
    // A belt's straps and a pull's ropes hold to a body too (`tied`).
    names = names || !rig.carried.empty() || tied(rig.reflexes.acts);
  }
  ragdollsHold = holds;
  watching = holds || names;
}

void countHeld(BodyID body, bool on) {
  if (body.IsInvalid()) return;
  uint32_t &held = world().slots[slotIndexOf(body)].held;
  held = on ? held + 1 : held - (held > 0 ? 1 : 0);
  if (on) ragdollsHold = watching = true;
}

bool grabMoves(const Rig &rig) {
  const Targets &t = rig.reflexes.targets;
  for (int s = 0; s < 2; ++s)
    if ((t.grabs & handBit(s)) && !t.grip[s] && !pointStill(t, s)) return true;
  return false;
}

void wakeRig(Rig &rig) {
  chooseController(rig);
  rig.redrive = true;
  // No controller left, the pose follower drives it: its holds and its kinematic parts go back
  // from the reflexes' aims to the animation's targets, over a step, rather than hold the aims.
  bool letGo = !rig.controller && rig.aimed;
  if (letGo) rig.aimed = false;
  rig.moving = std::max(rig.moving, letGo ? 2u : 1u);
}

void rouseRig(Rig &rig) {
  if (rig.mode != RAGDOLL_ASLEEP && rig.mode != RAGDOLL_ANIMATED) {
    const Array<BodyID> &ids = rig.ragdoll->GetBodyIDs();
    world().system->GetBodyInterfaceNoLock().ActivateBodies(ids.data(), int(ids.size()));
  }
  wakeRig(rig);
}

void setTarget(Rig &rig, const uint32_t *w) {
  Reflexes &r = rig.reflexes;
  Targets &t = r.targets;
  // A side with no arm neither aims nor grabs, a body with no head looks at nothing: they would
  // never get there.
  uint32_t armed = (r.arms[0].lower >= 0 ? handBit(0) : 0u) | (r.arms[1].lower >= 0 ? handBit(1) : 0u);
  uint32_t hands = w[3] & armed;
  bool on = w[3] & RAGDOLL_HAND_ON;
  if (w[2] == RAGDOLL_TARGET_LOOK) {
    t.looks = on && r.head >= 0;
    t.look = vec3(w + 5);
  } else if (w[2] == RAGDOLL_TARGET_AIM) {
    // Each hand named takes the point, the other keeping its own; a hand that starts to aim sweeps
    // from where it points then (`aimArm`).
    for (int s = 0; s < 2; ++s) {
      if (!on || !(hands & handBit(s))) continue;
      if (!(t.aims & handBit(s))) t.aiming[s] = false;
      t.aim[s] = vec3(w + 5);
    }
    t.aims = on ? t.aims | hands : t.aims & ~hands;
  } else if (w[2] == RAGDOLL_TARGET_GRAB) {
    // A hand let go opens; a hand asked takes its point (`setGrab`).
    if (!on) {
      releaseGrips(rig, hands);
    } else {
      // Two hands on one point take it side by side, across the body's right (`setGrab`).
      BodyLockRead pelvis(world().system->GetBodyLockInterfaceNoLock(), rig.ragdoll->GetBodyID(r.pelvis));
      Vec3 right = pelvis.Succeeded() ? pelvis.GetBody().GetRotation() * r.right : Vec3::sZero();
      for (int s = 0; s < 2; ++s)
        if (hands & handBit(s)) setGrab(rig, s, w, right, hands == (RAGDOLL_HAND_LEFT | RAGDOLL_HAND_RIGHT));
    }
  }
  // What is left to pose is on its way; nothing left, nothing keeps the body from resting.
  t.settled = !targetsRun(rig);
  wakeRig(rig);
}

void setWeapon(Rig &rig, const uint32_t *w) {
  Targets &t = rig.reflexes.targets;
  Weapon &weapon = t.weapons[w[2] ? 1 : 0];
  BodyID before = weapon.body, body;
  weapon = Weapon{};
  countHeld(before, false);
  if (bodyOf(w[3], body) && !body.IsInvalid()) {
    weapon.body = body;
    weapon.muzzle = vec3(w + 4);
    weapon.direction = vec3(w + 7).NormalizedOr(Vec3::sAxisZ());
    weapon.support = vec3(w + 10);
    weapon.supported = w[13] != 0;
    countHeld(body, true);
  } else if (!before.IsInvalid()) noteHeld();
  // What it holds never touches it: the contacts the two had, and those the last one was spared,
  // are found anew.
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (BodyID id : {before, weapon.body})
    if (!id.IsInvalid()) bodies.InvalidateContactCache(id);
  // What it holds is no ground: the ground under its soles is proved anew (`Leg::proved`).
  for (Leg &leg : rig.reflexes.legs) leg.provedEpoch[0] = leg.provedEpoch[1] = 0;
  t.settled = !targetsRun(rig);
  wakeRig(rig);
}

bool targetsRun(const Rig &rig) {
  const Targets &t = rig.reflexes.targets;
  return t.looks || t.aims || t.grabs || t.grip[0] || t.grip[1] || t.lookTurned();
}

void poseTargets(Rig &rig, float dt, Pose pose) {
  Reflexes &r = rig.reflexes;
  Targets &t = r.targets;
  // A shot's look comes first from the body's reaction on, while the shot lasts (`poseShot`): till
  // then the head keeps to the page's.
  bool shotLooks = r.shot.look > 0 && r.shot.time >= reactionOf(rig);
  bool settled = shotLooks ? false : lookAt(rig, t.look, t.looks ? 1.0f : 0.0f, dt, pose);
  Vec3 up = t.aims ? upward() : Vec3::sZero();
  for (int s = 0; s < 2; ++s) {
    // A hand still reaching for its grip is not there yet — one stretched toward a point out of its
    // reach that stands still goes no further once its arm is there (`grabStep`), till its body
    // wakes (`grabMoves`) — and is its reach's, which sweeps its arm as an aim does: it aims once
    // it grips, or once let go, from where its arm is then. A bare hand asked where its other hand
    // aims a weapon it supports holds that support. One an act sweeps at this step (`Acts::posed`: a
    // catch's) sweeps on.
    bool reaches = (t.grabs & handBit(s)) && !t.grip[s];
    if (reaches) settled = settled && t.far[s] && pointStill(t, s);
    else if ((t.aims & handBit(s)) && !supportsAim(t, s)) settled = aimArm(rig, s, t.aim[s], up, dt, pose) && settled;
    else if (t.aiming[s] && !(r.acts.posed & handBit(s))) t.aiming[s] = false;
  }
  t.settled = settled;
}

void rouseStanding(BodyID ground) {
  for (Rig &rig : allRigs()) {
    // One the level of detail paused waits as it is (`ragdollPaused`).
    if (!rig.ragdoll || rig.mode == RAGDOLL_ASLEEP) continue;
    for (const Leg &leg : rig.reflexes.legs)
      if (leg.planted && leg.ground.body == ground) {
        rouseRig(rig);
        break;
      }
  }
}

void forgetBody(BodyID body) {
  if (!watching) return;
  for (Rig &rig : allRigs()) {
    if (!rig.ragdoll) continue;
    Targets &t = rig.reflexes.targets;
    bool dropped = false;
    // Its slot leaves with it, and what counted the hands that held it (`Slot::held`).
    for (int s = 0; s < 2; ++s) {
      if (t.weapons[s].body == body) t.weapons[s] = Weapon{};
      bool gripped = t.grip[s] && t.grip[s]->GetBody2()->GetID() == body;
      if (t.grabBody[s] != body && !gripped) continue;
      dropped = dropped || (t.grabs & handBit(s));
      t.grabs &= ~handBit(s);
      t.carries = uint8_t(t.carries & ~handBit(s));
      openGrips(rig, handBit(s));
      t.grabBody[s] = BodyID();
    }
    for (size_t i = rig.carried.size(); i-- > 0;)
      if (rig.carried[i].body == body) rig.carried.erase(rig.carried.begin() + ptrdiff_t(i));
    // A belt's straps and a pull's ropes on it leave with it.
    dropTies(rig.reflexes.acts, body);
    // A grab let go of, its controller is chosen anew: a limp body with nothing else asked is the
    // pose follower's again.
    if (dropped) wakeRig(rig);
  }
  noteHeld();
}

void carryBody(uint32_t part, BodyID body, uint32_t joint, bool on) {
  Rig *rig = rigOfSlot(part);
  if (!rig) return;
  std::vector<Carried> &carried = rig->carried;
  for (size_t i = carried.size(); i-- > 0;)
    if (carried[i].joint == joint) carried.erase(carried.begin() + ptrdiff_t(i));
  if (!on) return noteHeld();
  carried.push_back({body, joint, rankOfSlot(*rig, part)});
  watching = true;
  rig->redrive = true;
}

bool ragdollHolds(uint32_t part, BodyID other) {
  const Rig *rig = rigOfSlot(part);
  if (!rig) return false;
  const Targets &t = rig->reflexes.targets;
  if (t.weapons[0].body == other || t.weapons[1].body == other) return true;
  // The end of an arm passes into what it grips, closed around it; reaching, it is stopped by it.
  // What it carries meets the rest of the body: held to its chest, it rests against it.
  for (int s = 0; s < 2; ++s)
    if (t.grip[s] && t.grip[s]->GetBody2()->GetID() == other && rig->parts[endOf(rig->reflexes.arms[s])].slot == part) return true;
  return false;
}

}  // namespace trillion
