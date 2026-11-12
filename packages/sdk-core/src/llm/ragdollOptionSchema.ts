import { RAGDOLL_RULES as rules, type RagdollWire } from '../contracts/ragdollAbi.ts'
import type { SettingRule } from '../contracts/settingRules.ts'
import { ruleSchema, withUnits } from './schemaParts.ts'
import type { JsonSchemaProperty } from './types.ts'

/** The settings of the ragdoll (`ragdollOptions.ts`) the job names how the bones make parts and
 *  how heavy the body is by. Each one's kind and bounds are its rule's (`RAGDOLL_RULES`); Unreal's
 *  lengths are in centimetres, ours in metres. */
const named: Record<NamedField, JsonSchemaProperty> = /* @__PURE__ */ (() => ({
  minBoneSize: ruleSchema(
    rules.minBoneSize,
    `The size, in metres, under which a bone's vertices join its parent's instead of making a part: the half diagonal of the box around its vertices in its frame, its small children's added (Unreal's MinBoneSize; default ${rules.minBoneSize.default}, which keeps an adult's neck, hands and feet).`,
  ),
  minWeldSize: ruleSchema(
    rules.minWeldSize,
    `The size, in metres, under which a bone is passed over, neither a part nor joined to its parent: a helper bone with no vertex (Unreal's MinWeldSize; default ${rules.minWeldSize.default}).`,
  ),
  minVertices: ruleSchema(
    rules.minVertices,
    `The fewest vertices a part holds; a bone weighted to fewer joins its parent (default ${rules.minVertices.default}).`,
  ),
  vertexWeight: ruleSchema(
    rules.vertexWeight,
    `Which bones a vertex counts for: 'dominant', the bone of its largest weight, or 'any', every bone weighting it (Unreal's VertWeight; default '${rules.vertexWeight.default}').`,
  ),
  bodyForAll: ruleSchema(
    rules.bodyForAll,
    `Whether every bone with a vertex makes a part, none joined to its parent — fingers, toes, eyes and helper bones still give theirs away (Unreal's bBodyForAll; default ${rules.bodyForAll.default}).`,
  ),
  radiusPercentile: ruleSchema(
    rules.radiusPercentile,
    `The share of a part's vertices its capsule's radius reaches around its axis, through the middle of their section: the skin held but for a few stray vertices, which never swell it, so a limb lying on the ground never sinks its skin into it (default ${rules.radiusPercentile.default}).`,
  ),
  mass: ruleSchema(
    rules.mass,
    `The mass, in kilograms, of a body referenceHeight tall; a human body of height h — read from its skeleton, its shoulders' joints to its ankles' — weighs mass × (h / referenceHeight)³, its segments sharing it by massShares (a segment's share by its parts' volumes); any other body weighs its capsules' volume at mass / humanVolume (default ${rules.mass.default}).`,
  ),
}))()

/** The settings the job names how the bones make parts and how heavy the body is by. */
type NamedField =
  | 'minBoneSize'
  | 'minWeldSize'
  | 'minVertices'
  | 'vertexWeight'
  | 'bodyForAll'
  | 'radiusPercentile'
  | 'mass'
/** The settings the fit's laws read, beside those. */
type LawField = Exclude<keyof RagdollWire, NamedField>

/** What a joint's six bounds are. */
const LIMITS =
  'in degrees from the anatomical neutral: the bend least and most, the side turn least and most, the twist least and most, each least at most its most'

