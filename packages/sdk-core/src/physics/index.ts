// The physics a page writes: bodies, their options and matter, soft bodies, joints, vehicles and
// ragdolls' types (their code is a family of its own).
export {
  ObjectPhysics,
  type ContactEvent,
  type ContactEventName,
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
// The catalogue's closed lists of names; its tables — the behaviours, the acts, the staging and the
// tuning — are the LLM kit's (`trillion3d/llm`, `./llm.ts`) and the ragdoll's catalogue's
// (`ragdoll.catalogue()`), never the main entry's, which a page downloads before its first image.
export {
  RAGDOLL_ACT_NAMES,
  RAGDOLL_CALLS,
  RAGDOLL_FAMILIES,
  RAGDOLL_NEEDS,
  RAGDOLL_SETTINGS,
  RAGDOLL_STARTS,
  RAGDOLL_STATES,
  RAGDOLL_STIMULI,
  RAGDOLL_TRIGGERS,
  RAGDOLL_WAYS,
  type RagdollCall,
  type RagdollFamily,
  type RagdollSetting,
  type RagdollStart,
  type RagdollState,
  type RagdollWay,
} from './ragdoll/ragdollNames.ts'
export type { RagdollActName, RagdollActSpec, RagdollActTake } from './ragdoll/ragdollActs.ts'
export type {
  RagdollBehaviour,
  RagdollBehaviourId,
  RagdollBodyPoint,
  RagdollNeed,
  RagdollParam,
  RagdollParamUnit,
  RagdollStimulus,
  RagdollTrigger,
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
export type {
  RagdollStagingGroup,
  RagdollStagingPatch,
  RagdollStagingValues,
} from './ragdoll/ragdollStaging.ts'
export type {
  RagdollBodyMeasures,
  RagdollMeasures,
  RagdollTuningGroup,
  RagdollTuningPatch,
  RagdollTuningSpec,
  RagdollTuningUnit,
  RagdollTuningValues,
} from './ragdoll/ragdollTuning.ts'
export { VEHICLE_SPECS, type VehicleSpec, type VehicleSpecs } from './vehicle/vehicleSpec.ts'
export { VEHICLE_UNREAD_OPTIONS, type VehicleUnreadOptions } from './vehicle/vehicleUnread.ts'
export type {
  VehicleAntiRollBar,
  VehicleChassisSpec,
  VehicleDifferential,
  VehicleDrivelineSpec,
  VehicleLeanSpec,
  VehicleTrackSpec,
} from './vehicle/vehicleSpecParts.ts'
export type {
  VehicleCurve,
  VehicleVector,
  VehicleWheelsSpec,
  WheelSpec,
} from './vehicle/vehicleWheelSpec.ts'
