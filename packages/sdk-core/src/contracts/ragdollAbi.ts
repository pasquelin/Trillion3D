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
 *   axis, the axis through the middle of their section: a robust radius, never the farthest
 *   vertex's, the skin held but a stray vertex in a hundred (0.99), so a limb lying on the ground
 *   never sinks its skin into it.
 * - `mass`: the mass, in kilograms, of a body `referenceHeight` tall; a human body of height `h`
 *   weighs `mass × (h / referenceHeight)³`, shared by its segments by `massShares`.
 *
 * Every other number the fit reads a body by is a setting too, its default the law's own value, so
 * a job naming none fits the ragdoll it always fitted (`docs/compiler/ragdoll.md` states each law):
 *
 * - The capsules: `boneSnap`, degrees, how far the vertices' principal axis may lie from the bone
 *   toward its child for the capsule to follow the bone; `axialPercentile`, the share of the
 *   vertices its extent along its axis and across it covers from each end; `lengthPercentile`,
 *   the share of the vertices within its radius its length holds; `solePercentile`, the share of a
 *   foot's vertices above the point its capsule rests on; `minRadius`, metres, the narrowest
 *   capsule; `emptyRadius`, a part holding no vertex's sphere, a share of its narrowest child's
 *   radius.
 * - The masses: `referenceHeight`, metres; `humanVolume`, cubic metres, the volume of a body of
 *   `mass` at a human's density, which a body of no human part weighs its capsules' volume at;
 *   `massShares`, each human segment's share — trunk, head and neck, upper arm, forearm, hand,
 *   thigh, shank, foot (Winter's table 4.1) —, each above 0: a part of no mass is refused.
 * - The joints' ranges of motion, degrees from the anatomical neutral, each six numbers — the bend
 *   least and most, the side turn least and most, the twist least and most, a least past its most
 *   refused —: `spineLimits` (a spine or chest part), `neckLimits` (a neck and a head together),
 *   `upperArmLimits`, `lowerArmLimits`, `handLimits`, `thighLimits`, `calfLimits`, `footLimits`, `otherLimits` (a
 *   pelvis that is no root, any part of no role), a creature's `tailLimits` and its wings' and
 *   legs' by hinge: `wingRootLimits`, `wingMiddleLimits`, `wingLowerLimits`,
 *   `foreLegRootLimits`, `foreLegMiddleLimits`, `foreLegLowerLimits`, `hindLegRootLimits`,
 *   `hindLegMiddleLimits`, `hindLegLowerLimits`; `neckShare`, the neck's share of the cervical
 *   bend, side turn and twist where a head holds the rest; `shoulderCone`, degrees, the shoulder's
 *   swing cone fixed in the trunk — raised from hanging, forward of the frontal plane, its half
 *   angle toward overhead and hanging, across, and the circle's where no ellipse fits —;
 *   `restMargin`, degrees, how far inside its limits a rest pose is held; `bendAcross`, the least
 *   sine of the angle between a part's twist axis and the way it bends for the two to name the
 *   axis it bends about (under it, the body's left across its twist); `palmFlatness`, how many
 *   times as wide as it is thick a hand is at least for its vertices to tell its palm.
 * - Reading the body: `middleShare`, the share of the skeleton's size (the diagonal of the box
 *   around its bones' origins) a part named no side may lie off the body's middle and stay
 *   unsided; `shortestBoneShare`, the share of it under which a bone's direction leads no capsule
 *   and no twist — both shares of the body's own size, so a rig drawn in centimetres, a child's
 *   or a giant's reads as an adult's, 0.004 being a centimetre on a skeleton 2.5 m across (an
 *   adult in a T-pose); `uprightAngle`, degrees, the most its chest leans off the vertical through
 *   its pelvis for a body to stand as a person; `thighShare` and `upperArmShare`, the share of the
 *   hip-to-ankle and shoulder-to-wrist length the thigh and the upper arm take; `footTurn`, degrees off the
 *   vertical past which a leg's part is its foot; `handTurn`, degrees an arm's chain turns at its
 *   hand; `endReach`, the least share of the way along a limb a foot or a hand lies at;
 *   `splitReach`, the least share along an arm a hand splitting into fingers lies at;
 *   `clavicleMidline`, the most share of the upper arm's reach across the chest a clavicle's joint
 *   lies at; `clavicleLength`, the most share of the rest of the arm a clavicle is long.
 * - A creature: `groundedShare`, the share of the pelvis's height over the lowest joint a leg's
 *   lowest joint lies under; `legDrop`, the share of its reach across a leg drops at least;
 *   `groundChains`, the most chains on the ground at a meeting for its two lowest to be a pair of
 *   legs; `bentAngle`, degrees a limb's joint turns at rest to be bent.
 * - `retryBoneSize`: the size, in metres, the merge is tried again at when no bone is large enough
 *   (Unreal's retry).
 */
import {
  choiceSetting,
  flagSetting,
  integerSetting,
  numberSetting,
  ruleFields,
  rulesOf,
  vectorSetting,
  type SettingRange,
} from './settingRules.ts'

/** The job field naming the ragdoll and the command line's flag holding it as JSON. */
export const RAGDOLL_FIELD = 'ragdoll'
export const RAGDOLL_OPTION = '--ragdoll='
/** Which bones a vertex counts for: the bone of its largest weight, or every bone weighting it. */
export const RAGDOLL_VERTEX_WEIGHTS = ['dominant', 'any'] as const

/** A list of numbers of field `field` and default `value`, which fixes its length, each within
 *  `range`. */
const listSetting = <F extends string>(field: F, value: readonly number[], range: SettingRange) =>
  ({ ...vectorSetting(field, value), range }) as const

/** A share, from 0 to 1. */
const SHARE: SettingRange = [0, 1]
/** A joint's six bounds, degrees: within a half turn either way. */
const LIMITS: SettingRange = [-180, 180]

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
    /** The share of a part's vertices its capsule's radius reaches around its axis, the axis through
     *  the middle of their section: the skin held but a stray vertex in a hundred, so a limb lying on
     *  the ground never sinks its skin into it (default 0.99). Takes a number from 0.5 to 1.
     *  @defaultValue 0.99 */
    radiusPercentile: numberSetting('radiusPercentile', 0.99, [0.5, 1]),
    /** The mass, in kilograms, of a body 1.8 m tall; a body of height h weighs mass × (h / 1.8)³,
     *  its parts sharing it in proportion to their volumes (default 75). Takes a number from 0.001
     *  to 100000. @defaultValue 75 */
    mass: numberSetting('mass', 75, [0.001, 100000]),
    /** Degrees: how far the vertices' principal axis may lie from the bone toward its child for the capsule to follow the bone. @defaultValue 30 */
    boneSnap: numberSetting('boneSnap', 30, [0, 90]),
    /** The share of a part's vertices its extent along its axis and across it covers from each end. @defaultValue 0.99 */
    axialPercentile: numberSetting('axialPercentile', 0.99, [0.5, 1]),
    /** The share of the vertices within its radius a capsule's length holds. @defaultValue 0.9 */
    lengthPercentile: numberSetting('lengthPercentile', 0.9, [0.5, 1]),
    /** The share of a foot's vertices above the point its capsule rests on: the sole it stands on. @defaultValue 0.99 */
    solePercentile: numberSetting('solePercentile', 0.99, [0.5, 1]),
    /** Metres: the narrowest capsule. @defaultValue 0.005 */
    minRadius: numberSetting('minRadius', 0.005, [0.0001, 1]),
    /** A part holding no vertex: its sphere's radius as a share of its narrowest child's. @defaultValue 0.5 */
    emptyRadius: numberSetting('emptyRadius', 0.5, [0.01, 1]),
    /** Metres: the height of a body weighing `mass`. @defaultValue 1.8 */
    referenceHeight: numberSetting('referenceHeight', 1.8, [0.01, 100]),
    /** Cubic metres: the volume of a body of `mass` at a human's density, which a body of no human part weighs its capsules' volume at. @defaultValue 0.075 */
    humanVolume: numberSetting('humanVolume', 0.075, [0.000001, 1000]),
    /** Each human segment's share of the mass — trunk, head and neck, upper arm, forearm, hand, thigh, shank, foot (Winter) —, each above 0. @defaultValue [0.497, 0.081, 0.028, 0.016, 0.006, 0.1, 0.0465, 0.0145] */
    massShares: listSetting(
      'massShares',
      [0.497, 0.081, 0.028, 0.016, 0.006, 0.1, 0.0465, 0.0145],
      SHARE,
    ),
    /** Degrees from the anatomical neutral: the spine joint's bend least and most, side turn least and most, twist least and most (a least past its most refused). @defaultValue [-25, 80, -35, 35, -45, 45] */
    spineLimits: listSetting('spineLimits', [-25, 80, -35, 35, -45, 45], LIMITS),
    /** Degrees from the anatomical neutral: the neck joint's bend least and most, side turn least and most, twist least and most (a least past its most refused). @defaultValue [-60, 50, -45, 45, -80, 80] */
    neckLimits: listSetting('neckLimits', [-60, 50, -45, 45, -80, 80], LIMITS),
    /** Degrees from the anatomical neutral: the upperArm joint's bend least and most, side turn least and most, twist least and most (a least past its most refused). @defaultValue [-50, 180, -45, 180, -90, 70] */
    upperArmLimits: listSetting('upperArmLimits', [-50, 180, -45, 180, -90, 70], LIMITS),
    /** Degrees from the anatomical neutral: the lowerArm joint's bend least and most, side turn least and most, twist least and most (a least past its most refused). @defaultValue [-3, 145, -5, 5, -80, 80] */
    lowerArmLimits: listSetting('lowerArmLimits', [-3, 145, -5, 5, -80, 80], LIMITS),
    /** Degrees from the anatomical neutral: the hand joint's bend least and most, side turn least and most, twist least and most (a least past its most refused). @defaultValue [-75, 75, -25, 25, -5, 5] */
    handLimits: listSetting('handLimits', [-75, 75, -25, 25, -5, 5], LIMITS),
    /** Degrees from the anatomical neutral: the thigh joint's bend least and most, side turn least and most, twist least and most (a least past its most refused). @defaultValue [-30, 120, -30, 45, -40, 40] */
    thighLimits: listSetting('thighLimits', [-30, 120, -30, 45, -40, 40], LIMITS),
    /** Degrees from the anatomical neutral: the calf joint's bend least and most, side turn least and most, twist least and most (a least past its most refused). @defaultValue [-3, 140, -5, 5, -10, 10] */
    calfLimits: listSetting('calfLimits', [-3, 140, -5, 5, -10, 10], LIMITS),
    /** Degrees from the anatomical neutral: the foot joint's bend least and most, side turn least and most, twist least and most (a least past its most refused). @defaultValue [-50, 20, -20, 10, -15, 35] */
    footLimits: listSetting('footLimits', [-50, 20, -20, 10, -15, 35], LIMITS),
    /** Degrees from the anatomical neutral: the other joint's bend least and most, side turn least and most, twist least and most (a least past its most refused). @defaultValue [-30, 30, -30, 30, -15, 15] */
    otherLimits: listSetting('otherLimits', [-30, 30, -30, 30, -15, 15], LIMITS),
    /** Degrees from the anatomical neutral: the tail joint's bend least and most, side turn least and most, twist least and most (a least past its most refused). @defaultValue [-30, 30, -30, 30, -10, 10] */
    tailLimits: listSetting('tailLimits', [-30, 30, -30, 30, -10, 10], LIMITS),
    /** Degrees from the anatomical neutral: the wingRoot joint's bend least and most, side turn least and most, twist least and most (a least past its most refused). @defaultValue [-60, 80, -45, 45, -40, 40] */
    wingRootLimits: listSetting('wingRootLimits', [-60, 80, -45, 45, -40, 40], LIMITS),
    /** Degrees from the anatomical neutral: the wingMiddle joint's bend least and most, side turn least and most, twist least and most (a least past its most refused). @defaultValue [-1, 150, -5, 5, -10, 10] */
    wingMiddleLimits: listSetting('wingMiddleLimits', [-1, 150, -5, 5, -10, 10], LIMITS),
    /** Degrees from the anatomical neutral: the wingLower joint's bend least and most, side turn least and most, twist least and most (a least past its most refused). @defaultValue [-1, 150, -5, 5, -5, 5] */
    wingLowerLimits: listSetting('wingLowerLimits', [-1, 150, -5, 5, -5, 5], LIMITS),
    /** Degrees from the anatomical neutral: the foreLegRoot joint's bend least and most, side turn least and most, twist least and most (a least past its most refused). @defaultValue [-60, 50, -10, 30, -20, 20] */
    foreLegRootLimits: listSetting('foreLegRootLimits', [-60, 50, -10, 30, -20, 20], LIMITS),
    /** Degrees from the anatomical neutral: the foreLegMiddle joint's bend least and most, side turn least and most, twist least and most (a least past its most refused). @defaultValue [10, 145, -5, 5, -20, 20] */
    foreLegMiddleLimits: listSetting('foreLegMiddleLimits', [10, 145, -5, 5, -20, 20], LIMITS),
    /** Degrees from the anatomical neutral: the foreLegLower joint's bend least and most, side turn least and most, twist least and most (a least past its most refused). @defaultValue [-15, 145, -10, 10, -5, 5] */
    foreLegLowerLimits: listSetting('foreLegLowerLimits', [-15, 145, -10, 10, -5, 5], LIMITS),
    /** Degrees from the anatomical neutral: the hindLegRoot joint's bend least and most, side turn least and most, twist least and most (a least past its most refused). @defaultValue [-50, 70, -15, 40, -20, 20] */
    hindLegRootLimits: listSetting('hindLegRootLimits', [-50, 70, -15, 40, -20, 20], LIMITS),
    /** Degrees from the anatomical neutral: the hindLegMiddle joint's bend least and most, side turn least and most, twist least and most (a least past its most refused). @defaultValue [10, 140, -5, 5, -10, 10] */
    hindLegMiddleLimits: listSetting('hindLegMiddleLimits', [10, 140, -5, 5, -10, 10], LIMITS),
    /** Degrees from the anatomical neutral: the hindLegLower joint's bend least and most, side turn least and most, twist least and most (a least past its most refused). @defaultValue [10, 140, -5, 5, -10, 10] */
    hindLegLowerLimits: listSetting('hindLegLowerLimits', [10, 140, -5, 5, -10, 10], LIMITS),
    /** The neck's share of the cervical bend, side turn and twist where a head holds the rest. @defaultValue [0.5, 0.6, 0.5] */
    neckShare: listSetting('neckShare', [0.5, 0.6, 0.5], SHARE),
    /** Degrees: the shoulder's swing cone fixed in the trunk — raised from hanging, forward of the frontal plane, its half angle toward overhead and hanging, across, and the circle's. @defaultValue [70, 40, 120, 95, 117] */
    shoulderCone: listSetting('shoulderCone', [70, 40, 120, 95, 117], [0, 180]),
    /** Degrees: how far inside its limits a rest pose is held. @defaultValue 1 */
    restMargin: numberSetting('restMargin', 1, [0, 10]),
    /** The share of the skeleton's size a part named no side may lie off the body's middle and stay unsided (a share, so a rig of any scale reads alike). @defaultValue 0.004 */
    middleShare: numberSetting('middleShare', 0.004, [0, 0.5]),
    /** The share of the skeleton's size under which a bone's direction leads no capsule and no twist. @defaultValue 0.004 */
    shortestBoneShare: numberSetting('shortestBoneShare', 0.004, [0, 0.5]),
    /** The share of the hip-to-ankle length the thigh takes. @defaultValue 0.5 */
    thighShare: numberSetting('thighShare', 0.5, [0.05, 0.95]),
    /** The share of the shoulder-to-wrist length the upper arm takes. @defaultValue 0.56 */
    upperArmShare: numberSetting('upperArmShare', 0.56, [0.05, 0.95]),
    /** Degrees off the vertical past which a leg's part is its foot. @defaultValue 25 */
    footTurn: numberSetting('footTurn', 25, [0, 90]),
    /** Degrees an arm's chain turns at its hand. @defaultValue 45 */
    handTurn: numberSetting('handTurn', 45, [0, 180]),
    /** The least share of the way along a limb a foot or a hand lies at. @defaultValue 0.7, SHARE */
    endReach: numberSetting('endReach', 0.7, SHARE),
    /** The least share along an arm a hand splitting into fingers lies at. @defaultValue 0.5, SHARE */
    splitReach: numberSetting('splitReach', 0.5, SHARE),
    /** The most share of the upper arm's reach across the chest a clavicle's joint lies at. @defaultValue 0.5, SHARE */
    clavicleMidline: numberSetting('clavicleMidline', 0.5, SHARE),
    /** The most share of the rest of the arm a clavicle is long. @defaultValue 0.5, SHARE */
    clavicleLength: numberSetting('clavicleLength', 0.5, SHARE),
    /** A creature: the share of the pelvis's height over the lowest joint a leg's lowest joint lies under. @defaultValue 0.25, SHARE */
    groundedShare: numberSetting('groundedShare', 0.25, SHARE),
    /** A creature: the share of its reach across a leg drops at least. @defaultValue 0.5 */
    legDrop: numberSetting('legDrop', 0.5, [0, 10]),
    /** A creature: the most chains on the ground at a meeting for its two lowest to be a pair of legs. @defaultValue 3 */
    groundChains: integerSetting('groundChains', 3, [2, 1000]),
    /** Degrees a limb's joint turns at rest to be bent. @defaultValue 1 */
    bentAngle: numberSetting('bentAngle', 1, [0, 45]),
    /** Metres: the size the merge is tried again at when no bone is large enough (Unreal's retry). @defaultValue 0.01 */
    retryBoneSize: numberSetting('retryBoneSize', 0.01, [0, 10]),
    /** The least sine of the angle between a part's twist axis and the way it bends for the two to name the axis it bends about. @defaultValue 0.3, SHARE */
    bendAcross: numberSetting('bendAcross', 0.3, SHARE),
    /** How many times as wide as it is thick a hand is at least for its vertices to tell its palm. @defaultValue 1.1 */
    palmFlatness: numberSetting('palmFlatness', 1.1, [1, 10]),
    /** Degrees: the most its chest leans off the vertical through its pelvis for a body to stand as a person. @defaultValue 45 */
    uprightAngle: numberSetting('uprightAngle', 45, [0, 90]),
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
  boneSnap?: number
  axialPercentile?: number
  lengthPercentile?: number
  solePercentile?: number
  minRadius?: number
  emptyRadius?: number
  referenceHeight?: number
  humanVolume?: number
  massShares?: readonly number[]
  spineLimits?: readonly number[]
  neckLimits?: readonly number[]
  upperArmLimits?: readonly number[]
  lowerArmLimits?: readonly number[]
  handLimits?: readonly number[]
  thighLimits?: readonly number[]
  calfLimits?: readonly number[]
  footLimits?: readonly number[]
  otherLimits?: readonly number[]
  tailLimits?: readonly number[]
  wingRootLimits?: readonly number[]
  wingMiddleLimits?: readonly number[]
  wingLowerLimits?: readonly number[]
  foreLegRootLimits?: readonly number[]
  foreLegMiddleLimits?: readonly number[]
  foreLegLowerLimits?: readonly number[]
  hindLegRootLimits?: readonly number[]
  hindLegMiddleLimits?: readonly number[]
  hindLegLowerLimits?: readonly number[]
  neckShare?: readonly number[]
  shoulderCone?: readonly number[]
  restMargin?: number
  middleShare?: number
  shortestBoneShare?: number
  thighShare?: number
  upperArmShare?: number
  footTurn?: number
  handTurn?: number
  endReach?: number
  splitReach?: number
  clavicleMidline?: number
  clavicleLength?: number
  groundedShare?: number
  legDrop?: number
  groundChains?: number
  bentAngle?: number
  retryBoneSize?: number
  bendAcross?: number
  palmFlatness?: number
  uprightAngle?: number
}

/** The job's `ragdoll`: `true` the defaults, `false` none, or the settings. */
export type RagdollOption = boolean | RagdollWire