/** What each number of the fit's laws is, in one sentence (`ragdollAbi.ts`). */
const LAWS: Readonly<Record<LawField, string>> = {
  boneSnap:
    "How far, in degrees, a part's vertices' principal axis may lie from its bone toward its child for its capsule to follow the bone",
  axialPercentile:
    "The share of a part's vertices its capsule's extent along its axis and across it covers from each end",
  lengthPercentile:
    "The share of a part's vertices within its capsule's radius the capsule's length holds, so a cap never reaches past the joint",
  solePercentile: "The share of a foot's vertices above the point its capsule rests on, its sole",
  minRadius: 'The narrowest capsule, in metres',
  emptyRadius:
    "The radius of a part holding no vertex, a sphere on its children's joints, as a share of its narrowest child's",
  referenceHeight: 'The height, in metres, the mass is the mass of',
  humanVolume:
    "The volume, in cubic metres, of a body of the mass at a human's density: a body of no human part weighs its capsules' volume at mass / humanVolume",
  massShares:
    "Each human segment's share of the body's mass: trunk, head and neck, upper arm, forearm, hand, thigh, shank, foot (Winter's table 4.1), each above 0",
  spineLimits: `The range of motion of the spine and chest parts, shared among them, ${LIMITS}`,
  neckLimits: `The range of motion of the neck and the head, neckShare splitting it, ${LIMITS}`,
  upperArmLimits: `The range of motion of an upper arm, ${LIMITS}`,
  lowerArmLimits: `The range of motion of a forearm, ${LIMITS}`,
  handLimits: `The range of motion of a hand, ${LIMITS}`,
  thighLimits: `The range of motion of a thigh, ${LIMITS}`,
  calfLimits: `The range of motion of a shank, ${LIMITS}`,
  footLimits: `The range of motion of a foot, ${LIMITS}`,
  otherLimits: `The range of motion of a pelvis that is no root, or of a part of no role, ${LIMITS}`,
  tailLimits: `The range of motion of each part of a creature's tail, ${LIMITS}`,
  wingRootLimits: `The range of motion of a wing's shoulder, ${LIMITS}`,
  wingMiddleLimits: `The range of motion of a wing's elbow, ${LIMITS}`,
  wingLowerLimits: `The range of motion of a wing's wrist, ${LIMITS}`,
  foreLegRootLimits: `The range of motion of a fore leg's shoulder, ${LIMITS}`,
  foreLegMiddleLimits: `The range of motion of a fore leg's elbow, ${LIMITS}`,
  foreLegLowerLimits: `The range of motion of a fore leg's carpus, ${LIMITS}`,
  hindLegRootLimits: `The range of motion of a hind leg's hip, ${LIMITS}`,
  hindLegMiddleLimits: `The range of motion of a hind leg's stifle, ${LIMITS}`,
  hindLegLowerLimits: `The range of motion of a hind leg's hock, ${LIMITS}`,
  neckShare:
    "The neck's share of the cervical bend, side turn and twist where a head holds the rest",
  shoulderCone:
    "The shoulder's swing cone fixed in the trunk, in degrees: raised from hanging, forward of the frontal plane, its half angle toward overhead and hanging, across the body, and the circle's where no ellipse fits",
  restMargin: 'How far, in degrees, inside its limits a rest pose is held',
  middleShare:
    "How far a part named no side may lie off the body's middle and stay unsided, a share of the skeleton's size (the diagonal of the box around its bones' origins), so a rig of any scale sides alike",
  shortestBoneShare:
    "The shortest bone whose direction leads a capsule and a twist, a share of the skeleton's size, so a rig of any scale leads alike",
  thighShare: 'The share of the hip-to-ankle length the thigh takes',
  upperArmShare: 'The share of the shoulder-to-wrist length the upper arm takes',
  footTurn: "How far, in degrees, off the vertical a leg's part turns to be its foot",
  handTurn: "How far, in degrees, an arm's chain turns at its hand",
  endReach: 'The least share of the way along a limb a foot or a hand lies at',
  splitReach: 'The least share of the way along an arm a hand splitting into fingers lies at',
  clavicleMidline:
    "The most share of the upper arm's reach across the chest a clavicle's joint lies at",
  clavicleLength: 'The most share of the rest of the arm a clavicle is long',
  groundedShare:
    "How near the ground a creature's leg reaches: a share of its pelvis's height over its lowest joint",
  legDrop:
    "How far a creature's leg drops from its first joint at least, a share of how far it reaches across",
  groundChains:
    'The most chains standing on the ground at a meeting for its two lowest to be a pair of legs',
  bentAngle: "How far, in degrees, a creature's limb's joint turns at rest to be bent",
  retryBoneSize:
    "The size, in metres, the merge is tried again at when no bone is large enough (Unreal's retry)",
  bendAcross:
    "The least sine of the angle between a part's twist axis and the way it bends for the two to name the axis it bends about; under it, the body's left across its twist axis",
  palmFlatness:
    'How many times as wide as it is thick across its bone a hand is at least for its vertices to tell its palm, toward which it bends',
  uprightAngle:
    "How far, in degrees, a chest may lean off the vertical through the pelvis for a body to stand as a person; past it, a tree of a person's limbs is read as a creature's",
}

