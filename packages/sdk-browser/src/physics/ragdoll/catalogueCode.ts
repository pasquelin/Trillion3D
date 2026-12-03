/**
 * THE RAGDOLL'S CATALOGUE, a family of its own (`ragdollCatalogue`, loaded once by
 * `ragdoll.catalogue()`, `../../api/ragdollFamily.ts`): the tables a gallery, an editor or a form
 * reads of the ragdolls — the behaviours by family and what each row names, the acts, the asset's
 * closed lists and controls, the staging of a showing and the tuning with its scales —,
 * re-exported from the files that declare them, so each value is the very object the ragdoll
 * family reads. It runs nothing as it loads: no hook set, no session told (the ragdoll family's
 * `ragdollCode.ts` does that), so loading it loads no ragdoll's code.
 */
export {
  RAGDOLL_ACT_NAMES,
  RAGDOLL_ACTS,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollActs.ts'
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
} from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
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
} from '../../../../sdk-core/src/physics/ragdoll/ragdollSpec.ts'
export {
  RAGDOLL_STAGING,
  stagingValues,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollStaging.ts'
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
} from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
