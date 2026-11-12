import { noteNodeWrite } from '../../scene/core/nodeEdits.ts'
import { LIGHT_SETTINGS, type SceneLight } from '../../scene/light/contracts.ts'
import {
  DEFAULT_INNER_CONE_ANGLE,
  DEFAULT_OUTER_CONE_ANGLE,
  DEFAULT_SHADOW_BIAS,
  DEFAULT_TEMPERATURE_KELVIN,
  defaultIntensityOf,
} from '../../scene/light/fields.ts'
import { LOCAL_NUMBERS } from '../../scene/light/validateLamp.ts'
import { LIGHT_NUMBER_RULES } from '../../scene/light/lightNumberRules.ts'
import { BARN_DOOR_DEFAULT_LENGTH, BARN_DOOR_FLAT_ANGLE } from '../../scene/light/lightBarnDoor.ts'
import { resolveSetting, resolveSettings, type SettingRules } from '../../contracts/settingRules.ts'
import { defineChecked, fieldKind } from '../fields/fieldCheck.ts'
import { listen, type Observed } from '../observed.ts'
import type { Light } from './light.ts'
import type { LightParameters } from './lightParameters.ts'

/** The numbers of a light's classic shadow filter, any kind's (`SceneLight.shadowBias`, `shadowSlopeBias`, `shadowSharpen`). */
const SHADOW_FILTER_NUMBERS = ['shadowBias', 'shadowSlopeBias', 'shadowSharpen'] as const
/** The numbers of a light's source beyond its size: a rect's barn doors, a point or spot's profile's brightness and its scale
 *  (`SceneLight.barnDoorAngle`, `barnDoorLength`, `iesBrightness`, `iesBrightnessScale`). */
const SOURCE_NUMBERS = [
  'barnDoorAngle',
  'barnDoorLength',
  'iesBrightness',
  'iesBrightnessScale',
] as const

/** The numbers a light carries, each a property whose write reaches the world at once. */
export const NUMBERS = [
  'intensity',
  'distance',
  'innerConeAngle',
  'outerConeAngle',
  'width',
  'height',
  'radius',
  'tubeLength',
  'softRadius',
  'angularRadius',
  'softAngle',
  'hairDeepShadowLayerDistribution',
  'fogScattering',
  'shadowResolutionScale',
  'temperatureKelvin',
  'forwardShadingPriority',
  'radialExponent',
  'diffuseShare',
  'specularShare',
  ...SHADOW_FILTER_NUMBERS,
  ...SOURCE_NUMBERS,
  ...LOCAL_NUMBERS,
] as const
/** The name of one number a light carries (`NUMBERS`): a property whose write reaches the world at
 *  once, read and written by that name. */
export type LightNumber = (typeof NUMBERS)[number]

/** The kinds of a light the store holds, by the core kind they are: the rest have no unit. */
const STORE_KINDS: Record<string, SceneLight['kind']> = {
  point: 'point',
  spot: 'spot',
  directional: 'directional',
  rectArea: 'rect',
}

/** The store's kind of a light of core `kind`, none for a kind the store does not hold. */
export const storeKindOf = (kind: string): SceneLight['kind'] | undefined => STORE_KINDS[kind]

/** A rectangle light's side, in metres, when it names none: 64 cm (`LIGHT_NUMBER_RULES`). */
const RECT_SIDE = LIGHT_NUMBER_RULES.width.default

/** The intensity a light of `kind` starts with where `p` names none: the store's default for its
 *  kind, unit and shape (`defaultIntensityOf`), 1 for a kind the store does not hold. */
function initialIntensity(kind: string, p: LightParameters) {
  const stored = storeKindOf(kind)
  if (!stored) return 1
  return defaultIntensityOf({
    kind: stored,
    intensityUnits: p.intensityUnits,
    outerConeAngle: p.outerConeAngle,
    innerConeAngle: p.innerConeAngle,
    inverseSquared: p.inverseSquared,
    emitterRadius: p.radius,
    emitterLength: p.tubeLength,
    size: [p.width ?? RECT_SIDE, p.height ?? RECT_SIDE],
  })
}

/** The default of each number a light starts with but its intensity, whatever the parameters name: how far it reaches and the cone of a
 *  spot, the shape of its source (a sun's angular radius the setting's, the other kinds' 0), and how it is lit, shadowed and
 *  weighed. The one table of them; a number of `LightNumber` left out of it is refused by the type. */
