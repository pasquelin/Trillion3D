import { RAGDOLL_RULES as rules, type RagdollWire } from '../contracts/ragdollAbi.ts'
import { ruleSchema, withUnits } from './schemaParts.ts'
import type { JsonSchemaProperty } from './types.ts'

/** The settings of the ragdoll (`ragdollOptions.ts`). Each one's kind and bounds are its rule's
 *  (`RAGDOLL_RULES`); Unreal's lengths are in centimetres, ours in metres. */
const settings: Record<keyof RagdollWire, JsonSchemaProperty> = /* @__PURE__ */ (() => ({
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
    `The share of a part's vertices its capsule's radius reaches around its axis, so a few stray vertices never swell it (default ${rules.radiusPercentile.default}).`,
  ),
  mass: ruleSchema(
    rules.mass,
    `The mass, in kilograms, of a body 1.8 m tall; a human body of height h — read from its skeleton, its shoulders' joints to its ankles' — weighs mass × (h / 1.8)³, shared by its segments as a human's is (a segment's share by its parts' volumes); any other body weighs its volume at a human's density, mass per 0.075 m³ (default ${rules.mass.default}).`,
  ),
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
 *  unit marked it, as Unreal's `meta=(Units=…)` — the sizes in metres, the mass in kilograms. */
export const ragdollFormOption: JsonSchemaProperty = /* @__PURE__ */ (() =>
  optionOf(
    withUnits(settings, { minBoneSize: 'metres', minWeldSize: 'metres', mass: 'kilograms' }),
  ))()
