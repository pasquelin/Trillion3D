/**
 * What the build's generators read of the physics, in the core: product values no engine source
 * reads through a door — the step, a shape's density, the layouts' words (whole: `physicsLayout`,
 * `vehicleLayout`, `ragdollLayout`; the soft bodies' by name) and their digest, which the module's
 * header carries (`scripts/build/shared-rules/layout.ts`); the soft bodies' step constants, which
 * the cook's rules carry too (`physicsCook.ts`); a body's matter, which the materials' reads
 * probe (`materialReadProbe.ts`); and the ragdolls' tuning by name with its reference body, which
 * the header carries too, and which the package's main entry leaves to the LLM kit. Only a file under `scripts/build/` imports it, and no bundle
 * reaches it, so it need not be light: a generator's reads stay apart from the engine's doors,
 * which the core holds, and the production gates see them (`check:module-borders`).
 */
export { PHYSICS_STEP, SHAPE_DENSITY } from './options.ts'
export * as physicsLayout from './layout.ts'
export { PHYSICS_LAYOUT_DIGEST } from './layoutDigest.ts'
export { physicsMatterOf } from './matter.ts'
export { SOFT_MAX_SWELL, SOFT_SUBSTEPS } from './soft/soft.ts'
export { SOFT_STATE_WORDS, SOFT_VERTEX_WORDS, SOFT_WORDS } from './soft/softLayout.ts'
export * as vehicleLayout from './vehicle/vehicleLayout.ts'
export * as ragdollLayout from './ragdoll/ragdollLayout.ts'
export {
  RAGDOLL_REFERENCE_BODY,
  RAGDOLL_TUNING_NAMES,
  tuningScale,
  tuningSpec,
} from './ragdoll/ragdollTuning.ts'
