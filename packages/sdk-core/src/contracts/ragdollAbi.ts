/**
 * The ragdoll the compiler fits to a skinned model (`RagdollAsset`,
 * `../physics/ragdoll/ragdollAsset.ts`), written once as rules and read by the job's resolver
 * (`ragdollOptions.ts`), the options schema and the compiler's Rust
 * (`scripts/build/shared-rules/ragdoll.ts` prints them into `compiler/tables/ragdoll/abi.rs`):
 * a physics body of capsules and joints made at
 * compile time. The job field `ragdoll` is `true` or none (the
 * defaults), `false` (no ragdoll), or an object of the settings below, each left out for its
 * default. Lengths are in metres.
 *
 * - `minBoneSize`: the size, in metres, under which a bone's vertices join its parent's instead of
 *   making a part — the half diagonal of the box around its vertices in its frame, its small
 *   children's added (0.07 keeps the neck, the hands and the feet of an adult).
 * - `minWeldSize`: the size, in metres, under which a bone is passed over, neither a part nor
 *   joined to its parent: a helper with no vertex.
 * - `minVertices`: the fewest vertices a part holds; a bone weighted to fewer joins its parent.
 * - `vertexWeight`: which bones a vertex counts for — `dominant`, the bone of its largest weight,
 *   or `any`, every bone weighting it.
 * - `bodyForAll`: every bone with a vertex makes a part, none joined.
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
 * - `retryBoneSize`: the size, in metres, the merge is tried again at when no bone is large enough.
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
     *  added (default 0.07, which keeps an adult's neck, hands and feet).
     *  Takes a number from 0 to 10. @defaultValue 0.07 */
    minBoneSize: numberSetting('minBoneSize', 0.07, [0, 10]),
    /** The size, in metres, under which a bone is passed over, neither a part nor joined to its
     *  parent: a helper bone with no vertex (default 0.000001). Takes a
     *  number from 0 to 10. @defaultValue 0.000001 */
    minWeldSize: numberSetting('minWeldSize', 0.000001, [0, 10]),
    /** The fewest vertices a part holds; a bone weighted to fewer joins its parent (default 8).
     *  Takes a whole number from 1 to 1000000. @defaultValue 8 */
    minVertices: integerSetting('minVertices', 8, [1, 1000000]),
    /** Which bones a vertex counts for: 'dominant', the bone of its largest weight, or 'any', every
     *  bone weighting it (default 'dominant'). Takes one of 'dominant', 'any'.
     *  @defaultValue "dominant" */
    vertexWeight: choiceSetting('vertexWeight', 'dominant', RAGDOLL_VERTEX_WEIGHTS),
    /** Whether every bone with a vertex makes a part, none joined to its parent — fingers, toes,
     *  eyes and helper bones still give theirs away (default false).
     *  @defaultValue false */
    bodyForAll: flagSetting('bodyForAll', false),
    /** The share of a part's vertices its capsule's radius reaches around its axis, through the
     *  middle of their section: the skin held but for a few stray vertices, which never swell it,
     *  so a limb lying on the ground never sinks its skin into it (default 0.99). Takes a number
     *  from 0.5 to 1. @defaultValue 0.99 */
    radiusPercentile: numberSetting('radiusPercentile', 0.99, [0.5, 1]),
    /** The mass, in kilograms, of a body referenceHeight tall; a human body of height h — read from
     *  its skeleton, its shoulders' joints to its ankles' — weighs mass × (h / referenceHeight)³,
     *  its segments sharing it by massShares (a segment's share by its parts' volumes); any other
     *  body weighs its capsules' volume at mass / humanVolume (default 75). Takes a number from
     *  0.001 to 100000. @defaultValue 75 */
    mass: numberSetting('mass', 75, [0.001, 100000]),
    /** How far, in degrees, a part's vertices' principal axis may lie from its bone toward its
     *  child for its capsule to follow the bone. Takes a number from 0 to 90. @defaultValue 30 */
    boneSnap: numberSetting('boneSnap', 30, [0, 90]),
    /** The share of a part's vertices its capsule's extent along its axis and across it covers from
     *  each end. Takes a number from 0.5 to 1. @defaultValue 0.99 */
    axialPercentile: numberSetting('axialPercentile', 0.99, [0.5, 1]),
    /** The share of a part's vertices within its capsule's radius the capsule's length holds, so a
     *  cap never reaches past the joint. Takes a number from 0.5 to 1. @defaultValue 0.9 */
    lengthPercentile: numberSetting('lengthPercentile', 0.9, [0.5, 1]),
    /** The share of a foot's vertices above the point its capsule rests on, its sole. Takes a
     *  number from 0.5 to 1. @defaultValue 0.99 */
    solePercentile: numberSetting('solePercentile', 0.99, [0.5, 1]),
    /** The narrowest capsule, in metres. Takes a number from 0.0001 to 1. @defaultValue 0.005 */
    minRadius: numberSetting('minRadius', 0.005, [0.0001, 1]),
    /** The radius of a part holding no vertex, a sphere on its children's joints, as a share of its
     *  narrowest child's. Takes a number from 0.01 to 1. @defaultValue 0.5 */
    emptyRadius: numberSetting('emptyRadius', 0.5, [0.01, 1]),
    /** The height, in metres, the mass is the mass of. Takes a number from 0.01 to 100.
     *  @defaultValue 1.8 */
    referenceHeight: numberSetting('referenceHeight', 1.8, [0.01, 100]),
    /** The volume, in cubic metres, of a body of the mass at a human's density: a body of no human
     *  part weighs its capsules' volume at mass / humanVolume. Takes a number from 0.000001 to
     *  1000. @defaultValue 0.075 */
    humanVolume: numberSetting('humanVolume', 0.075, [0.000001, 1000]),
    /** Each human segment's share of the body's mass: trunk, head and neck, upper arm, forearm,
     *  hand, thigh, shank, foot (Winter's table 4.1), each above 0. Takes an array of 8 finite
     *  numbers, each from 0 to 1. @defaultValue [0.497, 0.081, 0.028, 0.016, 0.006, 0.1, 0.0465,
     *  0.0145] */
    massShares: listSetting(
      'massShares',
      [0.497, 0.081, 0.028, 0.016, 0.006, 0.1, 0.0465, 0.0145],
      SHARE,
    ),
    /** The range of motion of the spine and chest parts, shared among them, in degrees from the
     *  anatomical neutral: the bend least and most, the side turn least and most, the twist least
     *  and most, each least at most its most. Takes an array of 6 finite numbers, each from -180 to
     *  180. @defaultValue [-25, 80, -35, 35, -45, 45] */
    spineLimits: listSetting('spineLimits', [-25, 80, -35, 35, -45, 45], LIMITS),
    /** The range of motion of the neck and the head, neckShare splitting it, in degrees from the
     *  anatomical neutral: the bend least and most, the side turn least and most, the twist least
     *  and most, each least at most its most. Takes an array of 6 finite numbers, each from -180 to
     *  180. @defaultValue [-60, 50, -45, 45, -80, 80] */
    neckLimits: listSetting('neckLimits', [-60, 50, -45, 45, -80, 80], LIMITS),
    /** The range of motion of an upper arm, in degrees from the anatomical neutral: the bend least
     *  and most, the side turn least and most, the twist least and most, each least at most its
     *  most. Takes an array of 6 finite numbers, each from -180 to 180. @defaultValue [-50, 180,
     *  -45, 180, -90, 70] */
    upperArmLimits: listSetting('upperArmLimits', [-50, 180, -45, 180, -90, 70], LIMITS),
    /** The range of motion of a forearm, in degrees from the anatomical neutral: the bend least and
     *  most, the side turn least and most, the twist least and most, each least at most its most.
     *  Takes an array of 6 finite numbers, each from -180 to 180. @defaultValue [-3, 145, -5, 5,
     *  -80, 80] */
    lowerArmLimits: listSetting('lowerArmLimits', [-3, 145, -5, 5, -80, 80], LIMITS),
    /** The range of motion of a hand, in degrees from the anatomical neutral: the bend least and
     *  most, the side turn least and most, the twist least and most, each least at most its most.
     *  Takes an array of 6 finite numbers, each from -180 to 180. @defaultValue [-75, 75, -25, 25,
     *  -5, 5] */
    handLimits: listSetting('handLimits', [-75, 75, -25, 25, -5, 5], LIMITS),
    /** The range of motion of a thigh, in degrees from the anatomical neutral: the bend least and
     *  most, the side turn least and most, the twist least and most, each least at most its most.
     *  Takes an array of 6 finite numbers, each from -180 to 180. @defaultValue [-30, 120, -30, 45,
     *  -40, 40] */
    thighLimits: listSetting('thighLimits', [-30, 120, -30, 45, -40, 40], LIMITS),
    /** The range of motion of a shank, in degrees from the anatomical neutral: the bend least and
     *  most, the side turn least and most, the twist least and most, each least at most its most.
     *  Takes an array of 6 finite numbers, each from -180 to 180. @defaultValue [-3, 140, -5, 5,
     *  -10, 10] */
    calfLimits: listSetting('calfLimits', [-3, 140, -5, 5, -10, 10], LIMITS),
    /** The range of motion of a foot, in degrees from the anatomical neutral: the bend least and
     *  most, the side turn least and most, the twist least and most, each least at most its most.
     *  Takes an array of 6 finite numbers, each from -180 to 180. @defaultValue [-50, 20, -20, 10,
     *  -15, 35] */
    footLimits: listSetting('footLimits', [-50, 20, -20, 10, -15, 35], LIMITS),
    /** The range of motion of a pelvis that is no root, or of a part of no role, in degrees from
     *  the anatomical neutral: the bend least and most, the side turn least and most, the twist
     *  least and most, each least at most its most. Takes an array of 6 finite numbers, each from
     *  -180 to 180. @defaultValue [-30, 30, -30, 30, -15, 15] */
    otherLimits: listSetting('otherLimits', [-30, 30, -30, 30, -15, 15], LIMITS),
    /** The range of motion of each part of a creature's tail, in degrees from the anatomical
     *  neutral: the bend least and most, the side turn least and most, the twist least and most,
     *  each least at most its most. Takes an array of 6 finite numbers, each from -180 to 180.
     *  @defaultValue [-30, 30, -30, 30, -10, 10] */
    tailLimits: listSetting('tailLimits', [-30, 30, -30, 30, -10, 10], LIMITS),
    /** The range of motion of a wing's shoulder, in degrees from the anatomical neutral: the bend
     *  least and most, the side turn least and most, the twist least and most, each least at most
     *  its most. Takes an array of 6 finite numbers, each from -180 to 180. @defaultValue [-60, 80,
     *  -45, 45, -40, 40] */
    wingRootLimits: listSetting('wingRootLimits', [-60, 80, -45, 45, -40, 40], LIMITS),
    /** The range of motion of a wing's elbow, in degrees from the anatomical neutral: the bend
     *  least and most, the side turn least and most, the twist least and most, each least at most
     *  its most. Takes an array of 6 finite numbers, each from -180 to 180. @defaultValue [-1, 150,
     *  -5, 5, -10, 10] */
    wingMiddleLimits: listSetting('wingMiddleLimits', [-1, 150, -5, 5, -10, 10], LIMITS),
    /** The range of motion of a wing's wrist, in degrees from the anatomical neutral: the bend
     *  least and most, the side turn least and most, the twist least and most, each least at most
     *  its most. Takes an array of 6 finite numbers, each from -180 to 180. @defaultValue [-1, 150,
     *  -5, 5, -5, 5] */
    wingLowerLimits: listSetting('wingLowerLimits', [-1, 150, -5, 5, -5, 5], LIMITS),
    /** The range of motion of a fore leg's shoulder, in degrees from the anatomical neutral: the
     *  bend least and most, the side turn least and most, the twist least and most, each least at
     *  most its most. Takes an array of 6 finite numbers, each from -180 to 180. @defaultValue
     *  [-60, 50, -10, 30, -20, 20] */
    foreLegRootLimits: listSetting('foreLegRootLimits', [-60, 50, -10, 30, -20, 20], LIMITS),
    /** The range of motion of a fore leg's elbow, in degrees from the anatomical neutral: the bend
     *  least and most, the side turn least and most, the twist least and most, each least at most
     *  its most. Takes an array of 6 finite numbers, each from -180 to 180. @defaultValue [10, 145,
     *  -5, 5, -20, 20] */
    foreLegMiddleLimits: listSetting('foreLegMiddleLimits', [10, 145, -5, 5, -20, 20], LIMITS),
    /** The range of motion of a fore leg's carpus, in degrees from the anatomical neutral: the bend
     *  least and most, the side turn least and most, the twist least and most, each least at most
     *  its most. Takes an array of 6 finite numbers, each from -180 to 180. @defaultValue [-15,
     *  145, -10, 10, -5, 5] */
    foreLegLowerLimits: listSetting('foreLegLowerLimits', [-15, 145, -10, 10, -5, 5], LIMITS),
    /** The range of motion of a hind leg's hip, in degrees from the anatomical neutral: the bend
     *  least and most, the side turn least and most, the twist least and most, each least at most
     *  its most. Takes an array of 6 finite numbers, each from -180 to 180. @defaultValue [-50, 70,
     *  -15, 40, -20, 20] */
    hindLegRootLimits: listSetting('hindLegRootLimits', [-50, 70, -15, 40, -20, 20], LIMITS),
    /** The range of motion of a hind leg's stifle, in degrees from the anatomical neutral: the bend
     *  least and most, the side turn least and most, the twist least and most, each least at most
     *  its most. Takes an array of 6 finite numbers, each from -180 to 180. @defaultValue [10, 140,
     *  -5, 5, -10, 10] */
    hindLegMiddleLimits: listSetting('hindLegMiddleLimits', [10, 140, -5, 5, -10, 10], LIMITS),
    /** The range of motion of a hind leg's hock, in degrees from the anatomical neutral: the bend
     *  least and most, the side turn least and most, the twist least and most, each least at most
     *  its most. Takes an array of 6 finite numbers, each from -180 to 180. @defaultValue [10, 140,
     *  -5, 5, -10, 10] */
    hindLegLowerLimits: listSetting('hindLegLowerLimits', [10, 140, -5, 5, -10, 10], LIMITS),
    /** The neck's share of the cervical bend, side turn and twist where a head holds the rest.
     *  Takes an array of 3 finite numbers, each from 0 to 1. @defaultValue [0.5, 0.6, 0.5] */
    neckShare: listSetting('neckShare', [0.5, 0.6, 0.5], SHARE),
    /** The shoulder's swing cone fixed in the trunk, in degrees: raised from hanging, forward of
     *  the frontal plane, its half angle toward overhead and hanging, across the body, and the
     *  circle's where no ellipse fits. Takes an array of 5 finite numbers, each from 0 to 180.
     *  @defaultValue [70, 40, 120, 95, 117] */
    shoulderCone: listSetting('shoulderCone', [70, 40, 120, 95, 117], [0, 180]),
    /** How far, in degrees, inside its limits a rest pose is held. Takes a number from 0 to 10.
     *  @defaultValue 1 */
    restMargin: numberSetting('restMargin', 1, [0, 10]),
    /** How far a part named no side may lie off the body's middle and stay unsided, a share of the
     *  skeleton's size (the diagonal of the box around its bones' origins), so a rig of any scale
     *  sides alike. Takes a number from 0 to 0.5. @defaultValue 0.004 */
    middleShare: numberSetting('middleShare', 0.004, [0, 0.5]),
    /** The shortest bone whose direction leads a capsule and a twist, a share of the skeleton's
     *  size, so a rig of any scale leads alike. Takes a number from 0 to 0.5. @defaultValue
     *  0.004 */
    shortestBoneShare: numberSetting('shortestBoneShare', 0.004, [0, 0.5]),
    /** The share of the hip-to-ankle length the thigh takes. Takes a number from 0.05 to 0.95.
     *  @defaultValue 0.5 */
    thighShare: numberSetting('thighShare', 0.5, [0.05, 0.95]),
    /** The share of the shoulder-to-wrist length the upper arm takes. Takes a number from 0.05 to
     *  0.95. @defaultValue 0.56 */
    upperArmShare: numberSetting('upperArmShare', 0.56, [0.05, 0.95]),
    /** How far, in degrees, off the vertical a leg's part turns to be its foot. Takes a number from
     *  0 to 90. @defaultValue 25 */
    footTurn: numberSetting('footTurn', 25, [0, 90]),
    /** How far, in degrees, an arm's chain turns at its hand. Takes a number from 0 to 180.
     *  @defaultValue 45 */
    handTurn: numberSetting('handTurn', 45, [0, 180]),
    /** The least share of the way along a limb a foot or a hand lies at. Takes a number from 0 to
     *  1. @defaultValue 0.7 */
    endReach: numberSetting('endReach', 0.7, SHARE),
    /** The least share of the way along an arm a hand splitting into fingers lies at. Takes a
     *  number from 0 to 1. @defaultValue 0.5 */
    splitReach: numberSetting('splitReach', 0.5, SHARE),
    /** The most share of the upper arm's reach across the chest a clavicle's joint lies at. Takes a
     *  number from 0 to 1. @defaultValue 0.5 */
    clavicleMidline: numberSetting('clavicleMidline', 0.5, SHARE),
    /** The most share of the rest of the arm a clavicle is long. Takes a number from 0 to 1.
     *  @defaultValue 0.5 */
    clavicleLength: numberSetting('clavicleLength', 0.5, SHARE),
    /** How near the ground a creature's leg reaches: a share of its pelvis's height over its lowest
     *  joint. Takes a number from 0 to 1. @defaultValue 0.25 */
    groundedShare: numberSetting('groundedShare', 0.25, SHARE),
    /** How far a creature's leg drops from its first joint at least, a share of how far it reaches
     *  across. Takes a number from 0 to 10. @defaultValue 0.5 */
    legDrop: numberSetting('legDrop', 0.5, [0, 10]),
    /** The most chains standing on the ground at a meeting for its two lowest to be a pair of legs.
     *  Takes a whole number from 2 to 1000. @defaultValue 3 */
    groundChains: integerSetting('groundChains', 3, [2, 1000]),
    /** How far, in degrees, a creature's limb's joint turns at rest to be bent. Takes a number from
     *  0 to 45. @defaultValue 1 */
    bentAngle: numberSetting('bentAngle', 1, [0, 45]),
    /** The size, in metres, the merge is tried again at when no bone is large enough.
     *  Takes a number from 0 to 10. @defaultValue 0.01 */
    retryBoneSize: numberSetting('retryBoneSize', 0.01, [0, 10]),
    /** The least sine of the angle between a part's twist axis and the way it bends for the two to
     *  name the axis it bends about; under it, the body's left across its twist axis. Takes a
     *  number from 0 to 1. @defaultValue 0.3 */
    bendAcross: numberSetting('bendAcross', 0.3, SHARE),
    /** How many times as wide as it is thick across its bone a hand is at least for its vertices to
     *  tell its palm, toward which it bends. Takes a number from 1 to 10. @defaultValue 1.1 */
    palmFlatness: numberSetting('palmFlatness', 1.1, [1, 10]),
    /** How far, in degrees, a chest may lean off the vertical through the pelvis for a body to
     *  stand as a person; past it, a tree of a person's limbs is read as a creature's. Takes a
     *  number from 0 to 90. @defaultValue 45 */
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
  /** How far, in degrees, a part's vertices' principal axis may lie from its bone toward its child
   *  for its capsule to follow the bone; 30 by default. */
  boneSnap?: number
  /** The share of a part's vertices its capsule's extent along its axis and across it covers from
   *  each end, from 0.5 to 1; 0.99 by default. */
  axialPercentile?: number
  /** The share of a part's vertices within its capsule's radius that the capsule's length holds,
   *  from 0.5 to 1; 0.9 by default. */
  lengthPercentile?: number
  /** The share of a foot's vertices above the point its capsule rests on, its sole, from 0.5 to 1;
   *  0.99 by default. */
  solePercentile?: number
  /** The narrowest capsule, in metres, from 0.0001 to 1; 0.005 by default. */
  minRadius?: number
  /** The radius of a part holding no vertex, as a share of its narrowest child's, from 0.01 to 1;
   *  0.5 by default. */
  emptyRadius?: number
  /** The height, in metres, the mass is the mass of, from 0.01 to 100; 1.8 by default. */
  referenceHeight?: number
  /** The volume, in cubic metres, of a body of the mass at a human's density; 0.075 by default. */
  humanVolume?: number
  /** Each human segment's share of the body's mass, eight numbers from 0 to 1: trunk, head and
   *  neck, upper arm, forearm, hand, thigh, shank, foot. */
  massShares?: readonly number[]
  /** The range of motion of the spine and chest parts, shared among them, in degrees from the
   *  anatomical neutral: the bend, side turn and twist, each least then most. Six numbers from -180
   *  to 180; [-25, 80, -35, 35, -45, 45] by default. */
  spineLimits?: readonly number[]
  /** The range of motion of the neck and the head, in degrees from the anatomical neutral: the
   *  bend, side turn and twist, each least then most. Six numbers from -180 to 180; [-60, 50, -45,
   *  45, -80, 80] by default. */
  neckLimits?: readonly number[]
  /** The range of motion of an upper arm, in degrees from the anatomical neutral: the bend, side
   *  turn and twist, each least then most. Six numbers from -180 to 180; [-50, 180, -45, 180, -90,
   *  70] by default. */
  upperArmLimits?: readonly number[]
  /** The range of motion of a forearm, in degrees from the anatomical neutral: the bend, side turn
   *  and twist, each least then most. Six numbers from -180 to 180; [-3, 145, -5, 5, -80, 80] by
   *  default. */
  lowerArmLimits?: readonly number[]
  /** The range of motion of a hand, in degrees from the anatomical neutral: the bend, side turn and
   *  twist, each least then most. Six numbers from -180 to 180; [-75, 75, -25, 25, -5, 5] by
   *  default. */
  handLimits?: readonly number[]
  /** The range of motion of a thigh, in degrees from the anatomical neutral: the bend, side turn
   *  and twist, each least then most. Six numbers from -180 to 180; [-30, 120, -30, 45, -40, 40] by
   *  default. */
  thighLimits?: readonly number[]
  /** The range of motion of a shank, in degrees from the anatomical neutral: the bend, side turn
   *  and twist, each least then most. Six numbers from -180 to 180; [-3, 140, -5, 5, -10, 10] by
   *  default. */
  calfLimits?: readonly number[]
  /** The range of motion of a foot, in degrees from the anatomical neutral: the bend, side turn and
   *  twist, each least then most. Six numbers from -180 to 180; [-50, 20, -20, 10, -15, 35] by
   *  default. */
  footLimits?: readonly number[]
  /** The range of motion of a pelvis that is no root, or of a part of no role, in degrees from the
   *  anatomical neutral: the bend, side turn and twist, each least then most. Six numbers from -180
   *  to 180; [-30, 30, -30, 30, -15, 15] by default. */
  otherLimits?: readonly number[]
  /** The range of motion of each part of a creature's tail, in degrees from the anatomical neutral:
   *  the bend, side turn and twist, each least then most. Six numbers from -180 to 180; [-30, 30,
   *  -30, 30, -10, 10] by default. */
  tailLimits?: readonly number[]
  /** The range of motion of a wing's shoulder, in degrees from the anatomical neutral: the bend,
   *  side turn and twist, each least then most. Six numbers from -180 to 180; [-60, 80, -45, 45,
   *  -40, 40] by default. */
  wingRootLimits?: readonly number[]
  /** The range of motion of a wing's elbow, in degrees from the anatomical neutral: the bend, side
   *  turn and twist, each least then most. Six numbers from -180 to 180; [-1, 150, -5, 5, -10, 10]
   *  by default. */
  wingMiddleLimits?: readonly number[]
  /** The range of motion of a wing's wrist, in degrees from the anatomical neutral: the bend, side
   *  turn and twist, each least then most. Six numbers from -180 to 180; [-1, 150, -5, 5, -5, 5] by
   *  default. */
  wingLowerLimits?: readonly number[]
  /** The range of motion of a fore leg's shoulder, in degrees from the anatomical neutral: the
   *  bend, side turn and twist, each least then most. Six numbers from -180 to 180; [-60, 50, -10,
   *  30, -20, 20] by default. */
  foreLegRootLimits?: readonly number[]
  /** The range of motion of a fore leg's elbow, in degrees from the anatomical neutral: the bend,
   *  side turn and twist, each least then most. Six numbers from -180 to 180; [10, 145, -5, 5, -20,
   *  20] by default. */
  foreLegMiddleLimits?: readonly number[]
  /** The range of motion of a fore leg's carpus, in degrees from the anatomical neutral: the bend,
   *  side turn and twist, each least then most. Six numbers from -180 to 180; [-15, 145, -10, 10,
   *  -5, 5] by default. */
  foreLegLowerLimits?: readonly number[]
  /** The range of motion of a hind leg's hip, in degrees from the anatomical neutral: the bend,
   *  side turn and twist, each least then most. Six numbers from -180 to 180; [-50, 70, -15, 40,
   *  -20, 20] by default. */
  hindLegRootLimits?: readonly number[]
  /** The range of motion of a hind leg's stifle, in degrees from the anatomical neutral: the bend,
   *  side turn and twist, each least then most. Six numbers from -180 to 180; [10, 140, -5, 5, -10,
   *  10] by default. */
  hindLegMiddleLimits?: readonly number[]
  /** The range of motion of a hind leg's hock, in degrees from the anatomical neutral: the bend,
   *  side turn and twist, each least then most. Six numbers from -180 to 180; [10, 140, -5, 5, -10,
   *  10] by default. */
  hindLegLowerLimits?: readonly number[]
  /** The neck's share of the cervical bend, side turn and twist where a head holds the rest, three
   *  numbers from 0 to 1; [0.5, 0.6, 0.5] by default. */
  neckShare?: readonly number[]
  /** The shoulder's swing cone fixed in the trunk, five angles in degrees from 0 to 180; [70, 40,
   *  120, 95, 117] by default. */
  shoulderCone?: readonly number[]
  /** How far, in degrees, inside its limits a rest pose is held, from 0 to 10; 1 by default. */
  restMargin?: number
  /** How far a part named no side may lie off the body's middle and stay unsided, a share of the
   *  skeleton's size, from 0 to 0.5; 0.004 by default. */
  middleShare?: number
  /** The shortest bone whose direction leads a capsule and a twist, a share of the skeleton's size,
   *  from 0 to 0.5; 0.004 by default. */
  shortestBoneShare?: number
  /** The share of the hip-to-ankle length the thigh takes, from 0.05 to 0.95; 0.5 by default. */
  thighShare?: number
  /** The share of the shoulder-to-wrist length the upper arm takes, from 0.05 to 0.95; 0.56 by
   *  default. */
  upperArmShare?: number
  /** How far, in degrees, off the vertical a leg's part turns to be its foot, from 0 to 90; 25 by
   *  default. */
  footTurn?: number
  /** How far, in degrees, an arm's chain turns at its hand, from 0 to 180; 45 by default. */
  handTurn?: number
  /** The least share of the way along a limb a foot or a hand lies at, from 0 to 1; 0.7 by default. */
  endReach?: number
  /** The least share of the way along an arm a hand splitting into fingers lies at, from 0 to 1;
   *  0.5 by default. */
  splitReach?: number
  /** The most share of the upper arm's reach across the chest a clavicle's joint lies at, from 0 to
   *  1; 0.5 by default. */
  clavicleMidline?: number
  /** The most share of the rest of the arm a clavicle is long, from 0 to 1; 0.5 by default. */
  clavicleLength?: number
  /** How near the ground a creature's leg reaches, a share of its pelvis's height over its lowest
   *  joint, from 0 to 1; 0.25 by default. */
  groundedShare?: number
  /** How far a creature's leg drops from its first joint at least, a share of how far it reaches
   *  across, from 0 to 10; 0.5 by default. */
  legDrop?: number
  /** The most chains standing on the ground at a meeting for its two lowest to be a pair of legs, a
   *  whole number from 2 to 1000; 3 by default. */
  groundChains?: number
  /** How far, in degrees, a creature's limb's joint turns at rest to be bent, from 0 to 45; 1 by
   *  default. */
  bentAngle?: number
  /** The size, in metres, the merge is tried again at when no bone is large enough, from 0 to 10;
   *  0.01 by default. */
  retryBoneSize?: number
  /** The least sine of the angle between a part's twist axis and the way it bends for the two to
   *  name the axis it bends about, from 0 to 1; 0.3 by default. */
  bendAcross?: number
  /** How many times as wide as it is thick across its bone a hand is at least for its vertices to
   *  tell its palm, from 1 to 10; 1.1 by default. */
  palmFlatness?: number
  /** How far, in degrees, a chest may lean off the vertical through the pelvis for a body to stand
   *  as a person, from 0 to 90; 45 by default. */
  uprightAngle?: number
}

/** The job's `ragdoll`: `true` the defaults, `false` none, or the settings. */
export type RagdollOption = boolean | RagdollWire
