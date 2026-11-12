/**
 * The ragdoll the compiler fits to a skinned model (`RagdollAsset`,
 * `../physics/ragdoll/ragdollAsset.ts`), written once as rules and read by the job's resolver
 * (`ragdollOptions.ts`), the options schema and the compiler's Rust
 * (`scripts/build/shared-rules/ragdoll.ts` prints them into `compiler/tables/ragdoll/abi.rs`):
 * Unreal's "Create Physics Asset" (`FPhysAssetCreateParams`, `PhysicsAssetUtils.cpp`) run at
 * compile time. The job field `ragdoll` is `true` or none (the
 * defaults), `false` (no ragdoll), or an object of the settings below, each left out for its
 * default. Unreal's lengths are in centimetres; ours are metres.
 *
 * - `minBoneSize`: the size, in metres, under which a bone's vertices join its parent's instead of
 *   making a part — the half diagonal of the box around its vertices in its frame, its small
 *   children's added (Unreal's `MinBoneSize`, 20 cm on bones whose twist bones hold half their
 *   vertices; 0.07 here keeps the neck, the hands and the feet of an adult).
 * - `minWeldSize`: the size, in metres, under which a bone is passed over, neither a part nor
 *   joined to its parent: a helper with no vertex (Unreal's `MinWeldSize`).
 * - `minVertices`: the fewest vertices a part holds; a bone weighted to fewer joins its parent.
 * - `vertexWeight`: which bones a vertex counts for — `dominant`, the bone of its largest weight,
 *   or `any`, every bone weighting it (Unreal's `VertWeight`).
 * - `bodyForAll`: every bone with a vertex makes a part, none joined (Unreal's `bBodyForAll`).
 * - `radiusPercentile`: the share of a part's vertices its capsule's radius reaches around its
 *   axis: a robust radius, never the farthest vertex's.
 * - `mass`: the mass, in kilograms, of a body 1.8 m tall; a human body of height `h` — read from
 *   its skeleton, its shoulders' joints to its ankles' — weighs `mass × (h / 1.8)³`, shared by its
 *   segments as a human's is (a segment's share by its parts' volumes); any other body weighs its
 *   volume at a human's density, `mass` per 0.075 m³.
 */
import {
  choiceSetting,
  flagSetting,
  integerSetting,
  numberSetting,
  ruleFields,
  rulesOf,
} from './settingRules.ts'

/** The job field naming the ragdoll and the command line's flag holding it as JSON. */
export const RAGDOLL_FIELD = 'ragdoll'
export const RAGDOLL_OPTION = '--ragdoll='
/** Which bones a vertex counts for: the bone of its largest weight, or every bone weighting it. */
export const RAGDOLL_VERTEX_WEIGHTS = ['dominant', 'any'] as const

/** The ragdoll's settings with their defaults. */
export const RAGDOLL_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** The size, in metres, under which a bone's vertices join its parent's instead of making a
     *  part: the half diagonal of the box around its vertices in its frame, its small children's
     *  added (Unreal's MinBoneSize; default 0.07, which keeps an adult's neck, hands and feet).
     *  Takes a number from 0 to 10. @defaultValue 0.07 */
    minBoneSize: numberSetting('minBoneSize', 0.07, [0, 10]),
    /** The size, in metres, under which a bone is passed over, neither a part nor joined to its
     *  parent: a helper bone with no vertex (Unreal's MinWeldSize; default 0.000001). Takes a
     *  number from 0 to 10. @defaultValue 0.000001 */
    minWeldSize: numberSetting('minWeldSize', 0.000001, [0, 10]),
    /** The fewest vertices a part holds; a bone weighted to fewer joins its parent (default 8).
     *  Takes a whole number from 1 to 1000000. @defaultValue 8 */
    minVertices: integerSetting('minVertices', 8, [1, 1000000]),
    /** Which bones a vertex counts for: 'dominant', the bone of its largest weight, or 'any', every
     *  bone weighting it (Unreal's VertWeight; default 'dominant'). Takes one of 'dominant', 'any'.
     *  @defaultValue "dominant" */
    vertexWeight: choiceSetting('vertexWeight', 'dominant', RAGDOLL_VERTEX_WEIGHTS),
    /** Whether every bone with a vertex makes a part, none joined to its parent — fingers, toes,
     *  eyes and helper bones still give theirs away (Unreal's bBodyForAll; default false).
     *  @defaultValue false */
    bodyForAll: flagSetting('bodyForAll', false),
    /** The share of a part's vertices its capsule's radius reaches around its axis, so a few stray
     *  vertices never swell it (default 0.9). Takes a number from 0.5 to 1. @defaultValue 0.9 */
    radiusPercentile: numberSetting('radiusPercentile', 0.9, [0.5, 1]),
    /** The mass, in kilograms, of a body 1.8 m tall; a human body of height h — read from its
     *  skeleton, its shoulders' joints to its ankles' — weighs mass × (h / 1.8)³, shared by its
     *  segments as a human's is (a segment's share by its parts' volumes); any other body weighs
     *  its volume at a human's density, mass per 0.075 m³ (default 75). Takes a number from 0.001
     *  to 100000. @defaultValue 75 */
    mass: numberSetting('mass', 75, [0.001, 100000]),
  }))()

/** The fields of `RAGDOLL_RULES`, in order. */
export const RAGDOLL_SETTINGS = /* @__PURE__ */ ruleFields(RAGDOLL_RULES)

/** The ragdoll's settings as the compiler reads them, each left out when not named. */
export type RagdollWire = {
  /** The size, in metres, under which a bone's vertices join its parent's; 0.07 by default. */
  minBoneSize?: number
  /** The size, in metres, under which a bone is passed over; 0.000001 by default. */
  minWeldSize?: number
  /** The fewest vertices a part holds; 8 by default. */
  minVertices?: number
  /** Which bones a vertex counts for: `dominant` (its largest weight) or `any`; `dominant`. */
  vertexWeight?: (typeof RAGDOLL_VERTEX_WEIGHTS)[number]
  /** Whether every bone with a vertex makes a part, none joined; `false` by default. */
  bodyForAll?: boolean
  /** The share of a part's vertices its capsule's radius reaches, from 0.5 to 1; 0.9 by default. */
  radiusPercentile?: number
  /** The mass, in kilograms, of a body 1.8 metres tall; 75 by default. */
  mass?: number
}

/** The job's `ragdoll`: `true` the defaults, `false` none, or the settings. */
export type RagdollOption = boolean | RagdollWire
