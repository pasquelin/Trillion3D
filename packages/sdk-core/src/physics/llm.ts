/**
 * The physics' face to the LLM kit (`../llm/`), its only reader: the collision channels and
 * profiles, the body options' words and defaults and the ragdoll catalogue its schemas are written
 * from, and a ragdoll asset's check and a vehicle's lists' bounds it publishes
 * (`check:module-borders`).
 */
export {
  COLLISION_CHANNELS,
  COLLISION_ENABLED,
  COLLISION_PROFILES,
  defaultProfile,
  MOTION_PROFILES,
  RESPONSE,
} from './collisionChannels.ts'
export { DEFAULT_PHYSICS_BUDGET, type PhysicsShape } from './options.ts'
export { ANGULAR_DAMPING, LINEAR_DAMPING } from './layout.ts'
export { BODY_INSTANCE_DEFAULTS } from './bodyInstance.ts'
export { checkRagdollAsset, type RagdollProblem } from './ragdoll/ragdollCheck.ts'
export { VEHICLE_LIST_LIMITS } from './vehicle/vehicleListLimits.ts'
export {
  RAGDOLL_ACT_NAMES,
  RAGDOLL_ACT_OPTIONS,
  RAGDOLL_ACT_READS,
  RAGDOLL_ACTS,
  type RagdollActSpec,
} from './ragdoll/ragdollActs.ts'
export { RAGDOLL_BEHAVIOURS, RAGDOLL_STATES } from './ragdoll/ragdollBehaviours.ts'
export { RAGDOLL_STAGING } from './ragdoll/ragdollStaging.ts'
export {
  RAGDOLL_ACT_WEIGHT,
  RAGDOLL_CENTRE_BOUNDS,
  RAGDOLL_CONTROLS,
  RAGDOLL_DAMPING,
  RAGDOLL_EVENT_MEANINGS,
  RAGDOLL_EVENTS,
  RAGDOLL_GRIP,
  RAGDOLL_GUIDE_COLOURS,
  RAGDOLL_MODES,
  RAGDOLL_PART_BOUNDS,
  RAGDOLL_REFLEXES,
  RAGDOLL_ROLES,
  RAGDOLL_SHOT,
  RAGDOLL_SHOT_ARM_MODES,
  RAGDOLL_SHOT_ARMS_DEFAULT,
  RAGDOLL_SOFT_BOUNDS,
  type RagdollReflexName,
} from './ragdoll/ragdollSpec.ts'
export {
  RAGDOLL_TUNING,
  type RagdollTuningSpec,
  type RagdollTuningUnit,
} from './ragdoll/ragdollTuning.ts'