const NUMBER_DEFAULTS: Record<Exclude<LightNumber, 'intensity'>, (kind: string) => number> = {
  distance: () => 0,
  innerConeAngle: () => DEFAULT_INNER_CONE_ANGLE,
  outerConeAngle: () => DEFAULT_OUTER_CONE_ANGLE,
  width: () => RECT_SIDE,
  height: () => RECT_SIDE,
  radius: () => 0,
  tubeLength: () => 0,
  softRadius: () => 0,
  angularRadius: (kind) => (kind === 'directional' ? LIGHT_SETTINGS.sunAngularRadius : 0),
  softAngle: () => 0,
  hairDeepShadowLayerDistribution: () => 0.5,
  fogScattering: () => 1,
  shadowResolutionScale: () => 1,
  temperatureKelvin: () => DEFAULT_TEMPERATURE_KELVIN,
  forwardShadingPriority: () => 0,
  radialExponent: () => LIGHT_SETTINGS.radialExponent,
  diffuseShare: () => 1,
  specularShare: () => 1,
  inverseExposureBlend: () => 0,
  maxDrawDistance: () => 0,
  maxDistanceFadeRange: () => 0,
  shadowBias: () => DEFAULT_SHADOW_BIAS,
  shadowSlopeBias: () => DEFAULT_SHADOW_BIAS,
  shadowSharpen: () => 0,
  barnDoorAngle: () => BARN_DOOR_FLAT_ANGLE,
  barnDoorLength: () => BARN_DOOR_DEFAULT_LENGTH,
  iesBrightness: () => 0,
  iesBrightnessScale: () => 1,
}

/** The numbers a light of `kind` starts with: the parameters' or the defaults. */
export function initialNumbers(kind: string, p: LightParameters): Record<LightNumber, number> {
  const numbers = { intensity: p.intensity ?? initialIntensity(kind, p) } as Record<
    LightNumber,
    number
  >
  for (const name of Object.keys(NUMBER_DEFAULTS) as (keyof typeof NUMBER_DEFAULTS)[])
    numbers[name] = p[name] ?? NUMBER_DEFAULTS[name](kind)
  return numbers
}

/** A write to one of `light`'s settings: noted on the light, and told to the world. */
export function lightChanged(light: Light) {
  noteNodeWrite(light)
  light._link?.content(light)
}

/** Defines a light's field `name` on `proto` as an accessor checked as a write by name checks it
 *  (`defineChecked`): `read` gives it of a light, `hold` holds a value checked already, then the
 *  write is noted on the light and reaches the world at once — what its unchecked store does too. */
export function defineLightField<V>(
  proto: Light,
  name: string,
  read: (light: Light) => unknown,
  hold: (light: Light, value: V) => void,
) {
  defineChecked(
    proto,
    'Light',
    name,
    function (this: Light) {
      return read(this)
    },
    function (this: Light, value: V) {
      hold(this, value)
      lightChanged(this)
    },
  )
}

/** Defines each of `names` as an accessor of `proto` over the values `valuesOf` gives for a light,
 *  checked as a write by name checks it (`defineChecked`): a write is noted on the light and reaches
 *  the world at once. */
export function defineWritable<Name extends string, Value>(
  proto: Light,
  names: readonly Name[],
  valuesOf: (light: Light) => Record<Name, Value>,
) {
  for (const name of names)
    defineLightField(
      proto,
      name,
      (light) => valuesOf(light)[name],
      (light, value: Value) => (valuesOf(light)[name] = value),
    )
}

/** Defines each key of `getters` as a read-only property of `proto`, the value its getter gives for
 *  a light. */
export function defineReadonly(proto: Light, getters: Record<string, (light: Light) => unknown>) {
  for (const [name, getter] of Object.entries(getters))
    Object.defineProperty(proto, name, {
      get(this: Light) {
        return getter(this)
      },
    })
}

/** A number or a flag a light setting holds (`ruledLightSettings` also holds the name of a choice, as the rule gives it). */
type Scalar = number | boolean

/**
 * A group of light settings that are plain numbers and flags, `names` each at its default in
 * `defaults`: the values a light holds (`fresh`), the ones a page names written into them (`take`),
 * the ones that differ from their default (`differing`) and the ones a record holds
 * (`fromRecord`), by field.
 */
