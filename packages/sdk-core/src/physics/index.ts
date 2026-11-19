// The physics a page writes: bodies, their options and matter, soft bodies, joints, vehicles and
// ragdolls' types (their code is a family of its own).
export {
  ObjectPhysics,
  type ContactEvent,
  type ContactEventName,
  type ContactListenOptions,
  type PhysicsHost,
} from './objectPhysics.ts'
export {
  GRAVITY_PRESETS,
  PHYSICS_MATERIALS,
  DEFAULT_PHYSICS_BUDGET,
  PHYSICS_BUDGET_RULES,
  type PhysicsType,
  type PhysicsShape,
  type PhysicsHeightField,
  type PhysicsPrimitive,
  type PhysicsPart,
  type PhysicsBodyOptions,
  type PhysicsOption,
  type GravityPreset,
  type PhysicsMaterialPreset,
  type PhysicsMatter,
  type PhysicsBudget,
} from './options.ts'
export type { HeightFieldRegion, HeightFieldWritten } from './heightFieldRegion.ts'
export {
  channelIndex,
  channelsMeet,
  COLLISION_CHANNELS,
  COLLISION_PROFILES,
  defaultProfile,
  resolveCollision,
  RESPONSE,
  type CollisionChannel,
  type CollisionEnabled,
  type CollisionOptions,
  type CollisionProfileName,
  type CollisionResponse,
  type ResolvedCollision,
} from './collisionChannels.ts'
export {
  SOFT_AREAL_DENSITY,
  SOFT_LINEAR_DENSITY,
  SOFT_FOOTPRINT,
  type SoftBodyCommon,
  type SoftBodyOptions,
  type SoftBodyType,
  type SoftSettings,
  type SoftVolumeOptions,
} from './soft/soft.ts'
export { Joint, joint, type JointEnd, type JointPart } from './joint/joint.ts'
export type {
  JointKind,
  JointLimits,
  JointMotor,
  JointOptions,
  SixDofAxis,
} from './joint/jointOptions.ts'
export * from './vehicle/vehicle.ts'
export type {
  RagdollAsset,
  RagdollJoint,
  RagdollPart,
  RagdollRole,
  RagdollSoftLimit,
  RagdollVector,
} from './ragdoll/ragdollAsset.ts'
export {
  RAGDOLL_ACT_NAMES,
  RAGDOLL_ACTS,
  type RagdollActName,
  type RagdollActSpec,
  type RagdollActTake,
} from './ragdoll/ragdollActs.ts'
export {
  RAGDOLL_BEHAVIOURS,
  RAGDOLL_CALLS,
  RAGDOLL_FAMILIES,
  RAGDOLL_NEEDS,
  RAGDOLL_SETTINGS,
  RAGDOLL_STARTS,
  RAGDOLL_STATES,
  RAGDOLL_STIMULI,
  RAGDOLL_TRIGGERS,
  RAGDOLL_WAYS,
  ragdollBehaviour,
  type RagdollBehaviour,
  type RagdollBehaviourId,
  type RagdollBodyPoint,
  type RagdollCall,
  type RagdollFamily,
  type RagdollNeed,
  type RagdollParam,
  type RagdollParamUnit,
  type RagdollSetting,
  type RagdollStart,
  type RagdollState,
  type RagdollStimulus,
  type RagdollTrigger,
  type RagdollWay,
} from './ragdoll/ragdollBehaviours.ts'
export {
  RAGDOLL_CONTROLS,
  RAGDOLL_DAMPING,
  RAGDOLL_EVENTS,
  RAGDOLL_GRIP,
  RAGDOLL_MODES,
  RAGDOLL_REFLEXES,
  RAGDOLL_ROLES,
  RAGDOLL_SHOT,
  RAGDOLL_SHOT_ARM_MODES,
  type RagdollDampingName,
  type RagdollMode,
  type RagdollReflexName,
  type RagdollShotArms,
  type RagdollShotName,
} from './ragdoll/ragdollSpec.ts'
export {
  RAGDOLL_STAGING,
  stagingValues,
  type RagdollStagingGroup,
  type RagdollStagingPatch,
  type RagdollStagingValues,
} from './ragdoll/ragdollStaging.ts'
export {
  defaultTuning,
  patchTuning,
  RAGDOLL_PROPORTIONS,
  RAGDOLL_REFERENCE_BODY,
  RAGDOLL_TUNING,
  RAGDOLL_TUNING_NAMES,
  scaledTuning,
  tuningScale,
  tuningSpec,
  type RagdollBodyMeasures,
  type RagdollMeasures,
  type RagdollTuningGroup,
  type RagdollTuningPatch,
  type RagdollTuningSpec,
  type RagdollTuningUnit,
  type RagdollTuningValues,
} from './ragdoll/ragdollTuning.ts'
export { VEHICLE_SPECS, type VehicleSpec, type VehicleSpecs } from './vehicle/vehicleSpec.ts'
// What a vehicle's tyres mark the ground with (`VehicleSpec.marks`), the tyre marks module's own.
export type { VehicleMarksOptions } from '../modules/marks/ring/engine.ts'
export type { VehicleSoundOptions } from '../modules/vehicleSounds/options/engine.ts'
export { VEHICLE_UNREAD_OPTIONS, type VehicleUnreadOptions } from './vehicle/vehicleUnread.ts'
export type {
  VehicleAntiRollBar,
  VehicleChassisSpec,
  VehicleDifferential,
  VehicleDrivelineSpec,
  VehicleDrivingSpec,
  VehicleLeanSpec,
  VehicleTrackSpec,
} from './vehicle/vehicleSpecParts.ts'
export type {
  VehicleCurve,
  VehicleVector,
  VehicleWheelsSpec,
  WheelSpec,
} from './vehicle/vehicleWheelSpec.ts'
