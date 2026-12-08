import { EngineError } from '../../contracts/cache.ts'
import {
  LIGHT_SHADOW_FIELDS,
  LIGHT_SHADOW_RULES,
  resolveLightShadow,
  type LightShadow,
} from '../../contracts/lightShadowOptions.ts'
import { settingTakes } from '../../contracts/settingRules.ts'
import type { SceneLight } from './contracts.ts'
import { givenFields, resolveInto, ruledLightFields } from './ruledFields.ts'

/**
 * THE SHADOW FIELDS OF A LIGHT RECORD (`SceneLight.shadowDistance` and the fields beside it, one for
 * each rule of `LIGHT_SHADOW_RULES`, the one source of their names and defaults): validated here by
 * those rules, kept apart from the other fields, and read through `shadowOfLight`, which answers
 * each field's default where the record holds none. They are a directional light's alone.
 */
const group = /* @__PURE__ */ ruledLightFields(LIGHT_SHADOW_RULES, resolveLightShadow)

/** The shadow fields of `light` into `validated`, each as its rule takes it (a distance's `false` is
 *  0, its `true` the default), and refused on a light that is not a directional one. */
export function validateLightShadow(light: SceneLight, validated: SceneLight) {
  const given = givenFields(light, LIGHT_SHADOW_FIELDS)
  const first = Object.keys(given)[0]
  if (first === undefined) return
  if (light.kind !== 'directional')
    throw new EngineError(
      'INVALID_SCENE_LIGHT',
      `${light.id}: ${first} exists only for a directional light`,
      { field: first },
    )
  // A record holds a value or nothing: `null`, a host's way to ask for the default, is none.
  for (const [field, value] of Object.entries(given))
    if (value === null)
      throw new EngineError(
        'INVALID_SCENE_LIGHT',
        `${light.id}: ${field}: must be ${settingTakes(LIGHT_SHADOW_RULES[field as keyof LightShadow])}, got null`,
        { field },
      )
  resolveInto(light, validated, given, resolveLightShadow)
}

// Arrow functions, not `group.of`: a property read is not dropped from a bundle that never reads these.
/** The shadow settings of a held record, each its default where the record names none. The record is
 *  the store's own, replaced at every change: the answer is made once for it. */
export const shadowOfLight = (light: SceneLight): LightShadow => group.of(light)

/** Whether two lights ask the same shadows: a light whose any differs is another, its shadow pages
 *  restart. */
export const sameLightShadow = (a: SceneLight, b: SceneLight) => group.same(a, b)