export function scalarGroup<Name extends string>(
  names: readonly Name[],
  defaults: Readonly<Record<Name, Scalar>>,
) {
  return {
    /** The values of a light that sets none. */
    fresh: () =>
      Object.fromEntries(names.map((name) => [name, defaults[name]])) as Record<Name, Scalar>,
    /** Writes into `values` each setting `parameters` names. */
    take(values: Record<Name, Scalar>, parameters: object) {
      const named = parameters as Record<string, Scalar | undefined>
      for (const name of names) {
        const value = named[name]
        if (value !== undefined) values[name] = value
      }
    },
    /** The values that differ from their default, but those `skip` names. */
    differing(values: Record<Name, Scalar>, skip?: (name: Name) => boolean) {
      const out: Record<string, Scalar> = {}
      for (const name of names)
        if (values[name] !== defaults[name] && !skip?.(name)) out[name] = values[name]
      return out
    },
    /** The settings of `record`, undefined where it holds none. */
    fromRecord(record: SceneLight): Record<string, Scalar | undefined> {
      const from = record as unknown as Record<string, Scalar | undefined>
      return Object.fromEntries(names.map((name) => [name, from[name]]))
    },
  }
}

/**
 * What a group of settings holds for the lights that set any: few lights do, so a map and not
 * fields each light would carry. A light's state is made (`make`) at its first use (`of`); a write
 * to one of the `observed` values it holds reaches the world as a write to the light.
 */
export function lightStates<State>(
  make: () => State,
  observed: (state: State) => readonly Observed[],
) {
  const states = new WeakMap<Light, State>()
  return {
    /** The state of `light`, none for a light that never used one. */
    peek: (light: Light) => states.get(light),
    /** The state of `light`, made at its first use. */
    of: (light: Light) => {
      let state = states.get(light)
      if (!state) {
        state = make()
        states.set(light, state)
        for (const value of observed(state)) listen(value, () => lightChanged(light))
      }
      return state
    },
  }
}

/**
 * The light settings that are numbers and flags a group of rules names (`LIGHT_SHADOW_RULES`,
 * `LIGHT_CONTACT_SHADOW_RULES`), each checked by its rule: `take` what a page names (for the lights `only`
 * accepts), `copy` a light's, `settingsSet` those that differ from their default, `fromRecord` those a
 * record holds, `define` the properties of `proto`, whose writes the rules check and the world hears at
 * once. `Parameters` is what a page may pass.
 */
export function ruledLightSettings<Parameters extends object>(
  rules: SettingRules,
  only: (light: Light) => boolean = () => true,
) {
  const names = Object.keys(rules)
  const defaults = Object.freeze(resolveSettings(rules, {})) as Record<string, Scalar>
  const group = scalarGroup(names, defaults)
  const states = lightStates<Record<string, Scalar>>(group.fresh, () => [])
  // A light's field by name is given as its check gives it, its switch read by its rule (`checkValue`,
  // its maker's or its accessor's); any other setting read by its rule here. Told once a name.
  const read = Object.fromEntries(
    names.map((name) => [
      name,
      fieldKind('Light', name) === undefined
        ? (value: unknown) => resolveSetting(rules[name]!, value as never) as Scalar
        : (value: unknown) => value as Scalar,
    ]),
  )
  return {
    take(light: Light, p: Parameters) {
      if (!only(light)) return
      const named = p as Record<string, Scalar | null | undefined>
      for (const name of names)
        if (named[name] !== undefined) states.of(light)[name] = read[name]!(named[name])
    },
    copy(light: Light, source: Light) {
      const from = states.peek(source)
      const to = from ? states.of(light) : states.peek(light)
      if (to) Object.assign(to, from ?? group.fresh())
    },
    settingsSet(light: Light): Parameters {
      const values = states.peek(light)
      return (values && only(light) ? group.differing(values) : {}) as Parameters
    },
    fromRecord: (record: SceneLight) => group.fromRecord(record) as Parameters,
    define(proto: Light) {
      for (const name of names)
        defineLightField(
          proto,
          name,
          (light) => states.of(light)[name],
          (light, value: Scalar) => (states.of(light)[name] = read[name]!(value)),
        )
    },
  }
}
