import {
  DEFAULT_RESTITUTION_THRESHOLD,
  PHYSICS_STEP,
  type GravityPreset,
  type PhysicsBudget,
} from '../../../sdk-core/src/physics/options.ts'
import {
  nonNegativeSetting,
  positiveSetting,
  rulesOf,
  settingFits,
  settingTakes,
} from '../../../sdk-core/src/contracts/settingRules.ts'

/** A gravity: a preset's name, or a vector in m/s². */
export type GravityInput = GravityPreset | { x: number; y: number; z: number }

/** What `createWorld(canvas, { physics })` accepts beyond `true`. */
export interface WorldPhysicsOptions {
  /** The world's gravity: a preset or a vector. @defaultValue "earth" */ gravity?: GravityInput
  /** Fixed envelopes, each left out `DEFAULT_PHYSICS_BUDGET`'s, each within its bounds
   *  (`PHYSICS_BUDGET_RULES`); live as `world.physics.budget` (`world.budget.physics`), a write
   *  that differs opening the session again on them, the world carried over.
   *  @defaultValue {"bodies": 16384, "decorative": 1024, "ragdolls": 8, "memoryBytes": 134217728,
   *  "bodyPairs": 65536, "contactConstraints": 32768, "contactEvents": 4096, "threads": 8,
   *  "softVertices": 16384} */
  budget?: Partial<PhysicsBudget>
  /** Metres around the camera within which bodies are simulated (`world.physics.simulationRange`);
   *  `null` follows `camera.far`. @defaultValue null @unit metres */
  simulationRange?: number | null
  /** Seconds of one fixed step: the simulation's clock, whatever the display's rate. Live as
   *  `world.physics.fixedStep` (`step()` advances by it), taken by the next step in place, nothing
   *  made again. 1/60 by default (`PHYSICS_STEP`). @defaultValue 0.016666666666666666 @unit seconds */
  step?: number
  /** The acceleration below which a contact does not bounce, m/s²: a landing slower than it times
   *  the step rebounds not at all. Live as `world.physics.restitutionThreshold`, read by the next
   *  step. 10 by default (`DEFAULT_RESTITUTION_THRESHOLD`). @defaultValue 10
   *  @unit metresPerSecondSquared */
  restitutionThreshold?: number
}

/** The rules of the physics world's numbers whose bounds are fixed, as Unreal declares a
 *  setting's `ClampMin` beside it: a step above 0 seconds, a restitution threshold of at least 0
 *  m/s², a time scale of at least 0, a simulated range above 0 metres — its default, `null`, follows
 *  the camera's far plane, the rule's number (the camera's own far) never read. Read by their checks
 *  below and published with the options and the running physics' fields
 *  (`OBJECT_DEFAULTS_SCHEMA.fields.WorldPhysicsOptions`, `PhysicsFields`). */
export const WORLD_PHYSICS_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Seconds of one fixed step: the simulation's clock, whatever the display's rate. Takes a
     *  finite number above 0. @defaultValue 0.016666666666666666 */
    step: positiveSetting('step', PHYSICS_STEP),
    /** The acceleration below which a contact does not bounce, m/s²: a landing slower than it times
     *  the step rebounds not at all. Takes a finite number of at least 0. @defaultValue 10 */
    restitutionThreshold: nonNegativeSetting('restitutionThreshold', DEFAULT_RESTITUTION_THRESHOLD),
    /** Simulated seconds per real second: 0.25 is slow motion, 0 stands still like `paused`. Takes
     *  a finite number of at least 0. @defaultValue 1 */
    timeScale: nonNegativeSetting('timeScale', 1),
    /** Metres around the camera within which bodies are simulated
     *  (`world.physics.simulationRange`); `null` follows `camera.far`. Takes a finite number above
     *  0. @defaultValue 2000 */
    simulationRange: positiveSetting('simulationRange', 2000),
  }))()

/** `value` as the `name` option, refused where its rule (`WORLD_PHYSICS_RULES`) does not take it. */
function ruled(name: keyof typeof WORLD_PHYSICS_RULES, value: number) {
  const rule = WORLD_PHYSICS_RULES[name]
  if (!settingFits(rule, value))
    throw new RangeError(`physics.${name} must be ${settingTakes(rule)}, not ${value}.`)
  return value
}

/** `seconds` as a fixed step: a finite number above 0. */
export const physicsStepOf = (seconds: number) => ruled('step', seconds)

/** `acceleration` as a restitution threshold: a finite number, 0 and up. */
export const restitutionThresholdOf = (acceleration: number) =>
  ruled('restitutionThreshold', acceleration)

/** `scale` as a time scale: a finite number, 0 and up. */
export const timeScaleOf = (scale: number) => ruled('timeScale', scale)

/** `metres` as a simulation range: a finite distance above 0, or `null` for the camera's. */
export const simulationRangeOf = (metres: number | null) =>
  metres === null ? null : ruled('simulationRange', metres)
