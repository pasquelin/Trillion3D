import { EngineError } from '../../contracts/cache.ts'
import {
  ruleFields,
  sameValue,
  settingFits,
  settingTakes,
  type SettingRule,
  type SettingRules,
  type SettingValue,
} from '../../contracts/settingRules.ts'
import type { SceneLight } from './contracts.ts'

/** `value` as `rule`'s field of the light `id` (`LIGHT_NUMBER_RULES`), refused naming the field
 *  and what the rule takes where it does not take it. */
export function ruledValue(rule: SettingRule, value: unknown, id: string) {
  if (settingFits(rule, value)) return value
  const words = `${id}: ${rule.field} must be ${settingTakes(rule)}`
  throw new EngineError('INVALID_SCENE_LIGHT', words, { [rule.field]: value })
}

/** `light`'s number of `rule`'s field into `validated` where named, as `ruledValue` takes it. */
export function validateRuledNumber(light: SceneLight, validated: SceneLight, rule: SettingRule) {
  const value = (light as unknown as Record<string, unknown>)[rule.field]
  const into = validated as unknown as Record<string, unknown>
  if (value !== undefined) into[rule.field] = ruledValue(rule, value, light.id)
}

/** The fields of `fields` that `light` names, by name. */
export function givenFields(light: SceneLight, fields: readonly string[]) {
  const from = light as unknown as Record<string, unknown>,
    given: Record<string, unknown> = {}
  for (const field of fields) if (from[field] !== undefined) given[field] = from[field]
  return given
}

const shared = /* @__PURE__ */ new WeakMap<object, object>()
/** What a group's `resolve` gives for `given`; for none of its fields, the defaults, made once and frozen with the
 *  vectors they hold: the one object every light that names none shares. */
function resolveShared<V extends object>(
  resolve: (given: Record<string, unknown>) => V,
  given: Record<string, unknown>,
) {
  if (Object.keys(given).length) return resolve(given)
  let defaults = shared.get(resolve) as Readonly<V> | undefined
  if (!defaults) {
    const made = resolve({})
    for (const value of Object.values(made)) if (Array.isArray(value)) Object.freeze(value)
    shared.set(resolve, (defaults = Object.freeze(made)))
  }
  return defaults as V
}

/** The fields `given` by `light` into `validated`, each as `resolve` takes it (an error of its
 *  becomes the light's own). */
export function resolveInto<V extends object>(
  light: SceneLight,
  validated: SceneLight,
  given: Record<string, unknown>,
  resolve: (given: Record<string, unknown>) => V,
) {
  let resolved: V
  try {
    resolved = resolve(given)
  } catch (error) {
    throw new EngineError('INVALID_SCENE_LIGHT', `${light.id}: ${(error as Error).message}`, given)
  }
  const into = validated as unknown as Record<string, unknown>
  for (const field of Object.keys(given)) {
    const value = resolved[field as keyof V]
    into[field] = Array.isArray(value) ? [...value] : value
  }
}

/** The group's fields `given` by `light` into `validated`, each as its rule takes it, the directional
 *  ones (`directional`) refused on a light that is not a directional one. */
function validateGroup<V extends object>(
  light: SceneLight,
  validated: SceneLight,
  given: Record<string, unknown>,
  resolve: (given: Record<string, unknown>) => V,
  directional: readonly string[],
) {
  if (light.kind !== 'directional') {
    const field = directional.find((name) => given[name] !== undefined)
    if (field !== undefined)
      throw new EngineError(
        'INVALID_SCENE_LIGHT',
        `${light.id}: ${field} expects a directional light: it exists only for one`,
        given,
      )
  }
  if (!Object.keys(given).length) return
  resolveInto(light, validated, given, resolve)
}

/**
 * A GROUP OF LIGHT FIELDS NAMED, TYPED AND DEFAULTED BY SETTING RULES (cloud shadows, light shafts,
 * contact shadows): the one way such a group is validated into a record, read from a held record and
 * compared.
 * `rules` is the group's rules by field, `resolve` their resolver (a `TypeError` for a field or a
 * value a rule does not take), `directionalOnly` the fields only a directional light may hold, all
 * of the group's by default.
 */
export function ruledLightFields<V extends object>(
  rules: SettingRules,
  resolve: (given: Record<string, unknown>) => V,
  directionalOnly?: readonly string[],
) {
  const fields = ruleFields(rules) as readonly (keyof V & string)[]
  const givenOf = (light: SceneLight) => givenFields(light, fields)
  const held = new WeakMap<SceneLight, V>()

  /** The group's settings of a held record, each its default where the record names none. The
   *  record is the store's own, replaced at every change: the answer is made once for it. */
  function of(light: SceneLight): V {
    let settings = held.get(light)
    if (!settings) held.set(light, (settings = resolveShared(resolve, givenOf(light))))
    return settings
  }

  /** Whether two lights ask the same of the group. */
  function same(a: SceneLight, b: SceneLight) {
    const x = of(a),
      y = of(b)
    return fields.every((field) => sameValue(x[field] as SettingValue, y[field] as SettingValue))
  }

  return {
    validate: (light: SceneLight, validated: SceneLight) =>
      validateGroup(light, validated, givenOf(light), resolve, directionalOnly ?? fields),
    of,
    same,
  }
}