/** The schema of each number of the fit's laws, from its rule and its sentence in `meanings`, its
 *  default told. */
const lawProperties = (
  rules: Readonly<Record<LawField, SettingRule>>,
  meanings: Readonly<Record<LawField, string>>,
) =>
  Object.fromEntries(
    (Object.keys(meanings) as LawField[]).map((field) => [
      field,
      ruleSchema(
        rules[field],
        `${meanings[field]} (default ${JSON.stringify(rules[field].default)}).`,
      ),
    ]),
  ) as Record<LawField, JsonSchemaProperty>

/** Every setting of the ragdoll: those it is named by, then its laws' numbers. */
const settings: Record<keyof RagdollWire, JsonSchemaProperty> = /* @__PURE__ */ (() => ({
  ...named,
  ...lawProperties(rules, LAWS),
}))()

/** The `ragdoll` option of the settings `properties`. */
const optionOf = (properties: Record<string, JsonSchemaProperty>): JsonSchemaProperty => ({
  description:
    "The ragdoll fitted to a skinned model, as Unreal's Create Physics Asset makes one: a capsule for each bone that counts, its joint to its parent part with limits by its role (pelvis, spine, chest, neck, head, arms, legs), and its mass, which the runtime reads as model.skeleton.ragdoll. true or none fits it with every default, false fits none, an object names the settings it changes.",
  anyOf: [
    { type: 'boolean', description: 'true fits it with every default, false fits none.' },
    { type: 'object', description: 'The settings.', properties },
  ],
})

/** The job's `ragdoll` option (`ragdollOptions.ts`, `resolveRagdoll`): the ragdoll a compile fits,
 *  where `RAGDOLL_SCHEMA` (`ragdollSchema.ts`) describes the runtime's. A tool's parameter, plain
 *  JSON Schema. */
export const ragdollOption: JsonSchemaProperty = /* @__PURE__ */ (() => optionOf(settings))()

/** The same option as a form reads it (`RAGDOLL_SCHEMA.fit.ragdoll`): each number counted in a
 *  unit marked it, as Unreal's `meta=(Units=…)` — the sizes in metres, the mass in kilograms, the
 *  angles and the joints' bounds in degrees; a share and a count none, and the human volume none,
 *  cubic metres having no `EUnit`, its sentence naming them. */
export const ragdollFormOption: JsonSchemaProperty = /* @__PURE__ */ (() =>
  optionOf(
    withUnits(settings, {
      minBoneSize: 'metres',
      minWeldSize: 'metres',
      mass: 'kilograms',
      minRadius: 'metres',
      referenceHeight: 'metres',
      retryBoneSize: 'metres',
      boneSnap: 'degrees',
      restMargin: 'degrees',
      footTurn: 'degrees',
      handTurn: 'degrees',
      bentAngle: 'degrees',
      uprightAngle: 'degrees',
      shoulderCone: 'degrees',
      ...Object.fromEntries(
        Object.keys(settings)
          .filter((field) => field.endsWith('Limits'))
          .map((field) => [field, 'degrees' as const]),
      ),
    }),
  ))()
