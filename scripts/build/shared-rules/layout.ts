// The physics word layouts printed (`../generate-shared-rules.ts`): the opcodes, the error codes
// and the word counts of the command, pose and event buffers, into the physics module's C++ header.
import * as layout from '../../../packages/sdk-core/src/physics/layout.ts'
import { NO_INDEX } from '../../../packages/math/src/constants.ts'
import { GRAVITY_PRESETS, SHAPE_DENSITY } from '../../../packages/sdk-core/src/physics/options.ts'
import {
  SOFT_STATE_WORDS,
  SOFT_VERTEX_WORDS,
  SOFT_WORDS,
} from '../../../packages/sdk-core/src/physics/soft/softLayout.ts'
import * as vehicle from '../../../packages/sdk-core/src/physics/vehicle/vehicleLayout.ts'
import * as ragdoll from '../../../packages/sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { SOFT_MAX_SWELL, SOFT_SUBSTEPS } from '../../../packages/sdk-core/src/physics/soft/soft.ts'
import {
  RAGDOLL_REFERENCE_BODY,
  RAGDOLL_TUNING_NAMES,
  tuningScale,
  tuningSpec,
} from '../../../packages/sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import { PHYSICS_LAYOUT_DIGEST } from '../../../packages/sdk-core/src/physics/layoutDigest.ts'
import { upper } from './printer.ts'
import { float, header } from './statements.ts'

const SOURCES = [
  'packages/sdk-core/src/physics/layout.ts',
  'packages/sdk-core/src/physics/options.ts',
  'packages/sdk-core/src/physics/soft/softLayout.ts',
  'packages/sdk-core/src/physics/soft/soft.ts',
  'packages/sdk-core/src/physics/vehicle/vehicleLayout.ts',
  'packages/sdk-core/src/physics/ragdoll/ragdollLayout.ts',
  'packages/sdk-core/src/physics/ragdoll/ragdollTuning.ts',
  'packages/sdk-core/src/physics/layoutDigest.ts',
]

/** The entries of `group` named for the module: `prefix` and the entry's name in capitals, with its value. */
const prefixed = (prefix: string, group: Record<string, number>) =>
  Object.entries(group).map(([name, value]) => [`${prefix}${upper(name)}`, value] as const)

/** The word each field of a query or a hit is at (`CAST_AT`, `HIT_AT`, `OVERLAP_AT`), by the name
 *  the module reads it under. */
const atTable = (prefix: string, table: Record<string, number>) =>
  Object.fromEntries(prefixed(prefix, table))

