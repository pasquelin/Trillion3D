// The joints the page made as the world holds them: `joints.cpp` makes and takes them out,
// `jointHolds.cpp` answers what they hold. Each is filed under its body ends' slots.
#pragma once

#include "joints.h"
#include "slotLists.h"

#include <vector>

namespace trillion {

struct Joint {
  JPH::Ref<JPH::TwoBodyConstraint> constraint;
  /** The page's joint id (slot and generation), and the body slots it connects. */
  uint32_t id = 0, a = MISS, b = MISS, kind = 0;
  /** Newtons of pull, and newton-metres of torque, past which it breaks; 0 never. */
  float breakForce = 0, breakTorque = 0;
  /** Its axis on `a` and on `b`, in each body's frame: what matches a gear to its wheels' hinges. */
  JPH::Vec3 axisA = JPH::Vec3::sZero(), axisB = JPH::Vec3::sZero();
  /** A gear's or a rack and pinion's body order and phase correction. */
  GearOrder order;
  /** Whether its two bodies pass through each other while it holds (JOINT's `apart`). */
  bool apart = false;
  /** Its position in the lists of its ends' slots (`a`, `b`), and in the BREAKABLE list: each is
   *  taken out where it stands (`SlotLists::removeAt`). */
  uint32_t at[2] = {0, 0}, listed = 0;
};

/** Every joint, by its id's slot: none where `constraint` is null. */
extern std::vector<Joint> joints;
/** Each body slot's count of the joints that keep it apart from what they join: a pair of bodies
 *  with none is let through by `jointedApart` at once; another walks its few joints. */
extern std::vector<uint32_t> apartOn;
/** The joints that keep their bodies apart: with none, `jointedApart` answers at once. */
extern uint32_t apartJoints;
/** Each joint under its body ends' slots (the world's none), by index, in no order: what `link`,
 *  `dropJoints` and the questions of `jointHolds.cpp` walk — a body's few joints. */
extern SlotLists<uint32_t> ends;

}  // namespace trillion