/** Every word count and table size of the layouts, by the name the module reads it under. */
const COUNTS = {
  ADD_WORDS: layout.ADD_WORDS,
  ...atTable('ADD_AT_', layout.ADD_AT),
  PART_WORDS: layout.PART_WORDS,
  FILTER_WORDS: layout.FILTER_WORDS,
  MAX_FILTERS: layout.MAX_FILTERS,
  CAST_WORDS: layout.CAST_WORDS,
  ...atTable('CAST_AT_', layout.CAST_AT),
  HIT_WORDS: layout.HIT_WORDS,
  ...atTable('HIT_AT_', layout.HIT_AT),
  OVERLAP_WORDS: layout.OVERLAP_WORDS,
  ...atTable('OVERLAP_AT_', layout.OVERLAP_AT),
  OVERLAP_HIT_WORDS: layout.OVERLAP_HIT_WORDS,
  RESTORE_WORDS: layout.RESTORE_WORDS,
  HEIGHT_FIELD_WORDS: layout.HEIGHT_FIELD_WORDS,
  ...atTable('HEIGHT_FIELD_', layout.HEIGHT_FIELD_WRITTEN),
  HEIGHT_FIELD_HOLE: layout.HEIGHT_FIELD_HOLE,
  RELEASE_WORDS: layout.RELEASE_WORDS,
  JOINT_WORDS: layout.JOINT_WORDS,
  UNJOINT_WORDS: layout.UNJOINT_WORDS,
  MOTOR_WORDS: layout.MOTOR_WORDS,
  VIEW_WORDS: layout.VIEW_WORDS,
  WATER_PIECE_WORDS: layout.WATER_PIECE_WORDS,
  BUOYANCY_WORDS: layout.BUOYANCY_WORDS,
  PLANE_WORDS: layout.PLANE_WORDS,
  POSE_WORDS: layout.POSE_WORDS,
  EVENT_WORDS: layout.EVENT_WORDS,
  CHARACTER_WORDS: layout.CHARACTER_WORDS,
  CHARACTER_MOVE_WORDS: layout.CHARACTER_MOVE_WORDS,
  CHARACTER_STATE_WORDS: layout.CHARACTER_STATE_WORDS,
  SOFT_WORDS,
  SOFT_VERTEX_WORDS,
  SOFT_STATE_WORDS,
  VEHICLE_WORDS: vehicle.VEHICLE_WORDS,
  VEHICLE_HEAD_WORDS: vehicle.VEHICLE_HEAD_WORDS,
  ...atTable('VEHICLE_AT_', vehicle.VEHICLE_AT),
  WHEEL_WORDS: vehicle.WHEEL_WORDS,
  ...atTable('WHEEL_AT_', vehicle.WHEEL_AT),
  UNVEHICLE_WORDS: vehicle.UNVEHICLE_WORDS,
  DRIVE_WORDS: vehicle.DRIVE_WORDS,
  VEHICLE_STATE_WORDS: vehicle.VEHICLE_STATE_WORDS,
  WHEEL_POSE_WORDS: vehicle.WHEEL_POSE_WORDS,
  WHEEL_TYRE_WORDS: vehicle.WHEEL_TYRE_WORDS,
  ...atTable('WHEEL_TYRE_AT_', vehicle.WHEEL_TYRE_AT),
  WHEEL_STATE_WORDS: vehicle.WHEEL_STATE_WORDS,
  TORQUE_POINTS: vehicle.TORQUE_POINTS,
  MAX_GEARS: vehicle.MAX_GEARS,
  GRIP_POINTS: vehicle.GRIP_POINTS,
  MAX_DIFFERENTIALS: vehicle.MAX_DIFFERENTIALS,
  MAX_ANTI_ROLL_BARS: vehicle.MAX_ANTI_ROLL_BARS,
  DIFFERENTIAL_WORDS: vehicle.DIFFERENTIAL_WORDS,
  ANTI_ROLL_BAR_WORDS: vehicle.ANTI_ROLL_BAR_WORDS,
  RAGDOLL_WORDS: ragdoll.RAGDOLL_WORDS,
  RAGDOLL_PART_WORDS: ragdoll.RAGDOLL_PART_WORDS,
  ...atTable('RAGDOLL_AT_', ragdoll.RAGDOLL_PART_AT),
  RAGDOLL_DRIVE_WORDS: ragdoll.RAGDOLL_DRIVE_WORDS,
  ...atTable('RAGDOLL_REFLEX_', ragdoll.RAGDOLL_REFLEX),
  RAGDOLL_DAMPING: ragdoll.RAGDOLL_DAMPING_AT,
  RAGDOLL_DRIVE_PART_WORDS: ragdoll.RAGDOLL_DRIVE_PART_WORDS,
  RAGDOLL_POSE_WORDS: ragdoll.RAGDOLL_POSE_WORDS,
  PART_POSE_WORDS: ragdoll.PART_POSE_WORDS,
  RAGDOLL_STATE_WORDS: ragdoll.RAGDOLL_STATE_WORDS,
  RAGDOLL_TARGET_WORDS: ragdoll.RAGDOLL_TARGET_WORDS,
  RAGDOLL_WEAPON_WORDS: ragdoll.RAGDOLL_WEAPON_WORDS,
  RAGDOLL_SHOT_WORDS: ragdoll.RAGDOLL_SHOT_WORDS,
  RAGDOLL_TUNE_WORDS: ragdoll.RAGDOLL_TUNE_WORDS,
  RAGDOLL_LIMITS_WORDS: ragdoll.RAGDOLL_LIMITS_WORDS,
  RAGDOLL_LIMITS_PART_WORDS: ragdoll.RAGDOLL_LIMITS_PART_WORDS,
  RAGDOLL_ACT_WORDS: ragdoll.RAGDOLL_ACT_WORDS,
  RAGDOLL_JOINT_POSE_WORDS: ragdoll.RAGDOLL_JOINT_POSE_WORDS,
  RAGDOLL_COLLISION_WORDS: ragdoll.RAGDOLL_COLLISION_WORDS,
}

/** A tuning value's name in the module: `TUNE_`, its group and its name in capitals. */
const tuneName = (name: string) => `TUNE_${upper(name.replace('.', '_'))}`
/** The tuning table's names, and each default in metres, seconds and radians for the reference
 *  body. */
const TUNES = RAGDOLL_TUNING_NAMES.map(tuneName)
const TUNE_DEFAULTS = RAGDOLL_TUNING_NAMES.map((name) => {
  const value = tuningSpec(name)
  const scaled = value.default * tuningScale(value.unit, RAGDOLL_REFERENCE_BODY)
  return `${float(Number(scaled.toPrecision(7)))}f`
})

/** The module's layout header: `Op` and `Error` with the numbers the page writes and reads, then
 *  each word count and size the layouts export. */
export function physicsLayoutHeader() {
  const counts = Object.entries(COUNTS).map(
    ([name, value]) => `constexpr uint32_t ${name} = ${value};`,
  )
  const named = (group: Record<string, number>, prefix = '') =>
    prefixed(prefix, group).map(([name, value]) => `${name} = ${value}`)
  const ops = named(layout.OP)
  const errors = layout.MODULE_ERROR.map((name, code) => `${name} = ${code}`)
  return `${header(SOURCES, '//')}
#pragma once

#include <cstdint>

namespace trillion {

/// Command opcodes, the first word of each command (layout.ts OP).
enum Op : uint32_t { ${ops.join(', ')} };

/// Shape kinds of the ADD command (layout.ts SHAPE).
enum ShapeKind : uint32_t { ${named(layout.SHAPE).join(', ')} };

/// Per-body flag bits carried by the ADD and FLAGS commands; ASLEEP, by ADD alone, adds it asleep
/// (layout.ts FLAG).
enum Flag : uint32_t { ${named(layout.FLAG).join(', ')} };

/// The bits of a FILTER's switches (layout.ts FILTER_BIT).
enum FilterBit : uint32_t { ${named(layout.FILTER_BIT, 'FILTER_').join(', ')} };

/// What an overlap query asks (layout.ts OVERLAP) and the flag of a hit (layout.ts OVERLAP_HIT).
enum OverlapMode : uint32_t { ${named(layout.OVERLAP, 'OVERLAP_').join(', ')} };
enum OverlapHit : uint32_t { ${named(layout.OVERLAP_HIT, 'OVERLAP_HIT_').join(', ')} };

/// What stops a scene query (layout.ts CAST_STOP).
enum CastStop : uint32_t { ${named(layout.CAST_STOP, 'CAST_STOP_').join(', ')} };

/// Joint kinds of the JOINT command (layout.ts JOINT).
enum JointKind : uint32_t { ${named(layout.JOINT).join(', ')} };

/// What a joint's motor does (layout.ts MOTOR).
enum MotorMode : uint32_t { ${named(layout.MOTOR, 'MOTOR_').join(', ')} };

/// How a ragdoll moves (ragdollLayout.ts RAGDOLL_MODE), the bits of its state's status
/// (RAGDOLL_STATUS) and what a part is in a body (RAGDOLL_ROLE); what a RAGDOLL_TARGET sets
/// (RAGDOLL_TARGET) for which hands (RAGDOLL_HAND), and what a shot's arms do (RAGDOLL_SHOT_ARMS).
enum RagdollMode : uint32_t { ${named(ragdoll.RAGDOLL_MODE, 'RAGDOLL_').join(', ')} };
enum RagdollStatus : uint32_t { ${named(ragdoll.RAGDOLL_STATUS, 'RAGDOLL_STATUS_').join(', ')} };
enum RagdollRole : uint32_t { ${named(ragdoll.RAGDOLL_ROLE, 'ROLE_').join(', ')} };
enum RagdollTarget : uint32_t { ${named(ragdoll.RAGDOLL_TARGET, 'RAGDOLL_TARGET_').join(', ')} };
enum RagdollHand : uint32_t { ${named(ragdoll.RAGDOLL_HAND, 'RAGDOLL_HAND_').join(', ')} };
enum RagdollShotArms : uint32_t { ${named(ragdoll.RAGDOLL_SHOT_ARMS, 'SHOT_ARMS_').join(', ')} };

/// The bits of a RAGDOLL_COLLISION's flags (ragdollLayout.ts RAGDOLL_COLLISION_FLAG).
enum RagdollCollisionFlag : uint32_t { ${named(ragdoll.RAGDOLL_COLLISION_FLAG, 'RAGDOLL_COLLISION_').join(', ')} };

/// A vehicle's wheel roles (vehicleLayout.ts WHEEL_ROLE), what casts its wheels to their ground
/// (WHEEL_CAST) and its gearbox (GEARBOX).
enum WheelRole : uint32_t { ${named(vehicle.WHEEL_ROLE, 'WHEEL_ROLE_').join(', ')} };
enum WheelCast : uint32_t { ${named(vehicle.WHEEL_CAST, 'WHEEL_CAST_').join(', ')} };
enum Gearbox : uint32_t { ${named(vehicle.GEARBOX, 'GEARBOX_').join(', ')} };

/// A VEHICLE's float where an optional value is left to the module's own rule (vehicleLayout.ts
/// NOT_GIVEN).
constexpr float NOT_GIVEN = ${float(vehicle.NOT_GIVEN)}f;

/// What a ragdoll is asked to do beyond its reflexes (ragdollLayout.ts RAGDOLL_ACT), by number,
/// and the bits of an act's flags (RAGDOLL_ACT_FLAG).
enum RagdollAct : uint32_t { ${named(ragdoll.RAGDOLL_ACT, 'ACT_').join(', ')}, ACT_COUNT };
enum RagdollActFlag : uint32_t { ${named(ragdoll.RAGDOLL_ACT_FLAG, 'ACT_FLAG_').join(', ')} };

/// A ragdoll's tuning values by rank (ragdollTuning.ts RAGDOLL_TUNING, RAGDOLL_TUNE's floats), and
/// each one's default for the reference body, lengths in metres: what a ragdoll runs on until a
/// RAGDOLL_TUNE gives it its own.
enum RagdollTune : uint32_t { ${TUNES.join(', ')}, TUNE_COUNT };
constexpr float TUNE_DEFAULT[TUNE_COUNT] = { ${TUNE_DEFAULTS.join(', ')} };

/// Event types: a pair of bodies started touching, or stopped; a pair that passes through each
/// other started overlapping; a ragdoll's part struck by a body (layout.ts EVENT).
enum EventType : uint32_t { ${named(layout.EVENT, 'EVENT_').join(', ')} };

/// Set on a pose record's index word when the body fell asleep during the step (layout.ts).
constexpr uint32_t ASLEEP_BIT = ${layout.ASLEEP_BIT}u;

/// Error codes returned by \`jolt_error\` after a failed \`jolt_step\` (layout.ts MODULE_ERROR).
enum Error : uint32_t { ${errors.join(', ')} };

/// A body's engine id: its slot in the low bits, the slot's generation above (layout.ts BODY_INDEX),
/// so a record naming a body that left is never read as the one that took its slot.
constexpr uint32_t INDEX_MASK = ${layout.BODY_INDEX}u;

/// Set on REMOVE's slot word when the body leaves the world for good (layout.ts REMOVE_WAKES).
constexpr uint32_t REMOVE_WAKES = ${layout.REMOVE_WAKES}u;

/// A query's miss and the id of no body (math constants.ts NO_INDEX).
constexpr uint32_t MISS = ${NO_INDEX}u;

/// The digest of the layouts this header is printed from (layoutDigest.ts), which
/// \`jolt_layout_digest\` answers: the page refuses a module built from another layout.
constexpr uint32_t LAYOUT_DIGEST = ${PHYSICS_LAYOUT_DIGEST}u;

/// Words of each command, record and table, and the vehicle tables' sizes (layout.ts,
/// softLayout.ts, vehicleLayout.ts, ragdollLayout.ts).
${counts.join('\n')}

/// kg/m³ every shape is built with; a body's mass is set from the density or the mass it declares
/// (options.ts SHAPE_DENSITY).
constexpr float SHAPE_DENSITY = ${float(SHAPE_DENSITY)}f;

/// m/s² of Earth's pull, the least a soft body or a brake is held against (options.ts
/// GRAVITY_PRESETS.earth).
constexpr float STANDARD_GRAVITY = ${float(GRAVITY_PRESETS.earth)}f;

/// The share of its rest volume a soft volume's skin keeps within at the pressure it holds, and
/// the solver's substeps of a soft body per step: what that pressure is reckoned by at any fixed
/// step (soft.ts SOFT_MAX_SWELL, SOFT_SUBSTEPS, \`heldPressure\`).
constexpr float SOFT_MAX_SWELL = ${float(SOFT_MAX_SWELL)}f;
constexpr uint32_t SOFT_SUBSTEPS = ${SOFT_SUBSTEPS};

}  // namespace trillion
`
}
